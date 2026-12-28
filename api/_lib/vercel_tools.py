"""Vercel REST helpers (token, BYOK)."""
import httpx

API = "https://api.vercel.com"


async def vc(token: str, method: str, path: str, team: str | None = None, **kw):
    if not token:
        raise RuntimeError("Vercel token not configured (add it in the Vault)")
    params = dict(kw.pop("params", {}) or {})
    if team:
        params["teamId"] = team
    async with httpx.AsyncClient(timeout=25) as c:
        r = await c.request(method, API + path, headers={"Authorization": f"Bearer {token}"}, params=params, **kw)
    if r.status_code >= 400:
        raise RuntimeError(f"Vercel {r.status_code}: {r.text[:300]}")
    return r.json() if r.text else {}


async def whoami(token: str, team: str | None = None) -> dict:
    return await vc(token, "GET", "/v2/user", team)


async def list_deployments(token: str, project: str, team: str | None = None, limit: int = 8) -> list[dict]:
    d = await vc(token, "GET", "/v6/deployments", team, params={"app": project, "limit": limit})
    return [{"id": x["uid"], "url": x.get("url"), "state": x.get("state") or x.get("readyState"),
             "target": x.get("target"), "created": x.get("created"),
             "commit": (x.get("meta") or {}).get("githubCommitMessage")} for x in d.get("deployments", [])]


async def latest_deployment(token: str, project: str, team: str | None = None, failed_only: bool = False) -> dict | None:
    for d in await list_deployments(token, project, team, 15):
        if not failed_only or d["state"] == "ERROR":
            return d
    return None


async def build_logs(token: str, deployment_id: str, team: str | None = None, max_lines: int = 80) -> str:
    ev = await vc(token, "GET", f"/v3/deployments/{deployment_id}/events", team, params={"limit": -1})
    lines = [(e.get("payload") or {}).get("text") or e.get("text") or "" for e in ev if isinstance(e, dict)]
    lines = [l for l in lines if l]
    return "\n".join(lines[-max_lines:])


async def redeploy(token: str, deployment_id: str, name: str, team: str | None = None) -> dict:
    d = await vc(token, "POST", "/v13/deployments", team, params={"forceNew": 1},
                 json={"name": name, "deploymentId": deployment_id, "target": "production"})
    return {"id": d.get("id"), "url": d.get("url"), "state": d.get("readyState")}
