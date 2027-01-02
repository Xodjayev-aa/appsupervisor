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

from fastapi import Body, Depends, FastAPI, Header, HTTPException, Request  # noqa: E402
from pydantic import BaseModel  # noqa: E402

import agent  # noqa: E402
import connections  # noqa: E402
import db  # noqa: E402
import email_tools as mailer  # noqa: E402
import github_tools as gt  # noqa: E402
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
    """Self-service: email a fresh code to any valid email (no invite list; revoked emails stay blocked). Generic-200."""
    email = _norm_email(body.email, strict=False)
    if EMAIL_RE.match(email):
        user = await db.get_access_user(email)
        if user and user.get("revoked"):
            pass  # explicitly blocked by the owner (revoke in Vault stays as a blocklist)
        else:
            # No invite list: any valid email may sign in with a code (_issue_code upserts the row).
            code = await _issue_code(email)
            await _send_code(email, code, await db.get_settings(), request)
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
            "pending_fix": bool(s.get("pending_fix")),
            "automation_modes": agent._automation_modes(s)}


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


class AutomationModeIn(BaseModel):
    mode: str


@app.put("/api/projects/{pid}/automation-mode", dependencies=[Depends(auth)])
async def set_automation_mode(pid: str, body: AutomationModeIn):
    """Coding Studio delivery mode per repo: 'pr' (ready-to-merge PR) or 'auto' (commit to default branch)."""
    if body.mode not in ("pr", "auto"):
        raise HTTPException(400, "mode must be 'pr' or 'auto'")
    if not await db.get_project(pid):
        raise HTTPException(404, "No such project")
    s = await db.get_settings()
    modes = agent._automation_modes(s)
    modes[str(pid)] = body.mode
    await db.set_setting("automation_modes", json.dumps(modes))
    return {"ok": True, "mode": body.mode}


# ---------- chat ----------
class ChatIn(BaseModel):
    message: str
    mode: str = "studio"  # "general" = plain assistant (no repo/tools); "studio" = full coding agent
    model: str | None = None  # optional per-message model override (composer Model picker); None = Vault preset


@app.post("/api/cancel-fix", dependencies=[Depends(auth)])
async def cancel_fix():
    await db.set_setting("pending_fix", None)
    return {"ok": True}


@app.post("/api/chat", dependencies=[Depends(auth)])
async def chat(body: ChatIn):
    override = body.model or None
    if body.mode == "general":
        return await agent.run_general_chat(body.message[:4000], "web", model_override=override)
    return await agent.run_agent(body.message[:4000], "web", model_override=override)


# ---------- public Judge Demo chat (no auth; in-memory rate limit; read-only sandbox) ----------
class DemoChatIn(BaseModel):
    message: str = ""
    history: list = []
    mode: str = "studio"
    model: str | None = None  # optional composer Model-picker override
    demo_repo: str | None = None
    automation_mode: str | None = None


_DEMO_HITS: dict[str, list[float]] = {}
_DEMO_LIMIT = 20          # requests per IP per hour — protects the owner's free AI quota
_DEMO_WINDOW = 3600.0
_DEMO_MAX_CHARS = 1000


def _demo_rate_limited(request: Request) -> float:
    """Seconds until the hourly budget resets (>0 when limited); records the hit when allowed."""
    ip = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
    if not ip:
        ip = request.client.host if request.client else "unknown"
    now = time.time()
    hits = [t for t in _DEMO_HITS.get(ip, []) if now - t < _DEMO_WINDOW]
    if len(hits) >= _DEMO_LIMIT:
        _DEMO_HITS[ip] = hits
        return max(1.0, _DEMO_WINDOW - (now - hits[0]))
    hits.append(now)
    _DEMO_HITS[ip] = hits  # allowed: fall through to the 0.0 return below
    if len(_DEMO_HITS) > 1000:  # opportunistically drop fully-expired IPs so the dict stays bounded
        for k in [k for k, v in _DEMO_HITS.items() if not any(now - t < _DEMO_WINDOW for t in v)]:
            _DEMO_HITS.pop(k, None)
    return 0.0


