"""AppSupervisor API: FastAPI entrypoint for Vercel Serverless (api/index.py)."""
import asyncio
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import sys
import time
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "_lib"))

from fastapi import Depends, FastAPI, Header, HTTPException, Request  # noqa: E402
from pydantic import BaseModel  # noqa: E402

import agent  # noqa: E402
import connections  # noqa: E402
import db  # noqa: E402
import email_tools as mailer  # noqa: E402
import supervisor_audit as audit  # noqa: E402
import telegram_webhook as tgw  # noqa: E402
import uptime_tools as ut  # noqa: E402
import vercel_tools as vt  # noqa: E402

app = FastAPI(title="AppSupervisor", docs_url=None, redoc_url=None)


def _derive(label: str) -> str:
    raw = os.environ.get("APP_ACCESS_TOKEN", "")
    if not raw:  # never derive webhook secrets from an empty key (they would be guessable)
        raise HTTPException(503, "APP_ACCESS_TOKEN env var is not set")
    return hmac.new(raw.encode(), label.encode(), hashlib.sha256).hexdigest()[:32]


def _safe_eq(a: str, b: str) -> bool:
    """Constant-time compare that tolerates non-ASCII input (str compare_digest raises TypeError)."""
    return hmac.compare_digest(a.encode("utf-8", "replace"), b.encode("utf-8", "replace"))


def _is_master(given: str) -> bool:
    expected = os.environ.get("APP_ACCESS_TOKEN", "")
    return bool(expected) and _safe_eq(given.strip(), expected)


def _make_session(email: str) -> str:
    """Stateless user session token: v1.<payload_b64>.<hmac sig>, signed with APP_ACCESS_TOKEN."""
    raw = os.environ.get("APP_ACCESS_TOKEN", "")
    if not raw:
        raise HTTPException(503, "APP_ACCESS_TOKEN env var is not set")
    payload = {"email": email, "role": "user", "exp": int(time.time()) + 30 * 86400}
    b64 = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode()).decode().rstrip("=")
    sig = hmac.new(raw.encode(), f"user:{b64}".encode(), hashlib.sha256).hexdigest()
    return f"v1.{b64}.{sig}"


def _verify_session(token: str) -> dict | None:
    raw = os.environ.get("APP_ACCESS_TOKEN", "")
    if not raw:
        return None
    parts = token.strip().split(".")
    if len(parts) != 3 or parts[0] != "v1":
        return None
    expected_sig = hmac.new(raw.encode(), f"user:{parts[1]}".encode(), hashlib.sha256).hexdigest()
    if not _safe_eq(parts[2], expected_sig):
        return None
    try:
        payload = json.loads(base64.urlsafe_b64decode(parts[1] + "=" * (-len(parts[1]) % 4)))
    except Exception:
        return None
    if not isinstance(payload, dict) or payload.get("role") != "user" or int(payload.get("exp") or 0) <= int(time.time()):
        return None
    return payload


def _bearer(authorization: str) -> str:
    scheme, _, given = authorization.partition(" ")
    return given.strip() if scheme.lower() == "bearer" else ""


async def auth(authorization: str = Header(default="")):
    """Owner (master token) or an email-code user session."""
    given = _bearer(authorization)
    if not given or not (_is_master(given) or _verify_session(given)):
        raise HTTPException(401, "Unauthorized")


async def auth_owner(authorization: str = Header(default="")):
    """Master token only. User sessions get 403; missing/bad tokens get 401."""
    given = _bearer(authorization)
    if given and _is_master(given):
        return
    if given and _verify_session(given):
        raise HTTPException(403, "Owner access required")
    raise HTTPException(401, "Unauthorized")


@app.exception_handler(Exception)
async def _err(_: Request, exc: Exception):
    from fastapi.responses import JSONResponse
    return JSONResponse({"detail": str(exc)[:300]}, status_code=500)


# ---------- health (UptimeRobot keep-alive; also keeps Supabase from pausing) ----------
@app.get("/api/health")
async def health():
    try:
        await db.select("settings", limit="1")
        return {"ok": True, "db": "up"}
    except Exception as e:
        raise HTTPException(503, f"db down: {str(e)[:100]}")


# ---------- email access codes (invited users) ----------
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
CODE_TTL_MINUTES = 15
CODE_MAX_ATTEMPTS = 5


class EmailIn(BaseModel):
    email: str


