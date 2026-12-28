"""AppSupervisor API: FastAPI entrypoint for Vercel Serverless (api/index.py)."""
import hashlib
import hmac
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "_lib"))

from fastapi import Depends, FastAPI, Header, HTTPException, Request  # noqa: E402
from pydantic import BaseModel  # noqa: E402

import agent  # noqa: E402
import connections  # noqa: E402
import db  # noqa: E402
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


async def auth(authorization: str = Header(default="")):
    expected = os.environ.get("APP_ACCESS_TOKEN", "")
    scheme, _, given = authorization.partition(" ")
    if not expected or scheme.lower() != "bearer" or not _safe_eq(given.strip(), expected):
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


@app.delete("/api/projects/{pid}", dependencies=[Depends(auth)])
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


@app.post("/api/uptime/register-webhook", dependencies=[Depends(auth)])
async def register_uptime_webhook(request: Request):
    s = await db.get_settings()
    host = request.headers.get("x-forwarded-host") or request.headers.get("host")
    url = f"https://{host}/api/uptime-alert?secret={_derive('uptime')}"
    return await ut.register_webhook(s.get("uptime_api_key", ""), url)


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
    await tgw.notify_owner(await db.get_settings(), text)
    return {"ok": True}


# ---------- settings / vault ----------
@app.get("/api/settings", dependencies=[Depends(auth)])
async def get_settings():
    s = await db.get_settings()
    out = {}
    for k in sorted(db.ALL_KEYS - {"active_project_id", "pending_fix"}):
        v = s.get(k)
        out[k] = {"set": bool(v), "value": None if k in db.SECRET_KEYS else v,
                  "hint": ("••••" + v[-4:]) if v and k in db.SECRET_KEYS and len(v) > 8 else ("••••" if v and k in db.SECRET_KEYS else None)}
    out["_env"] = {"supabase": bool(os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SERVICE_KEY"))}
    return out


@app.put("/api/settings", dependencies=[Depends(auth)])
async def put_settings(body: dict[str, str | None]):
    """Empty string/missing = unchanged; null = delete."""
    for k, v in body.items():
        if k in ("active_project_id", "pending_fix") or k not in db.ALL_KEYS:
            continue
        if v == "":
            continue
        await db.set_setting(k, v.strip() if v else None)
    return {"ok": True}


@app.post("/api/settings/test/{service}", dependencies=[Depends(auth)])
async def test_service(service: str):
    return await connections.test_service(service, await db.get_settings())


@app.post("/api/telegram/setup", dependencies=[Depends(auth)])
async def telegram_setup(request: Request):
    s = await db.get_settings()
    tok = s.get("telegram_bot_token")
    if not tok or not s.get("telegram_user_id"):
        raise HTTPException(400, "Set bot token and authorized user id first")
    host = request.headers.get("x-forwarded-host") or request.headers.get("host")
    return await tgw.tg(tok, "setWebhook", url=f"https://{host}/api/telegram", secret_token=_derive("tg"),
                        allowed_updates=["message", "callback_query"], drop_pending_updates=True)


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