@app.post("/api/demo/chat")  # intentionally PUBLIC (no auth): judges chat with zero setup
async def demo_chat(body: DemoChatIn, request: Request):
    """Read-only demo sandbox over the server's Vault AI settings. Never exposes settings,
    never passes tools — the LLM only sees simulated demo-repo context (agent.run_demo_chat)."""
    retry_after = _demo_rate_limited(request)
    if retry_after > 0:
        raise HTTPException(429, "Demo rate limit reached (20 requests/hour per IP). Please wait a while — the local sandbox reply will be used meanwhile.",
                            headers={"Retry-After": str(int(retry_after))})
    mode = body.mode if body.mode in ("general", "studio") else "studio"
    return await agent.run_demo_chat(
        (body.message or "")[:_DEMO_MAX_CHARS], body.history or [], mode,
        body.demo_repo, body.automation_mode, model_override=body.model or None)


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
                "ms": int((time.time() - start) * 1000), "error": None,
                "usage": msg.get("usage") or {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}}
    except Exception as e:
        return {"label": label, "model": model, "reply": "",
                "ms": int((time.time() - start) * 1000), "error": str(e)[:300],
                "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}}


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


@app.get("/api/github/repos", dependencies=[Depends(auth)])
async def github_repos():
    """Repos visible to the saved GitHub token — the Coding Studio picker (no manual URL pasting)."""
    s = await db.get_settings()
    if not s.get("github_token"):
        raise HTTPException(400, "GitHub token not set. Add it in the Vault and the repos will load here automatically.")
    return await gt.list_repos(s.get("github_token", ""))


def _vercel_name(p: dict | None) -> str:
    if not p:
        return ""
    return p.get("vercel_project") or (p.get("github_repo") or "").split("/")[-1] or ""


async def _resolve_project(pid: str | None) -> dict | None:
    s = await db.get_settings()
    return await db.get_project(pid or s.get("active_project_id"))


@app.get("/api/vercel/logs", dependencies=[Depends(auth)])
async def vercel_logs(pid: str | None = None, deployment_id: str | None = None):
    """Build/runtime logs for one deployment (defaults to the latest FAILED one, else latest)."""
    s = await db.get_settings()
    p = await db.get_project(pid or s.get("active_project_id"))
    if not p:
        return {"deployment_id": None, "state": None, "url": None, "logs": "No active project."}
    dep = None
    if deployment_id:
        dep = {"id": deployment_id, "state": None, "url": None}
    else:
        dep = await vt.latest_deployment(s.get("vercel_token", ""), _vercel_name(p), s.get("vercel_team_id"), failed_only=True)
        if not dep:
            dep = await vt.latest_deployment(s.get("vercel_token", ""), _vercel_name(p), s.get("vercel_team_id"))
    if not dep:
        return {"deployment_id": None, "state": None, "url": None, "logs": "No deployments found for this project."}
    logs = await vt.build_logs(s.get("vercel_token", ""), dep["id"], s.get("vercel_team_id"))
    return {"deployment_id": dep["id"], "state": dep.get("state"), "url": dep.get("url"), "logs": logs}


@app.post("/api/vercel/redeploy", dependencies=[Depends(auth)])
async def vercel_redeploy(body: dict | None = Body(default=None)):
    """Redeploy a deployment (defaults to the latest) as a fresh production deployment."""
    body = body or {}
    s = await db.get_settings()
    p = await db.get_project(body.get("pid") or s.get("active_project_id"))
    if not p:
        raise HTTPException(404, "No active project")
    dep_id = body.get("deployment_id")
    if not dep_id:
        dep = await vt.latest_deployment(s.get("vercel_token", ""), _vercel_name(p), s.get("vercel_team_id"))
        if not dep:
            raise HTTPException(404, "No deployment to redeploy")
        dep_id = dep["id"]
    return await vt.redeploy(s.get("vercel_token", ""), dep_id, _vercel_name(p), s.get("vercel_team_id"))


@app.post("/api/vercel/promote", dependencies=[Depends(auth)])
async def vercel_promote(body: dict | None = Body(default=None)):
    """Promote a preview deployment to Production."""
    body = body or {}
    if not body.get("deployment_id"):
        raise HTTPException(400, "deployment_id is required")
    s = await db.get_settings()
    return await vt.promote(s.get("vercel_token", ""), body["deployment_id"], s.get("vercel_team_id"))


@app.post("/api/vercel/rollback", dependencies=[Depends(auth)])
async def vercel_rollback(body: dict | None = Body(default=None)):
    """Roll back Production to a previous good deployment (redeploys it as Production; defaults to the latest READY one)."""
    body = body or {}
    s = await db.get_settings()
    p = await db.get_project(body.get("pid") or s.get("active_project_id"))
    if not p:
        raise HTTPException(404, "No active project")
    dep_id = body.get("deployment_id")
    if not dep_id:
        deps = await vt.list_deployments(s.get("vercel_token", ""), _vercel_name(p), s.get("vercel_team_id"), 15)
        good = next((d for d in deps if d.get("state") == "READY"), None)
        if not good:
            raise HTTPException(404, "No previous successful deployment to roll back to")
        dep_id = good["id"]
    return await vt.redeploy(s.get("vercel_token", ""), dep_id, _vercel_name(p), s.get("vercel_team_id"))


@app.post("/api/vercel/register-webhook", dependencies=[Depends(auth_owner)])
async def register_vercel_webhook(request: Request):
    """Create a Vercel `deployment.error` webhook on the active project -> instant crash alerts."""
    s = await db.get_settings()
    p = await db.get_project(s.get("active_project_id"))
    if not p:
        raise HTTPException(404, "No active project")
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or ""
    url = f"https://{host}/api/vercel-webhook?secret={_derive('vercel')}"
    return await vt.register_webhook(s.get("vercel_token", ""), s.get("vercel_team_id"), url, _vercel_name(p))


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


# ---------- Vercel crash webhook + daily cron digest ----------
def _vercel_webhook_ok(request: Request, raw: bytes) -> bool:
    """Accept our derived ?secret=… (set when registering the webhook) or a genuine
    Vercel x-vercel-signature (HMAC-SHA1 over the raw body with the derived secret,
    or with VERCEL_WEBHOOK_SECRET when that env var is configured)."""
    secrets = [_derive("vercel")]
    env_secret = os.environ.get("VERCEL_WEBHOOK_SECRET", "")
    if env_secret:
        secrets.append(env_secret)
    qs = request.query_params.get("secret", "")
    if qs and any(_safe_eq(qs, s) for s in secrets):
        return True
    sig = request.headers.get("x-vercel-signature", "")
    if sig:
        for s in secrets:
            expected = hmac.new(s.encode(), raw, hashlib.sha1).hexdigest()
            if _safe_eq(sig, expected):
                return True
    return False


async def _triage_vercel_failure(s: dict, project: dict, deployment: dict, logs: str, request: Request):
    """Instant crash diagnostics for a failed Vercel deployment. Best-effort: never raises.

    Pulls the root cause with the agent (exact failure logs are already in the prompt),
    generates a propose_fix patch WITHOUT committing, and Telegram-messages the owner:
    which app crashed, why, the log tail, and a 1-click Apply button (or an app link).
    """
    try:
        score_line = ""
        try:
            res = await audit.run_audit(s.get("github_token"), project.get("github_repo"), project.get("live_url"))
            await db.update("projects", {"id": project["id"]}, {"last_score": res["score"], "last_audit": res})
            score_line = audit.format_audit(project["name"], res)[:1500]
        except Exception:
            pass
        dep_id = deployment.get("id") or "unknown"
        prompt = (
            f"URGENT crash triage: Vercel fired deployment.error for {project['name']} "
            f"({project.get('github_repo')}). Failed deployment: {dep_id} {deployment.get('url') or ''}.\n"
            f"Exact Vercel build/runtime log tail:\n{logs[-4000:]}\n"
            + (f"Audit findings:\n{score_line}\n" if score_line else "")
            + "Find the single most likely root cause from the logs. If a code fix is clearly needed, "
              "call propose_fix with the smallest safe patch — do NOT commit to main; the owner approves with 1 click."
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
        lines = [f"Crash report: {project['name']} — Vercel deployment failed",
                 f"Deployment: {dep_id}" + (f" ({deployment['url']})" if deployment.get("url") else ""), "",
                 "Likely cause:", (out.get("reply") or "See log tail below.")[:1000].strip()]
        if logs.strip():
            lines += ["", "Log tail:", logs.strip()[-1200:]]
        if pending:
            lines += ["", f"A fix is proposed (not committed). Review & apply in 1 click: {link}"]
        elif link:
            lines += ["", f"Open AppSupervisor to investigate / propose a fix: {link}"]
        body = "\n".join(lines)
        if pending:
            markup = {"inline_keyboard": [[{"text": "✅ Apply fix", "callback_data": "fix:apply"},
                                           {"text": "Discard", "callback_data": "fix:cancel"}]]}
        elif link:
            markup = {"inline_keyboard": [[{"text": "🔧 Open in AppSupervisor", "url": link}]]}
        else:
            markup = None
        if s.get("telegram_bot_token") and s.get("telegram_user_id"):
            await tgw.send(s["telegram_bot_token"], s["telegram_user_id"], body, markup=markup)
        if s.get("owner_email"):
            subj = f"Crash: {project['name']} Vercel deployment failed" + (" — fix proposed, approval needed" if pending else "")
            await mailer.send_email(s, s["owner_email"], subj, body)
    except Exception as e:  # triage is best-effort; the alert row was already logged
        print(f"vercel triage error: {type(e).__name__}: {str(e)[:200]}")


@app.post("/api/vercel-webhook")
async def vercel_webhook(request: Request):
    """Vercel deployment webhook. On deployment.error: fetch the failure logs, run the AI
    root-cause triage (propose_fix, never auto-commit), and Telegram the owner instantly."""
    raw = await request.body()
    if not _vercel_webhook_ok(request, raw):
        raise HTTPException(401, "Bad secret")
    try:
        body = json.loads(raw or b"{}")
    except Exception:
        body = {}
    if not isinstance(body, dict):
        body = {}
    event_type = str(body.get("type") or "")
    if event_type not in ("deployment.error", "deployment-error"):
        return {"ok": True, "ignored": event_type or "unknown"}
    payload = body.get("payload") if isinstance(body.get("payload"), dict) else body
    deployment = payload.get("deployment") if isinstance(payload.get("deployment"), dict) else {}
    proj_info = payload.get("project") if isinstance(payload.get("project"), dict) else {}
    dep_id = deployment.get("id") or payload.get("deploymentId") or body.get("deploymentId") or ""
    dep_url = deployment.get("url") or payload.get("url") or ""
    proj_name = (proj_info.get("name") or deployment.get("name") or deployment.get("projectName")
                 or payload.get("projectName") or "")
    deployment = {"id": dep_id, "url": dep_url, "name": proj_name}
    s = await db.get_settings()
    project = None
    for pr in await db.list_projects():
        if proj_name and (pr.get("vercel_project") == proj_name or pr["name"].lower() == proj_name.lower()
                          or (pr.get("github_repo") or "").rstrip("/").split("/")[-1] == proj_name):
            project = pr
            break
    logs = ""
    if dep_id and s.get("vercel_token"):
        try:
            logs = await vt.build_logs(s.get("vercel_token", ""), dep_id, s.get("vercel_team_id"))
        except Exception as e:
            print(f"vercel webhook log fetch failed: {type(e).__name__}")
    text = (f"Vercel deployment.error: {proj_name or project and project['name'] or 'unknown app'} "
            f"({dep_id}) {dep_url}".strip())
    await db.log_chat("alert", text, "vercel", project and project["id"], {"state": "deployment.error", "deployment_id": dep_id})
    if not project:
        return {"ok": True, "matched": False}
    await db.update("projects", {"id": project["id"]}, {"last_status": "deploy failed"})
    await _triage_vercel_failure(s, project, deployment, logs, request)
    return {"ok": True, "matched": True, "project": project["name"]}


def _cron_ok(request: Request) -> bool:
    """Vercel Cron sends `Authorization: Bearer $CRON_SECRET` when the CRON_SECRET env var
    exists; also accept the derived secret (?secret= / x-cron-secret / Bearer) for manual runs."""
    bearer = _bearer(request.headers.get("authorization", ""))
    cron_secret = os.environ.get("CRON_SECRET", "")
    if cron_secret and _safe_eq(bearer, cron_secret):
        return True
    derived = _derive("cron")
    candidates = {bearer, request.headers.get("x-cron-secret", ""), request.query_params.get("secret", "")}
    return any(c and _safe_eq(c, derived) for c in candidates)


async def _daily_report(s: dict) -> tuple[str, int, int]:
    """24h digest text: per tracked app — health, score, uptime %, latest Vercel deployment."""
    projects = await db.list_projects()
    monitors: list = []
    if s.get("uptime_api_key"):
        try:
            monitors = await ut.monitors(s.get("uptime_api_key", ""))
        except Exception:
            monitors = []

    def mon_for(pr: dict):
        for m in monitors:
            if (pr.get("uptime_monitor_id") and str(pr["uptime_monitor_id"]) == str(m.get("id"))) or \
               (pr.get("live_url") and m.get("url") and pr["live_url"].rstrip("/") == m["url"].rstrip("/")) or \
               (pr.get("name") and m.get("name") and pr["name"].lower() == m["name"].lower()):
                return m
        return None

    lines = [f"AppSupervisor daily digest — {datetime.now(timezone.utc).strftime('%Y-%m-%d')}"]
    down = 0
    for pr in projects:
        m = mon_for(pr)
        dep = None
        if s.get("vercel_token"):
            try:
                dep = await vt.latest_deployment(s.get("vercel_token", ""), _vercel_name(pr), s.get("vercel_team_id"))
            except Exception:
                dep = None
        status = (m or {}).get("status") or pr.get("last_status") or "unknown"
        if status in ("down", "seems down"):
            down += 1
        icon = "🔴" if status in ("down", "seems down") else "🟢" if status == "up" else "⚪"
        bits = [f"{icon} {pr['name']}", f"status: {status}"]
        if pr.get("last_score") is not None:
            bits.append(f"score: {pr['last_score']}/100")
        if m and m.get("uptime_24h"):
            bits.append(f"uptime 24h: {m['uptime_24h']}%")
        if dep:
            bits.append(f"latest deploy: {dep.get('state')} {dep.get('url') or dep.get('id')}")
        lines.append(" • ".join(bits))
        if m and pr.get("uptime_monitor_id"):
            try:
                await db.update("projects", {"id": pr["id"]},
                                {"last_status": "down" if status in ("down", "seems down") else "healthy" if status == "up" else pr.get("last_status")})
            except Exception:
                pass
    lines.append(f"Summary: {len(projects)} app(s) tracked, {down} down.")
    return "\n".join(lines), len(projects), down


@app.api_route("/api/cron/daily-report", methods=["GET", "POST"])
async def cron_daily_report(request: Request):
    """Vercel Cron (daily 09:00, see vercel.json): checks every tracked app and
    Telegram-messages a structured health digest. One failing app never blocks the report."""
    if not _cron_ok(request):
        raise HTTPException(401, "Bad cron secret")
    s = await db.get_settings()
    text, count, down = await _daily_report(s)
    sent = False
    if s.get("telegram_bot_token") and s.get("telegram_user_id"):
        await tgw.send(s["telegram_bot_token"], s["telegram_user_id"], text)
        sent = True
    await db.log_chat("alert", f"Daily digest sent ({count} app(s), {down} down).", "cron", None, {"sent": sent})
    return {"ok": True, "sent": sent, "apps": count, "down": down, "report": text}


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