class VerifyIn(BaseModel):
    email: str
    code: str


def _norm_email(email: str, *, strict: bool = True) -> str:
    e = (email or "").strip().lower()
    if strict and not EMAIL_RE.match(e):
        raise HTTPException(400, "Enter a valid email address")
    return e


def _code_hash(email: str, code: str) -> str:
    raw = os.environ.get("APP_ACCESS_TOKEN", "")
    if not raw:
        raise HTTPException(503, "APP_ACCESS_TOKEN env var is not set")
    return hmac.new(raw.encode(), f"code:{email}:{code}".encode(), hashlib.sha256).hexdigest()


def _parse_dt(value):
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


async def _issue_code(email: str) -> str:
    code = f"{secrets.randbelow(1_000_000):06d}"
    expires = (datetime.now(timezone.utc) + timedelta(minutes=CODE_TTL_MINUTES)).isoformat()
    await db.save_access_code(email, _code_hash(email, code), expires)
    return code


async def _send_code(email: str, code: str, settings: dict, request: Request | None = None) -> dict:
    host = (request.headers.get("x-forwarded-host") or request.headers.get("host")) if request else ""
    try:
        return await mailer.send_access_code(settings, email, code, f"https://{host}" if host else "")
    except Exception as e:  # surfaced to the owner in the invite response; never to self-service requesters
        return {"sent": False, "detail": str(e)[:200]}


@app.post("/api/auth/request-code")
async def request_code(body: EmailIn, request: Request):
    """Self-service: email a fresh code, but only if that email is allowed. Always generic-200 (no enumeration)."""
    email = _norm_email(body.email, strict=False)
    if EMAIL_RE.match(email):
        user = await db.get_access_user(email)
        s = await db.get_settings()
        owner_email = (s.get("owner_email") or "").strip().lower()
        # The owner's own Vault email is always allowed (implicit invite; _issue_code upserts the row).
        if (user and not user.get("revoked")) or (owner_email and email == owner_email):
            code = await _issue_code(email)
            await _send_code(email, code, s, request)
    return {"ok": True, "message": "If this email is allowed to use AppSupervisor, a fresh code is on its way."}


@app.post("/api/auth/verify")
async def verify_code(body: VerifyIn):
    email = _norm_email(body.email, strict=False)
    code = "".join(ch for ch in (body.code or "") if ch.isdigit())
    user = await db.get_access_user(email) if EMAIL_RE.match(email) else None
    expires = _parse_dt(user.get("code_expires_at")) if user else None
    if (not user or user.get("revoked") or not user.get("code_hash") or not expires
            or expires <= datetime.now(timezone.utc) or len(code) != 6):
        raise HTTPException(401, "Invalid or expired code")
    attempts = int(user.get("attempts") or 0)
    if attempts >= CODE_MAX_ATTEMPTS:
        raise HTTPException(401, "Invalid or expired code")
    if not _safe_eq(_code_hash(email, code), str(user["code_hash"])):
        patch = {"attempts": attempts + 1}
        if attempts + 1 >= CODE_MAX_ATTEMPTS:
            patch.update(code_hash=None, code_expires_at=None)
        await db.update("access_users", {"email": email}, patch)
        raise HTTPException(401, "Invalid or expired code")
    await db.update("access_users", {"email": email},
                    {"code_hash": None, "code_expires_at": None, "attempts": 0,
                     "last_login_at": datetime.now(timezone.utc).isoformat()})
    return {"token": _make_session(email), "email": email, "role": "user"}


@app.post("/api/access/invites", dependencies=[Depends(auth_owner)])
async def create_invite(body: EmailIn, request: Request):
    """Owner invites/allows an email. Returns the code only when no email could be sent (owner forwards it manually)."""
    email = _norm_email(body.email)
    code = await _issue_code(email)
    sent = await _send_code(email, code, await db.get_settings(), request)
    out = {"email": email, "email_sent": bool(sent.get("sent")), "expires_minutes": CODE_TTL_MINUTES,
           "code": None if sent.get("sent") else code}
    if not sent.get("sent"):
        out["detail"] = sent.get("detail") or "No email provider configured; give the code to this person yourself."
    return out


@app.get("/api/access/invites", dependencies=[Depends(auth_owner)])
async def list_invites():
    rows = await db.list_access_users()
    return [{"email": r.get("email"), "revoked": bool(r.get("revoked")),
             "created_at": r.get("created_at"), "last_login_at": r.get("last_login_at")} for r in rows]


