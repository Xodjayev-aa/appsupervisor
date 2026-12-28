"""Stateless Telegram webhook handler. Owner-locked. Shares state with the web app via Supabase."""
import httpx
import db
import agent
import connections
import supervisor_audit as audit

CHUNK = 4000        # Telegram hard limit is 4096 chars per message
MAX_TOTAL = 12000   # never spam more than 3 messages for one reply
HELP = (
    "Commands: /start /apps /repo <name> /audit /help\n"
    "/start — status of all integrations\n"
    "/apps — list tracked apps and their health scores\n"
    "/repo <name> — switch the active app\n"
    "/audit — audit the active app\n"
    "Or just type what you want done and I'll run the agent on the active app.\n"
    "(Tap the buttons below for quick actions.)"
)
# Registered with Telegram on webhook setup so the "/" menu shows the commands.
COMMANDS = [
    {"command": "start", "description": "Status of all integrations"},
    {"command": "apps", "description": "List tracked apps"},
    {"command": "repo", "description": "Switch active app: /repo <name>"},
    {"command": "audit", "description": "Audit the active app"},
    {"command": "help", "description": "Show bot help"},
]
# Persistent reply keyboard shown on /start so the bot is thumb-friendly on a phone.
KEYBOARD = {
    "keyboard": [
        [{"text": "📊 Status"}, {"text": "📱 Apps"}],
        [{"text": "🔍 Audit app"}, {"text": "❓ Help"}],
    ],
    "resize_keyboard": True,
    "one_time_keyboard": False,
}
LABEL_CMDS = {"📊 Status": "/status", "📱 Apps": "/apps", "🔍 Audit app": "/audit", "❓ Help": "/help"}


async def tg(token: str, method: str, **payload):
    async with httpx.AsyncClient(timeout=20) as c:
        r = await c.post(f"https://api.telegram.org/bot{token}/{method}", json=payload)
    return r.json()


async def send(token: str, chat_id: int | str, text: str, markup: dict | None = None):
    text = text if len(text) <= MAX_TOTAL else text[:MAX_TOTAL] + "\n...[truncated]"
    chunks = [text[i:i + CHUNK] for i in range(0, len(text), CHUNK)] or ["(empty)"]
    for i, ch in enumerate(chunks):
        p = {"chat_id": chat_id, "text": ch, "disable_web_page_preview": True}
        if markup and i == len(chunks) - 1:
            p["reply_markup"] = markup
        await tg(token, "sendMessage", **p)


async def typing(token: str, chat_id: int | str):
    """Show the 'typing...' indicator while slower work runs. Best-effort only."""
    try:
        await tg(token, "sendChatAction", chat_id=chat_id, action="typing")
    except Exception:
        pass


async def register_commands(token: str) -> dict:
    return await tg(token, "setMyCommands", commands=COMMANDS)


async def notify_owner(s: dict, text: str):
    if s.get("telegram_bot_token") and s.get("telegram_user_id"):
        await send(s["telegram_bot_token"], s["telegram_user_id"], text)


def _score_line(p: dict) -> str:
    sc = p.get("last_score")
    return f"{sc}/100 {p.get('last_status')}" if sc is not None else "not audited"


