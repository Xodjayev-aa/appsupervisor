# AppSupervisor

A personal AI DevOps supervisor: a web chat + Telegram bot backed by Supabase, deployed on Vercel.
It can create GitHub repos, edit/commit code through tools, explain failed Vercel builds and propose
1-click fixes, run a Health & Security audit (0–100), and forward UptimeRobot alerts. Web and
Telegram share the same state in Supabase.

Stack: React + Vite + Tailwind (PWA) in `frontend/`, FastAPI in `api/index.py` with helpers in
`api/_lib/`, Supabase (Postgres via PostgREST) for all state, Vercel for hosting.

> Note on this checkout: the original `appsupervisor.zip` contained more files than were uploaded
> (`supabase/schema.sql`, `README.md`, several frontend components, Vite/Tailwind/TS configs…).
> Those missing files were reconstructed from the uploaded backend + tests so the app builds and
> the test suite passes. See “Reconstructed files” at the bottom.

## 1. Create Supabase (the database)

The app talks to Supabase server-side only, using the `service_role` key. Nothing browser-side
uses Supabase keys, so no anon key is needed.

1. Go to <https://supabase.com/dashboard> → **New project** (name it e.g. `appsupervisor`, pick a
   region + strong DB password, wait for it to finish provisioning).
2. Left sidebar → **SQL Editor** → **New query**. Paste the whole of
   [`supabase/schema.sql`](supabase/schema.sql) and click **Run**.
   (Creates `settings`, `projects`, `chat_history`, `tool_logs`; RLS is on with no public
   policies — only the `service_role` key bypasses it.)
3. Copy your two values — left sidebar **Settings (gear) → API**:
   - **Project URL** → this is `SUPABASE_URL`, e.g. `https://abcdefghijklmnopqrst.supabase.co`
     (just the URL — no trailing `/rest/v1`).
   - Under **Project API keys**, copy the **`service_role`** key (labelled “secret” in newer
     dashboards) → this is `SUPABASE_SERVICE_KEY`. Do **not** use the `anon`/`publishable` key.

## 2. Deploy to Vercel

1. Vercel dashboard → **Add New → Project** → import this repo (`Xodjayev-aa/appsupervisor`).
   Framework preset: **Other**. Build settings come from [`vercel.json`](vercel.json)
   (`cd frontend && npm install && npm run build`, output `frontend/dist`,
   function `api/index.py`, max duration 60s) — leave the overrides alone.
2. Deploy once so Vercel creates the project/domain, then go to
   **Project → Settings → Environment Variables** and add exactly these 3 variables
   (Production — tick Preview too if you deploy previews):

   | Key | Value |
   |---|---|
   | `SUPABASE_URL` | Your Supabase **Project URL** from step 1.3, e.g. `https://abcdefghijklmnopqrst.supabase.co` |
   | `SUPABASE_SERVICE_KEY` | Your Supabase **`service_role`** key from step 1.3 (note: Supabase calls it `service_role`, this codebase calls the env var `SUPABASE_SERVICE_KEY`) |
   | `CRON_SECRET` *(optional)* | Random secret Vercel Cron sends as `Authorization: Bearer …` to `/api/cron/daily-report` (without it, the derived `?secret=` form works — see “Cosmo Hacks upgrades” below) |
   | `APP_ACCESS_TOKEN` | A long random password **you invent** — the **owner** login token (invited people use email codes instead, see §3). It also derives the Telegram/Uptime webhook secrets and signs user sessions, so make it strong and keep it secret, e.g. `openssl rand -hex 32` |

3. **Redeploy** after adding them (**Deployments → ⋯ → Redeploy**) — already-running functions
   don’t pick up new env vars. Check `https://<your-domain>/api/health` → `{"ok": true, "db": "up"}`.
4. Open `https://<your-domain>` and log in with your `APP_ACCESS_TOKEN`.

## 3. Add your other keys in the Vault (BYOK)