@app.delete("/api/access/invites/{email}", dependencies=[Depends(auth_owner)])
async def delete_invite(email: str):
    await db.revoke_access_user(_norm_email(email))
    return {"ok": True}


# ---------- projects ----------
class ProjectIn(BaseModel):
    name: str
    github_repo: str | None = None
    vercel_project: str | None = None
    live_url: str | None = None
    uptime_monitor_id: str | None = None


@app.get("/api/state", dependencies=[Depends(auth)])
async def state():
    s = await db.get_settings()
    return {"projects": await db.list_projects(), "active_project_id": s.get("active_project_id"),
            "pending_fix": bool(s.get("pending_fix"))}


@app.post("/api/projects", dependencies=[Depends(auth)])
async def add_project(p: ProjectIn):
    row = await db.insert("projects", p.model_dump())
    await db.set_setting("active_project_id", row["id"])
    return row


@app.delete("/api/projects/{pid}", dependencies=[Depends(auth_owner)])
async def del_project(pid: str):
    await db.delete("projects", {"id": pid})
    return {"ok": True}


@app.put("/api/active/{pid}", dependencies=[Depends(auth)])
async def set_active(pid: str):
    if not await db.get_project(pid):
        raise HTTPException(404, "No such project")
    await db.set_setting("active_project_id", pid)
    return {"ok": True}


# ---------- chat ----------
class ChatIn(BaseModel):
    message: str


@app.post("/api/cancel-fix", dependencies=[Depends(auth)])
async def cancel_fix():
    await db.set_setting("pending_fix", None)
    return {"ok": True}


@app.post("/api/chat", dependencies=[Depends(auth)])
async def chat(body: ChatIn):
    return await agent.run_agent(body.message[:4000], "web")


class ArenaIn(BaseModel):
    message: str
    model_a: str | None = None
    model_b: str | None = None


async def _arena_one(s: dict, label: str, model: str, prompt: str) -> dict:
    start = time.time()
    try:
        msg = await agent.llm(s, model, [{"role": "system", "content": "You are a concise expert engineer. Answer directly."},
                                         {"role": "user", "content": prompt}])
        return {"label": label, "model": model, "reply": agent._strip(msg.get("content") or ""),
                "ms": int((time.time() - start) * 1000), "error": None}
    except Exception as e:
        return {"label": label, "model": model, "reply": "",
                "ms": int((time.time() - start) * 1000), "error": str(e)[:300]}


@app.post("/api/arena", dependencies=[Depends(auth)])
async def arena(body: ArenaIn):
    """Arena Compare: run the same prompt on two configured models at once (planner vs coder
    by default; if both resolve to the same model, B falls back to a distinct second model)."""
    s = await db.get_settings()
    if not s.get("ai_api_key"):
        raise HTTPException(400, "AI API key not set. Add one in the Vault (or pick a provider preset).")
    prompt = body.message[:4000]
    model_a = body.model_a or agent._resolve_model(s.get("planner_model"), agent.PLANNER_DEFAULT)
    model_b = body.model_b or agent._resolve_model(s.get("coder_model"), agent.CODER_DEFAULT)
    if model_a == model_b and not body.model_b:
        base = s.get("ai_base_url") or connections.DEFAULT_BASE
        model_b = ("qwen/qwen-2.5-coder-32b-instruct:free" if "openrouter" in base
                   else "gemini-2.5-pro" if "googleapis" in base else "openai/gpt-oss-20b")
    a, b = await asyncio.gather(_arena_one(s, "A", model_a, prompt), _arena_one(s, "B", model_b, prompt))
    return {"prompt": prompt, "a": a, "b": b}


@app.get("/api/history", dependencies=[Depends(auth)])
async def history(limit: int = 60):
    rows = await db.select("chat_history", order="id.desc", limit=str(min(limit, 200)))
    return rows[::-1]


@app.post("/api/commit-fix", dependencies=[Depends(auth)])
async def commit_fix():
    res = await agent.apply_pending_fix(await db.get_settings())
    if res.get("ok"):
        await db.log_chat("assistant", res["message"], "web", None, {"diffs": res.get("diffs", [])})
    return res


