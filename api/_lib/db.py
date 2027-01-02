"""Minimal Supabase PostgREST client (httpx). Server-side only: uses the service_role key."""
import os
from datetime import datetime, timezone
from typing import Any
import httpx
import crypto

SECRET_KEYS = {"ai_api_key", "github_token", "vercel_token", "uptime_api_key", "telegram_bot_token", "resend_api_key"}
PLAIN_KEYS = {
    "ai_base_url", "planner_model", "coder_model", "telegram_user_id",
    "vercel_team_id", "active_project_id", "pending_fix", "mail_from",
    "resend_from_email", "owner_email",
    # JSON map {project_id: "pr" | "auto"} — per-repo Coding Studio automation mode.
    "automation_modes",
}
ALL_KEYS = SECRET_KEYS | PLAIN_KEYS


def _cfg() -> tuple[str, dict]:
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_SERVICE_KEY", "")
    if not url or not key:
        raise RuntimeError("SUPABASE_URL / SUPABASE_SERVICE_KEY env vars are not set")
    return f"{url}/rest/v1", {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"}


async def _req(method: str, table: str, params: dict | None = None, json: Any = None, prefer: str | None = None):
    base, headers = _cfg()
    if prefer:
        headers = {**headers, "Prefer": prefer}
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.request(method, f"{base}/{table}", params=params, json=json, headers=headers)
    if r.status_code >= 400:
        raise RuntimeError(f"Supabase {r.status_code}: {r.text[:300]}")
    return r.json() if r.text else []


async def select(table: str, **params) -> list[dict]:
    params.setdefault("select", "*")
    return await _req("GET", table, params)


async def insert(table: str, row: dict) -> dict:
    rows = await _req("POST", table, json=row, prefer="return=representation")
    return rows[0] if rows else {}


async def update(table: str, match: dict, patch: dict) -> list[dict]:
    params = {k: f"eq.{v}" for k, v in match.items()}
    return await _req("PATCH", table, params, json=patch, prefer="return=representation")


async def delete(table: str, match: dict) -> None:
    await _req("DELETE", table, {k: f"eq.{v}" for k, v in match.items()})


# ---- settings ----
async def get_settings() -> dict[str, str]:
    """Settings with Vault secrets transparently decrypted (legacy plaintext passes through).

    A secret that fails its integrity check (APP_ACCESS_TOKEN rotated/lost) is treated
    as unset rather than returned as ciphertext garbage.
    """
    rows = await select("settings")
    out: dict[str, str] = {}
    for r in rows:
        if r.get("value") is None:
            continue
        key, value = r["key"], r["value"]
        if key in SECRET_KEYS and crypto.is_encrypted(value):
            try:
                value = crypto.decrypt_value(value)
            except Exception as e:
                print(f"vault decrypt failed for {key}: {type(e).__name__}")
                continue
        out[key] = value
    # Lazy migration: re-encrypt any legacy plaintext secrets so existing Vault
    # values become encrypted-at-rest without the owner re-typing them.
    for k in sorted(SECRET_KEYS.intersection(out)):
        if not crypto.is_encrypted(out[k]):
            try:
                await set_setting(k, out[k])
            except Exception:
                pass
    return out


async def set_setting(key: str, value: str | None) -> None:
    if key not in ALL_KEYS:
        raise ValueError(f"unknown setting {key}")
    if value is None:
        await delete("settings", {"key": key})
    else:
        if key in SECRET_KEYS:
            value = crypto.encrypt_value(value)  # encrypted at rest in Supabase
        await _req("POST", "settings", {"on_conflict": "key"},
                   json={"key": key, "value": value, "updated_at": datetime.now(timezone.utc).isoformat()},
                   prefer="resolution=merge-duplicates")


# ---- projects ----
async def list_projects() -> list[dict]:
    return await select("projects", order="created_at.asc")


async def get_project(pid: str | None) -> dict | None:
    if not pid:
        return None
    rows = await select("projects", id=f"eq.{pid}", limit="1")
    return rows[0] if rows else None


async def find_project(query: str) -> dict | None:
    q = query.strip().lower()
    for p in await list_projects():
        if q in (p["name"].lower(), (p.get("github_repo") or "").lower()) or \
           (p.get("github_repo") or "").lower().endswith("/" + q):
            return p
    for p in await list_projects():
        if q in p["name"].lower() or q in (p.get("github_repo") or "").lower():
            return p
    return None


async def active_project(settings: dict | None = None) -> dict | None:
    s = settings if settings is not None else await get_settings()
    return await get_project(s.get("active_project_id"))


async def log_chat(role: str, content: str, source: str = "web", project_id: str | None = None, meta: dict | None = None):
    return await insert("chat_history", {"role": role, "content": content, "source": source,
                                         "project_id": project_id, "meta": meta or {}})


# ---- access users (email-code login; only a hash of the code is ever stored) ----
async def get_access_user(email: str) -> dict | None:
    rows = await select("access_users", email=f"eq.{email}", limit="1")
    return rows[0] if rows else None


async def save_access_code(email: str, code_hash: str, expires_at: str) -> None:
    patch = {"code_hash": code_hash, "code_expires_at": expires_at, "attempts": 0, "revoked": False}
    if await get_access_user(email):
        await update("access_users", {"email": email}, patch)
    else:
        await insert("access_users", {"email": email, **patch})


async def list_access_users() -> list[dict]:
    return await select("access_users", select="email,revoked,created_at,last_login_at", order="created_at.asc")


async def revoke_access_user(email: str) -> None:
    await update("access_users", {"email": email},
                 {"revoked": True, "code_hash": None, "code_expires_at": None, "attempts": 0})


async def log_tool(tool: str, args: dict, summary: str, ok: bool, project_id: str | None):
    try:
        await insert("tool_logs", {"tool": tool, "args": args, "result_summary": summary[:500],
                                   "ok": ok, "project_id": project_id})
    except Exception:
        pass