Everything else is entered at runtime in the web app’s **Vault** (never in Vercel env vars,
never in code): Groq/OpenAI-compatible AI key (+ optional base URL/models), GitHub PAT,
Vercel token (+ team ID), UptimeRobot API key, Telegram bot token + your Telegram user ID.
Use each field’s **Test** button to verify it. Secrets are write-only in the UI
(the server only ever returns “set” + last-4 hint) and are **encrypted at rest** in
Supabase (`enc$v1$…`, key derived from `APP_ACCESS_TOKEN` via `api/_lib/crypto.py`;
legacy plaintext values keep working and are re-encrypted lazily on next read).

### AI provider presets + Arena Compare

The Vault’s one-click presets fill the base URL + planner/coder models — then paste that
provider’s API key and Save all. Groq variants (all free, 131K context, tool-capable;
names show the real provider model ID — each model was trained by its creator lab, these
presets just select it): **Trained Dev · openai/gpt-oss-120b** (120B planner+coder, the
trained-for-dev all-rounder), **Trained Coder · qwen/qwen3.8-27b** (`gpt-oss-120b` planner
+ the code-trained Qwen coder; Qwen is preview), and **Trained Fast · openai/gpt-oss-20b**
(20B pair, ~1,000 tok/s for audits/quick fixes). Plus **Google AI Studio / Gemini (Free)**
and **OpenRouter (Free Coding Models)**.
(Older Groq IDs `llama-3.3-70b-versatile` / `qwen/qwen3-32b` were shut down in 2026; the
agent maps any Vault-saved retired IDs back to `gpt-oss-120b` automatically.)
In chat, the **Arena** toggle sends your prompt to two models at once
(`POST /api/arena`, planner vs coder by default) and renders both answers side by side —
**Pick winner** highlights it and saves it as your coder model.

The agent also has a `send_email` tool (Resend): ask it to email a deployment/audit
report or a test code, and it will. Set `resend_from_email` (professional sender, verified
domain) and `owner_email` in the Vault to also receive critical downtime alerts by email.

The agent is fed rich, secret-free context on every run — the active repo’s file tree,
its last audit findings, live URL, and which integrations are configured — and the coder
model additionally receives the project’s config/manifest files (`package.json`,
`requirements.txt`, `vercel.json`, Tailwind/TS configs, README) when generating code.
Its toolbelt: `list_files`, `read_file`, **`search_code`** (pattern search across the
repo), **`recent_commits`**, **`repo_info`**, `write_code`, `propose_fix`, `run_audit`,
`vercel_status`, `vercel_failure_logs`, `vercel_redeploy`, `uptime_status`, `send_email`,
`create_repo`, `register_app`, `switch_app`, `list_apps`.

### Email login codes (no invite list)

There is **no invite list**: anyone can sign in at **Email code** on the login screen with
any email address — they enter their email, get a 6-digit code (valid 15 minutes, 5 attempts,
single-use — only an HMAC hash is stored), and receive a 30-day user session. User sessions
can use the shared workspace/chat, but the Vault, all key/settings endpoints, invite
management, webhook setup and project deletion are **owner-only** (403). The Vault’s
**Email access** section lists emails that have requested codes; **Revoke** blocks an email
(a blocklist, not an allowlist). ⚠️ Because login is open to any emailed address, don’t share
the app URL publicly — email-code users can still drive the (Vault-less) agent chat.