# ---------- audit / deployments / uptime ----------
@app.post("/api/audit", dependencies=[Depends(auth)])
async def run_audit(pid: str | None = None):
    s = await db.get_settings()
    p = await db.get_project(pid or s.get("active_project_id"))
    if not p:
        raise HTTPException(404, "No active project")
    res = await audit.run_audit(s.get("github_token"), p.get("github_repo"), p.get("live_url"))
    await db.update("projects", {"id": p["id"]}, {"last_score": res["score"], "last_status": res["status"], "last_audit": res})
    return res


@app.get("/api/deployments", dependencies=[Depends(auth)])
async def deployments(pid: str | None = None):
    s = await db.get_settings()
    p = await db.get_project(pid or s.get("active_project_id"))
    if not p:
        return []
    name = p.get("vercel_project") or (p.get("github_repo") or "").split("/")[-1]
    return await vt.list_deployments(s.get("vercel_token", ""), name, s.get("vercel_team_id"))


@app.get("/api/uptime", dependencies=[Depends(auth)])
async def uptime():
    s = await db.get_settings()
    return await ut.monitors(s.get("uptime_api_key", ""))


@app.post("/api/uptime/register-webhook", dependencies=[Depends(auth_owner)])
async def register_uptime_webhook(request: Request):
    s = await db.get_settings()
    host = request.headers.get("x-forwarded-host") or request.headers.get("host")
    url = f"https://{host}/api/uptime-alert?secret={_derive('uptime')}"
    return await ut.register_webhook(s.get("uptime_api_key", ""), url)


def _request_host(request: Request) -> str:
    return request.headers.get("x-forwarded-host") or request.headers.get("host") or ""


async def _triage_down_alert(s: dict, project: dict, q: dict, request: Request):
    """Self-healing triage for a DOWN tracked app. Best-effort: never raises.

    Audits the app, checks recent failures via the agent, and generates a
    propose_fix patch WITHOUT committing — the owner approves in 1 click
    (Telegram buttons or the web app pending-fix banner).
    """
    try:
        res = await audit.run_audit(s.get("github_token"), project.get("github_repo"), project.get("live_url"))
        await db.update("projects", {"id": project["id"]}, {"last_score": res["score"], "last_audit": res})
        prompt = (
            f"URGENT self-healing triage: UptimeRobot reports {project['name']} is DOWN. "
            f"Details: {q.get('alertDetails', '')}. "
            "Use vercel_failure_logs to check the latest failed deployment, and consider these audit findings:\n"
            f"{audit.format_audit(project['name'], res)[:2000]}\n"
            "Find the most likely root cause. If a code fix is clearly needed, call propose_fix with the "
            "smallest safe patch — do NOT commit to main; the owner approves with 1 click."
        )
        prev_active = s.get("active_project_id")
        await db.set_setting("active_project_id", project["id"])
        try:
            out = await agent.run_agent(prompt, "alert")
        finally:
            await db.set_setting("active_project_id", prev_active)
        pending = bool(out.get("pending_fix"))
        host = _request_host(request)
        link = f"https://{host}/" if host else ""
        lines = [f"Self-healing triage: {project['name']}", f"Audit: {res['score']}/100 ({res['status']})", "",
                 (out.get("reply") or "")[:1200].strip()]
        if pending:
            lines += ["", f"A fix is proposed (not committed). Review & apply in 1 click: {link}"]
        else:
            lines += ["", "No automatic fix proposed — open the app to investigate."]
        body = "\n".join(lines)
        markup = {"inline_keyboard": [[{"text": "✅ Apply fix", "callback_data": "fix:apply"},
                                      {"text": "Discard", "callback_data": "fix:cancel"}]]} if pending else None
        if s.get("telegram_bot_token") and s.get("telegram_user_id"):
            await tgw.send(s["telegram_bot_token"], s["telegram_user_id"], body, markup=markup)
        if s.get("owner_email"):
            subj = f"Triage: {project['name']} DOWN" + (" — fix proposed, approval needed" if pending else "")
            await mailer.send_email(s, s["owner_email"], subj, body)
    except Exception as e:  # triage is best-effort; the basic alert was already sent
        print(f"triage error: {type(e).__name__}: {str(e)[:200]}")


