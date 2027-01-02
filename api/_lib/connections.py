"""Connectivity checks for every integration (used by /start and the Vault 'Test' buttons)."""
import asyncio
import httpx
import db
import github_tools as gt
import vercel_tools as vt
import uptime_tools as ut

DEFAULT_BASE = "https://api.groq.com/openai/v1"

# 1-click AI provider presets (Vault). All three speak the OpenAI-compatible API,
# so switching provider = base URL + the provider's own API key + these model IDs.
# Names are honest: "Trained Dev/Coder/Fast" + the model's REAL provider ID, shown
# in full. We did not train these models — each was trained by its creator lab
# (OpenAI / Qwen) and is merely hosted free on Groq; the preset just selects it.
PRESETS = [
    {"id": "groq-trained-dev", "name": "Trained Dev · openai/gpt-oss-120b · Groq",
     "base_url": "https://api.groq.com/openai/v1",
     "planner_model": "openai/gpt-oss-120b", "coder_model": "openai/gpt-oss-120b",
     "note": "Real model: openai/gpt-oss-120b, trained by OpenAI and hosted free on Groq — "
             "the trained-for-dev all-rounder: 120B reasoning + tool calling on both planner "
             "and coder, 131K context, ~500 tok/s. Best all-round agent on Groq free "
             "(replaces the retired llama/qwen3-32b)."},
    {"id": "groq-trained-coder", "name": "Trained Coder · qwen/qwen3.8-27b · Groq",
     "base_url": "https://api.groq.com/openai/v1",
     "planner_model": "openai/gpt-oss-120b", "coder_model": "qwen/qwen3.8-27b",
     "note": "Real coder model: qwen/qwen3.8-27b, the code-trained Qwen model hosted free "
             "on Groq (preview — may change/disappear; 120B fallback is automatic in Arena). "
             "This is the one trained specifically for coding/dev: the openai/gpt-oss-120b "
             "planner drives the tools, the Qwen coder writes the code."},
    {"id": "groq-trained-fast", "name": "Trained Fast · openai/gpt-oss-20b · Groq",
     "base_url": "https://api.groq.com/openai/v1",
     "planner_model": "openai/gpt-oss-20b", "coder_model": "openai/gpt-oss-20b",
     "note": "Real model: openai/gpt-oss-20b, trained by OpenAI and hosted free on Groq — "
             "the fast trained dev model: 20B at ~1,000 tok/s with tool calling and 131K "
             "context. Great for audits, triage, and quick fixes; lighter on huge codegen "
             "than Trained Dev (the 120B)."},
    {"id": "gemini", "name": "Google AI Studio · gemini-2.5-flash (Free)",
     "base_url": "https://generativelanguage.googleapis.com/v1beta/openai",
     "planner_model": "gemini-2.5-flash", "coder_model": "gemini-2.5-flash",
     "note": "Real model: gemini-2.5-flash on Google AI Studio's free tier (OpenAI-compatible "
             "endpoint) — fast, large context, strong tool calling for the planner/coder loop."},
    {"id": "openrouter", "name": "OpenRouter Free Coder · qwen/qwen-2.5-coder-32b-instruct:free",
     "base_url": "https://openrouter.ai/api/v1",
     "planner_model": "meta-llama/llama-3.3-70b-instruct:free",
     "coder_model": "qwen/qwen-2.5-coder-32b-instruct:free",
     "note": "Coder model: qwen/qwen-2.5-coder-32b-instruct:free — Qwen's code-trained model, "
             "free on OpenRouter. The Llama 3.3 70B planner drives tools; Qwen writes the code."},
]


async def test_service(name: str, s: dict) -> dict:
    try:
        if name == "ai":
            base = (s.get("ai_base_url") or DEFAULT_BASE).rstrip("/")
            if not s.get("ai_api_key"):
                raise RuntimeError("not configured")
            async with httpx.AsyncClient(timeout=15) as c:
                r = await c.get(base + "/models", headers={"Authorization": f"Bearer {s['ai_api_key']}"})
            if r.status_code >= 400:
                raise RuntimeError(f"HTTP {r.status_code}")
            return {"ok": True, "detail": f"{len(r.json().get('data', []))} models"}
        if name == "github":
            u = await gt.whoami(s.get("github_token", ""))
            return {"ok": True, "detail": f"@{u['login']}"}
        if name == "vercel":
            u = await vt.whoami(s.get("vercel_token", ""), s.get("vercel_team_id"))
            return {"ok": True, "detail": (u.get("user") or {}).get("username", "ok")}
        if name == "supabase":
            await db.select("settings", limit="1")
            return {"ok": True, "detail": "read ok"}
        if name == "uptime":
            a = await ut.account(s.get("uptime_api_key", ""))
            return {"ok": True, "detail": f"{a.get('up_monitors', 0)} up / {a.get('down_monitors', 0)} down"}
        if name == "resend":
            key = s.get("resend_api_key")
            if not key:
                raise RuntimeError("not configured")
            async with httpx.AsyncClient(timeout=15) as c:
                r = await c.get("https://api.resend.com/domains", headers={"Authorization": f"Bearer {key}"})
            if r.status_code >= 400:
                raise RuntimeError(f"HTTP {r.status_code}")
            return {"ok": True, "detail": f"{len(r.json().get('data', []))} domain(s)"}
        if name == "telegram":
            tok = s.get("telegram_bot_token")
            if not tok:
                raise RuntimeError("not configured")
            async with httpx.AsyncClient(timeout=15) as c:
                r = await c.get(f"https://api.telegram.org/bot{tok}/getMe")
            j = r.json()
            if not j.get("ok"):
                raise RuntimeError(j.get("description", "bad token"))
            return {"ok": True, "detail": "@" + j["result"]["username"]}
        raise RuntimeError("unknown service")
    except Exception as e:
        return {"ok": False, "detail": str(e)[:140]}


async def check_all(s: dict) -> dict:
    names = ["ai", "github", "vercel", "supabase", "uptime"]
    res = await asyncio.gather(*[test_service(n, s) for n in names])
    return dict(zip(names, res))
