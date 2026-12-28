"""UptimeRobot API v2 helpers."""
import httpx

API = "https://api.uptimerobot.com/v2"
STATUS = {0: "paused", 1: "not checked", 2: "up", 8: "seems down", 9: "down"}


async def ur(key: str, endpoint: str, **data):
    if not key:
        raise RuntimeError("UptimeRobot API key not configured (add it in the Vault)")
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.post(f"{API}/{endpoint}", data={"api_key": key, "format": "json", **data},
                         headers={"Cache-Control": "no-cache"})
    j = r.json()
    if j.get("stat") != "ok":
        raise RuntimeError(f"UptimeRobot: {j.get('error') or j}")
    return j


async def account(key: str) -> dict:
    return (await ur(key, "getAccountDetails")).get("account", {})


async def monitors(key: str) -> list[dict]:
    j = await ur(key, "getMonitors", all_time_uptime_ratio="1", custom_uptime_ratios="1-7-30")
    out = []
    for m in j.get("monitors", []):
        ratios = (m.get("custom_uptime_ratio") or "").split("-")
        out.append({"id": str(m["id"]), "name": m.get("friendly_name"), "url": m.get("url"),
                    "status": STATUS.get(m.get("status"), "unknown"),
                    "uptime_24h": ratios[0] if ratios else None,
                    "uptime_7d": ratios[1] if len(ratios) > 1 else None,
                    "uptime_30d": ratios[2] if len(ratios) > 2 else None})
    return out


async def register_webhook(key: str, alert_url: str) -> dict:
    """Create a webhook alert contact. UptimeRobot substitutes the *placeholders*."""
    qs = ("&monitorID=*monitorID*&monitorURL=*monitorURL*&monitorFriendlyName=*monitorFriendlyName*"
          "&alertType=*alertType*&alertDetails=*alertDetails*")
    j = await ur(key, "newAlertContact", type="5", friendly_name="AppSupervisor", value=alert_url + qs)
    return j.get("alertcontact", {})