@app.api_route("/api/uptime-alert", methods=["GET", "POST"])
async def uptime_alert(request: Request, secret: str = ""):
    if not hmac.compare_digest(secret, _derive("uptime")):
        raise HTTPException(401, "Bad secret")
    q = dict(request.query_params)
    mid, murl, mname = q.get("monitorID", ""), q.get("monitorURL", ""), q.get("monitorFriendlyName", "monitor")
    kind = q.get("alertType", "")  # 1 = down, 2 = up, 3 = SSL expiry
    state = {"1": "DOWN", "2": "UP"}.get(kind, f"ALERT({kind})")
    text = f"{'ALERT' if kind == '1' else 'Notice'}: {mname} is {state}. {q.get('alertDetails', '')}".strip()
    project = None
    for p in await db.list_projects():
        if (mid and p.get("uptime_monitor_id") == mid) or (murl and p.get("live_url") and p["live_url"].rstrip("/") == murl.rstrip("/")):
            project = p
    if project and kind in ("1", "2"):
        await db.update("projects", {"id": project["id"]}, {"last_status": "down" if kind == "1" else "healthy"})
    await db.log_chat("alert", text, "uptime", project and project["id"], {"state": state})
    s = await db.get_settings()
    try:
        await tgw.notify_owner(s, text)
    except Exception as e:  # Telegram down must not block email/triage below
        print(f"uptime alert telegram notify failed: {type(e).__name__}")
    if kind == "1":
        # Critical downtime also goes to the owner's email (when configured), alongside Telegram.
        if s.get("owner_email"):
            try:
                await mailer.send_email(s, s["owner_email"], f"AppSupervisor alert: {mname} DOWN", text)
            except Exception as e:
                print(f"uptime alert email failed: {type(e).__name__}")
        if project:
            await _triage_down_alert(s, project, q, request)
    return {"ok": True}


# ---------- settings / vault ----------
@app.get("/api/settings", dependencies=[Depends(auth_owner)])
async def get_settings():
    s = await db.get_settings()
    out = {}
    for k in sorted(db.ALL_KEYS - {"active_project_id", "pending_fix"}):
        v = s.get(k)
        out[k] = {"set": bool(v), "value": None if k in db.SECRET_KEYS else v,
                  "hint": ("••••" + v[-4:]) if v and k in db.SECRET_KEYS and len(v) > 8 else ("••••" if v and k in db.SECRET_KEYS else None)}
    out["_env"] = {"supabase": bool(os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SERVICE_KEY"))}
    out["_presets"] = connections.PRESETS
    return out


@app.put("/api/settings", dependencies=[Depends(auth_owner)])
async def put_settings(body: dict[str, str | None]):
    """Empty string/missing = unchanged; null = delete."""
    for k, v in body.items():
        if k in ("active_project_id", "pending_fix") or k not in db.ALL_KEYS:
            continue
        if v == "":
            continue
        await db.set_setting(k, v.strip() if v else None)
    return {"ok": True}


@app.post("/api/settings/test/{service}", dependencies=[Depends(auth_owner)])
async def test_service(service: str):
    return await connections.test_service(service, await db.get_settings())


@app.post("/api/telegram/setup", dependencies=[Depends(auth_owner)])
async def telegram_setup(request: Request):
    s = await db.get_settings()
    tok = s.get("telegram_bot_token")
    if not tok or not s.get("telegram_user_id"):
        raise HTTPException(400, "Set bot token and authorized user id first")
    host = request.headers.get("x-forwarded-host") or request.headers.get("host")
    res = await tgw.tg(tok, "setWebhook", url=f"https://{host}/api/telegram", secret_token=_derive("tg"),
                       allowed_updates=["message", "callback_query"], drop_pending_updates=True)
    if res.get("ok"):  # also register the "/" command menu so the commands are discoverable
        try:
            cmds = await tgw.register_commands(tok)
            res = {**res, "commands_registered": bool(cmds.get("ok"))}
        except Exception:
            res = {**res, "commands_registered": False}
    return res


@app.post("/api/telegram")
async def telegram(request: Request, x_telegram_bot_api_secret_token: str = Header(default="")):
    if not _safe_eq(x_telegram_bot_api_secret_token, _derive("tg")):
        raise HTTPException(401, "Bad secret")
    try:
        update = await request.json()
    except Exception:
        return {"ok": False}
    try:
        await tgw.handle_update(update if isinstance(update, dict) else {})
    except Exception as e:  # infra failure (e.g. Supabase down): still 200, otherwise Telegram retries the update forever
        print(f"telegram handler error: {type(e).__name__}: {str(e)[:200]}")
        return {"ok": False}
    return {"ok": True}
