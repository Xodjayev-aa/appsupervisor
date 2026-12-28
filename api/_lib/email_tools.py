"""Email sending via Resend (BYOK). Used for login access codes.

Without a Resend API key in the Vault, send_access_code() reports sent=False and the
caller (owner invite flow) shows the code to the owner so they can forward it manually.
"""
import html

import httpx

RESEND_API = "https://api.resend.com/emails"
DEFAULT_FROM = "AppSupervisor <onboarding@resend.app>"


async def send_access_code(settings: dict, to: str, code: str, app_url: str = "") -> dict:
    key = settings.get("resend_api_key")
    if not key:
        return {"sent": False, "detail": "Resend API key not configured in the Vault (add resend_api_key), so no email was sent."}
    origin = app_url or "https://appsupervisor.vercel.app"
    text = (
        f"Your AppSupervisor access code is: {code}\n\n"
        f"Open {origin} and enter this code with your email address. "
        "It expires in 15 minutes. If you did not ask for this code, ignore this email."
    )
    body = {
        "from": settings.get("mail_from") or DEFAULT_FROM,
        "to": [to],
        "subject": "Your AppSupervisor access code",
        "text": text,
        "html": (
            f"<p>Your AppSupervisor access code is:</p>"
            f"<p style=\"font-size:24px;font-weight:700;letter-spacing:4px\">{html.escape(code)}</p>"
            f"<p>Open <a href=\"{html.escape(origin, quote=True)}\">{html.escape(origin)}</a> and enter this code "
            "with your email address. It expires in 15 minutes. If you did not ask for this code, ignore this email.</p>"
        ),
    }
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.post(RESEND_API, json=body,
                         headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    if r.status_code >= 400:
        raise RuntimeError(f"Resend {r.status_code}: {r.text[:200]}")
    return {"sent": True, "id": (r.json() or {}).get("id")}