async def handle_update(update: dict) -> None:
    s = await db.get_settings()
    token, owner = s.get("telegram_bot_token"), str(s.get("telegram_user_id", ""))
    if not token or not owner:
        return

    cb = update.get("callback_query")
    if cb:
        chat_id = str((cb.get("from") or {}).get("id", ""))
        if chat_id != owner:
            return
        await tg(token, "answerCallbackQuery", callback_query_id=cb["id"])
        if cb.get("data") == "fix:cancel":
            await db.set_setting("pending_fix", None)
            await send(token, chat_id, "Proposed fix discarded.")
        elif cb.get("data") == "fix:apply":
            await typing(token, chat_id)
            try:
                res = await agent.apply_pending_fix(s)
                await send(token, chat_id, res["message"])
            except Exception as e:
                await send(token, chat_id, f"Fix failed: {e}")
        return

    msg = update.get("message")
    if not isinstance(msg, dict) or not msg.get("text"):
        return
    chat_id = str(msg["chat"]["id"])
    from_id = str((msg.get("from") or {}).get("id", ""))
    text = msg["text"].strip()
    if chat_id != owner or from_id != owner:
        # A stranger pressing /start in a private chat gets their own Telegram ID back —
        # handy when the owner needs that ID for the Vault. Everyone else: stay silent.
        if from_id and from_id != owner and chat_id == from_id and text.lower().split("@")[0].startswith("/start"):
            await send(token, chat_id,
                       "This AppSupervisor bot is private.\n"
                       f"Your Telegram user ID is {from_id}.\n"
                       "If you're the owner, paste this ID into the app's Vault (Telegram user ID) to activate the bot.")
        return  # silently ignore everyone except the owner

    text = LABEL_CMDS.get(text, text)  # quick-action button labels act as commands
    cmd, _, arg = text.partition(" ")
    cmd = cmd.split("@")[0].lower()

    try:
        if cmd in ("/start", "/status"):
            await typing(token, chat_id)
            res = await connections.check_all(s)
            names = {"ai": "AI provider", "github": "GitHub", "vercel": "Vercel", "supabase": "Supabase", "uptime": "UptimeRobot"}
            if s.get("resend_api_key"):
                res["resend"] = await connections.test_service("resend", s)
                names["resend"] = "Resend (email codes)"
            lines = ["AppSupervisor online.", "Telegram: OK"]
            lines += [f"{'✅' if v['ok'] else '❌'} {names[k]}: {'OK' if v['ok'] else 'FAIL'} ({v['detail']})" for k, v in res.items()]
            await send(token, chat_id, "\n".join(lines) + "\n\n" + HELP, markup=KEYBOARD)
        elif cmd == "/help":
            await send(token, chat_id, HELP, markup=KEYBOARD)
        elif cmd == "/apps":
            projects = await db.list_projects()
            act = s.get("active_project_id")
            if not projects:
                await send(token, chat_id, "No apps tracked yet. Ask me to create a repo.")
            else:
                body = "\n".join(f"{'>' if p['id'] == act else '-'} {p['name']}: {_score_line(p)}" for p in projects)
                await send(token, chat_id, body + "\n\nSwitch the active app with /repo <name>.")
        elif cmd == "/repo":
            p = await db.find_project(arg) if arg else None
            if not p:
                await send(token, chat_id, "Usage: /repo <name>. No tracked app matches.")
            else:
                await db.set_setting("active_project_id", p["id"])
                await send(token, chat_id, f"Active repo: {p['name']} ({p.get('github_repo')}). Synced to the web app.")
        elif cmd == "/audit":
            await typing(token, chat_id)
            p = await db.active_project(s)
            if not p:
                await send(token, chat_id, "No active app. Use /repo <name>.")
            else:
                res = await audit.run_audit(s.get("github_token"), p.get("github_repo"), p.get("live_url"))
                await db.update("projects", {"id": p["id"]}, {"last_score": res["score"], "last_status": res["status"], "last_audit": res})
                await send(token, chat_id, audit.format_audit(p["name"], res))
        elif cmd.startswith("/"):
            await send(token, chat_id, HELP, markup=KEYBOARD)
        else:
            await typing(token, chat_id)
            out = await agent.run_agent(text, "telegram")
            reply = out["reply"]
            for d in out["diffs"] + out["pending_diffs"]:
                reply += f"\n\n{d['path']}\n{d['diff'][:1200]}"
            markup = {"inline_keyboard": [[{"text": "Apply fix (commit)", "callback_data": "fix:apply"},
                                                  {"text": "Cancel", "callback_data": "fix:cancel"}]]} if out["pending_fix"] else None
            await send(token, chat_id, reply, markup)
    except Exception as e:
        await send(token, chat_id, f"Error: {str(e)[:500]}")
