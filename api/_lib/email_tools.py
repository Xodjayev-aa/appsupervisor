"""Email sending via Resend (BYOK). Used for login access codes.

Without a Resend API key in the Vault, send_access_code() reports sent=False and the
caller (owner invite flow) shows the code to the owner so they can forward it manually.
"""
import html
from urllib.parse import quote

import httpx

RESEND_API = "https://api.resend.com/emails"
DEFAULT_FROM = "AppSupervisor Login <onboarding@resend.dev>"


async def send_access_code(settings: dict, to: str, code: str, app_url: str = "") -> dict:
    key = settings.get("resend_api_key")
    if not key:
        return {"sent": False, "detail": "Resend API key not configured in the Vault (add resend_api_key), so no email was sent."}
    origin = (app_url or "https://appsupervisor.vercel.app").rstrip("/")
    # Deep link: the login page pre-fills this email and jumps to the code step.
    link = f"{origin}/?email={quote(to, safe='')}&step=code"
    text = (
        f"Your AppSupervisor access code is: {code}\n\n"
        f"Tap this link to sign in (your email is already filled in):\n{link}\n\n"
        f"Or open {origin} and enter this code with your email address. "
        "It expires in 15 minutes. If you did not ask for this code, ignore this email."
    )
    body = {
        "from": settings.get("mail_from") or DEFAULT_FROM,
        "to": [to],
        "subject": "Your AppSupervisor access code",
        "text": text,
        "html": (
            f"<div style=\"font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#18181b\">"
            f"<h1 style=\"font-size:18px;margin:0 0 4px\">AppSupervisor</h1>"
            f"<p style=\"color:#52525b;font-size:13px;margin:0 0 16px\">Your sign-in access code</p>"
            f"<p style=\"font-size:14px\">Use this code to sign in:</p>"
            f"<p style=\"font-size:28px;font-weight:700;letter-spacing:8px;margin:12px 0;color:#18181b\">{html.escape(code)}</p>"
            f"<p style=\"margin:20px 0\">"
            f"<a href=\"{html.escape(link, quote=True)}\" style=\"display:inline-block;background:#059669;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:8px\">Open AppSupervisor &amp; sign in</a>"
            f"</p>"
            f"<p style=\"color:#52525b;font-size:13px;line-height:1.5\">The link pre-fills your email — just enter the code above. "
            f"It expires in 15 minutes. If you did not ask for this code, ignore this email.</p>"
            f"</div>"
        ),
    }
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.post(RESEND_API, json=body,
                         headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    if r.status_code >= 400:
        raise RuntimeError(f"Resend {r.status_code}: {r.text[:200]}")
    return {"sent": True, "id": (r.json() or {}).get("id")}