Email delivery uses [Resend](https://resend.com) (BYOK): add a Resend API key in the Vault
(and optionally a verified “from” address in `resend_from_email`/`mail_from`; the default `onboarding@resend.dev`
sender only delivers to the Resend account owner’s email). **Without** a Resend key configured,
no email is sent and the Vault shows the code to the owner instead, so the owner can forward
it manually — codes still work end-to-end. (The owner-only `POST /api/access/invites`
endpoint also remains for creating a code on someone’s behalf.)

## 4. Telegram webhook

Easiest (recommended): in the web app open **Vault**, save the bot token + your user ID,
then in the **Health** panel click **“Set up Telegram webhook”**. That calls Telegram’s
`setWebhook` for you with the correct URL **and** the derived `secret_token`
(an HMAC of `APP_ACCESS_TOKEN` that the webhook checks on every update), plus
`allowed_updates=["message","callback_query"]` and `drop_pending_updates=true`.

Manual equivalent — once your Vercel domain is live, replace `<BOT_TOKEN>` in this
exact URL (filled in here for the deployed project, whose production domain is
`appsupervisor.vercel.app`):

```
https://api.telegram.org/bot<BOT_TOKEN>/setWebhook?url=https://appsupervisor.vercel.app/api/telegram
```

⚠️ If you call it manually like that (no `secret_token`), the app will reject updates with 401 —
the webhook requires the `X-Telegram-Bot-Api-Secret-Token` header to match the token derived
from `APP_ACCESS_TOKEN`. So either use the in-app button above, or add
`&secret_token=<derived-token>&allowed_updates=["message","callback_query"]&drop_pending_updates=true`
yourself. Then message your bot `/start` to verify all integrations show OK.
Only your Telegram user ID is honoured; everyone else is silently ignored
(a stranger pressing `/start` only gets their own Telegram ID back, handy for Vault setup).

Bot commands (also registered as Telegram's `/` menu, with quick-action buttons
shown after `/start`): `/start` `/status` (integration health), `/apps` (tracked apps +
scores), `/repo <name>` (switch active app), `/audit` (audit the active app), `/help`.
Anything else you type runs the agent on the active app, and proposed fixes get
Apply/Cancel buttons right in the chat.

UptimeRobot alerts work the same way: **Health → “Register Uptime webhook”** registers
`https://appsupervisor.vercel.app/api/uptime-alert?secret=<derived-token>` as an alert contact.

On a **down** alert for a tracked app the bot also self-heals: it emails the owner
(if `owner_email` is set), runs an audit + agent triage (checks failed Vercel
deployments, finds the likely root cause), and — if a fix looks safe — generates a
`propose_fix` patch **without committing**. You get the summary on Telegram with
Apply/Discard buttons (and a link to the web app) for 1-click approval.

## Cosmo Hacks upgrades (dual-mode workspace, crash alerts, demo)

### Two modes in the header — General Chat vs Coding Studio

- **General Chat** is a plain, fast assistant (no repo required, no tools): brainstorm,
  plan architecture, ask debugging questions. Its **Arena** toggle runs the same prompt on
  two configured models side-by-side; **Pick winner** saves it as your coder model.
  (`POST /api/chat` with `{"mode": "general"}` — no repo/tree/deployment context is injected.)
- **Coding Studio** loads your GitHub repositories **automatically** from the saved Vault
  token (`GET /api/github/repos`) — pick any repo from the studio-bar dropdown (untracked
  repos are registered as projects on selection; manual `owner/repo` entry still works in
  the sidebar). The planner is fed the repo tree + recent Vercel deployments up front, and
  the coder also sees the config/manifest files, so edits stop hallucinating.
- **Automation Mode per repo** (studio bar, persisted server-side per project):
  **PR Mode** commits to an `appsupervisor/<slug>` branch and opens a ready-to-merge PR
  (approved crash fixes too — “Propose Fix PR”); **Auto-Merge** commits straight to the
  default branch. The visual diff (and PR link) shows in chat.

### Vercel control panel (right panel, Coding Studio)

Live deployment status for the selected repo with 1-click **Redeploy**, **Promote**,
**Rollback** (redeploys the last READY deployment as Production), **Build/error logs**
per deployment, and a live-preview link — backed by `/api/vercel/logs`,
`/api/vercel/redeploy|promote|rollback`. Register crash alerts with the owner-only
**“Register Vercel crash webhook”** button in Health (creates a `deployment.error`
webhook on the active project).

### Instant crash alerts + 24-hour Telegram digest

- **Vercel crash webhook** (`POST /api/vercel-webhook`): on `deployment.error` the backend
  fetches the exact failed-build logs, runs the AI root-cause triage (which generates a
  `propose_fix` patch **without committing**), and immediately Telegrams the owner: which
  app crashed, the likely cause, the log tail, and **✅ Apply fix / Discard** buttons
  (plus an email to `owner_email` when set). UptimeRobot DOWN alerts run the same
  self-healing triage. Auth: the derived `?secret=` in the registered URL, a genuine
  `x-vercel-signature`, or `VERCEL_WEBHOOK_SECRET`.
- **Daily digest** (`GET|POST /api/cron/daily-report`, registered in `vercel.json` as
  `"0 9 * * *"`): checks every tracked app (UptimeRobot status + 24h uptime, last audit
  score, latest Vercel deployment) and sends one clean Telegram digest. Vercel Cron sends
  `Authorization: Bearer $CRON_SECRET` when the `CRON_SECRET` env var exists; manual runs
  can use the derived `?secret=` (or `x-cron-secret` header) instead. Set `CRON_SECRET`
  in Vercel Project → Settings → Environment Variables.

### Judge demo (no keys)

The login screen’s **“Launch Interactive Demo”** opens a fully client-side sandbox —
2 sample repos, a simulated failed Vercel build with logs, a 72/100 audit, General Chat
+ Arena, Coding Studio PR/Auto-Merge diffs, and a **Simulate Vercel crash** button that
fires the crash → Telegram-card → apply-fix flow. No Supabase/GitHub/Vercel/Telegram
calls are made; **Exit demo** returns to sign-in.

### Presets & brand

Vault one-click presets: Groq (120B/20B trained dev models), **Google AI Studio ·
gemini-2.5-flash**, and **OpenRouter Free Coder · qwen/qwen-2.5-coder-32b-instruct:free**
— pick one, paste that provider’s key, Save all. The shield + terminal-pulse logo
(`AppSupervisorLogo.tsx` / `frontend/public/favicon.svg`) appears in the header, sidebar,
and login screen. Vault secrets remain encrypted at rest (`enc$v1$…`, derived from
`APP_ACCESS_TOKEN`, legacy plaintext migrated lazily) and are never returned by the API.

## Local development / tests

```bash
# Backend tests (no live internet; all externals are mocked)
pip install fastapi httpx pytest respx
pytest api/tests -q

# Frontend
cd frontend && npm install && npm run build

# Backend locally (frontend/vite.config.ts proxies /api -> 127.0.0.1:8000)
# cwd = api/ (index.py puts _lib/ on sys.path, exactly like Vercel); set the 3 env vars first:
cd api && SUPABASE_URL=... SUPABASE_SERVICE_KEY=... APP_ACCESS_TOKEN=... python -m uvicorn index:app --port 8000
```

## Reconstructed files

Uploaded zip fragments that were missing and have been recreated to match the backend/tests:
`supabase/schema.sql` (columns inferred from `api/_lib/db.py`), `requirements.txt`
(`fastapi`, `httpx`), `frontend/src/lib/audit.ts` (WEIGHTS parity with
`api/_lib/supervisor_audit.py`), `frontend/src/types.ts`, components
`Login`/`Sidebar`/`Inspector`/`VaultModal`/`DiffViewer`, `main.tsx`, `index.css`
(`.btn-primary`/`.input`), `tailwind.config.js`, `vite.config.ts` (React + PWA),
`tsconfig.json`, `vite-env.d.ts`, `frontend/public/icons/icon.svg`, and this README.
Uploads were placed as: Python helpers → `api/_lib/`, `index.py` → `api/index.py`,
`test_all.py` → `api/tests/test_all.py`, `App.tsx`/`api.ts`/`Chat.tsx` → `frontend/src/…`,
`package.json`/`package-lock.json`/`postcss.config.js`/`index.html` → `frontend/`.
