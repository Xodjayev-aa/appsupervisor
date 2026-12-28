"""Email sending via Resend (BYOK): login access codes + generic agent/alert mail.

send_access_code() reports sent=False when no Resend key is configured, so the
owner invite flow can show the code to the owner to forward manually.
send_email() is the generic sender used by the agent's send_email tool and by
downtime alerts; it raises RuntimeError when mail is not configured.
"""
import html
from urllib.parse import quote

import httpx

RESEND_API = "https://api.resend.com/emails"
DEFAULT_FROM = "AppSupervisor Login <onboarding@resend.dev>"


def from_address(settings: dict) -> str:
    """Professional sender: resend_from_email wins; legacy mail_from is the fallback."""
    return settings.get("resend_from_email") or settings.get("mail_from") or DEFAULT_FROM


async def send_email(settings: dict, to: str, subject: str, text: str, html_body: str | None = None) -> dict:
    key = settings.get("resend_api_key")
    if not key:
        raise RuntimeError("Resend API key not configured in the Vault (add resend_api_key)")
    body = {"from": from_address(settings), "to": [to], "subject": subject, "text": text}
    if html_body:
        body["html"] = html_body
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.post(RESEND_API, json=body,
                         headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    if r.status_code >= 400:
        raise RuntimeError(f"Resend {r.status_code}: {r.text[:200]}")
    return {"sent": True, "to": to, "id": (r.json() or {}).get("id")}


async def send_access_code(settings: dict, to: str, code: str, app_url: str = "") -> dict:
    if not settings.get("resend_api_key"):
        return {"sent": False, "detail": "Resend API key not configured in the Vault (add resend_api_key), so no email was sent."}
    origin = (app_url or "https://appsupervisor.vercel.app").rstrip("/")
    # Deep link: the login page pre-fills this email and jumps to the code step.
    link = f"{origin}/?email={quote(to, safe='')}&step=code"
    text = (
        f"Your AppSupervisor access code is: {code}\n\n"
        f"Copy this code and enter it in AppSupervisor with your email address:\n{code}\n\n"
        f"Or open this link (your email will be pre-filled):\n{link}\n\n"
        f"It expires in 15 minutes. If you did not ask for this code, ignore this email."
    )
    # No big CTA button (emails can't run JS clipboard actions): the code sits in a
    # tap-friendly, select-all box so it's one long-press/triple-click to copy.
    html_body = (
        f"<div style=\"font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#18181b\">"
        f"<h1 style=\"font-size:18px;margin:0 0 4px\">AppSupervisor</h1>"
        f"<p style=\"color:#52525b;font-size:13px;margin:0 0 16px\">Your sign-in access code</p>"
        f"<p style=\"font-size:14px\">Copy this code and enter it in AppSupervisor with your email:</p>"
        f"<div title=\"Copy this code\" style=\"background:#f4f4f5;border:1px solid #e4e4e7;border-radius:10px;padding:16px;text-align:center;margin:16px 0\">"
        f"<span style=\"font-size:28px;font-weight:700;letter-spacing:8px;color:#18181b;user-select:all;-webkit-user-select:all\">{html.escape(code)}</span>"
        f"</div>"
        f"<p style=\"color:#52525b;font-size:13px;line-height:1.5\">Tip: long-press (phone) or triple-click (desktop) the code to copy it. "
        f"It expires in 15 minutes. Or open <a href=\"{html.escape(link, quote=True)}\" style=\"color:#059669\">AppSupervisor</a> — "
        f"your email will be pre-filled and you just paste the code. If you did not ask for this code, ignore this email.</p>"
        f"</div>"
    )
    return await send_email(settings, to, "Your AppSupervisor access code", text, html_body)
