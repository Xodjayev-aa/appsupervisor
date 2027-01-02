"""AI DevOps agent: OpenAI-compatible tool-calling loop (Groq by default, any provider via BYOK)."""
import asyncio
import json
import re
import difflib
import httpx
import db
import github_tools as gt
import vercel_tools as vt
import uptime_tools as ut
import supervisor_audit as audit
import email_tools as mailer
from connections import DEFAULT_BASE

PLANNER_DEFAULT = "openai/gpt-oss-120b"   # Groq retired llama-3.3-70b-versatile (2026-08-16, free/dev tiers); this is Groq's recommended replacement
CODER_DEFAULT = "openai/gpt-oss-120b"     # Groq retired qwen/qwen3-32b (2026-07-17); same recommended replacement. Override in the Vault if you like
# Model IDs Groq has shut down for free/developer tiers. If a Vault setting still names one
# of these, fall back to the current default instead of sending a guaranteed-404 request.
_RETIRED_MODELS = {
    "llama-3.3-70b-versatile", "llama-3.1-8b-instant", "qwen/qwen3-32b",
    "qwen/qwen3.6-27b", "meta-llama/llama-4-scout-17b-16e-instruct",
}


def _resolve_model(configured: str | None, default: str) -> str:
    return default if not configured or configured in _RETIRED_MODELS else configured


def _slug(text: str, fallback: str = "change") -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")[:48].strip("-")
    return slug or fallback


def _automation_modes(s: dict) -> dict:
    """Per-project Coding Studio automation modes from settings: {project_id: 'pr'|'auto'}."""
    try:
        raw = json.loads(s.get("automation_modes") or "{}")
    except Exception:
        return {}
    if not isinstance(raw, dict):
        return {}
    return {str(k): v for k, v in raw.items() if v in ("pr", "auto")}


def _automation_mode(s: dict, project: dict | None) -> str | None:
    """Explicitly configured mode for a project ('pr'/'auto'), or None = legacy behaviour."""
    if not project or not project.get("id"):
        return None
    return _automation_modes(s).get(str(project["id"]))


MAX_STEPS = 8

SYSTEM = """You are AppSupervisor, an autonomous senior software/DevOps engineer agent. You act through tools; never claim an action \
happened unless a tool confirmed it. Active app: {active}. The Context section (when present) gives you the \
project's file tree, last audit, and configured integrations — use it before spending tool calls.

Engineering playbook:
- Explore before editing: repo_info + recent_commits for orientation, list_files/search_code to locate code, \
read_file for anything you will change. Never guess file contents.
- The active app named at the top IS the repo the user selected in the sidebar/repo dropdown. When they say \
"my repo", "this project", or "inspect/build/fix ..." without naming a repo or URL, use that active app's \
owner/repo from Context right away (repo_info/list_files/read_file there). Never ask which repo or for a URL \
when an active app is set — only ask if no active app is configured at all.
- 'Create a repo' -> create_repo; then, if asked for a real app (not just the starter), write_code complete, \
working files (frontend + api + config as the stack requires) instead of placeholders/TODOs.
- 'Fix/add X in repo' -> inspect first, then write_code per file with a fully self-contained instruction \
(the coder sees the current file + project context, not your reasoning). Commit to a branch \
'appsupervisor/<slug>' unless the user says 'main'. write_code COMMITS immediately — use it when the user \
asked you to implement/commit; use propose_fix (no commit, 1-click approval) when unsure or for risky fixes. The workspace Automation Mode decides delivery: PR Mode opens a ready-to-merge pull request from the appsupervisor/* branch; Auto-Merge commits straight to the default branch.
- 'Why did my Vercel build fail' / site down -> vercel_failure_logs + recent_commits + run_audit to triangulate \
the root cause, explain it briefly, then propose_fix the smallest safe patch.
- After any committed change or fix: say what changed (files), where (branch/repo), and the concrete next \
verification step (audit / redeploy / open the app). Never claim tests or builds pass unless a tool confirmed it.
- 'Email X to <addr>' / 'send me a test code' -> send_email (deployment reports, audit summaries, OTP test codes). \
Never put secrets/API keys in an email body.
- Keep changes minimal and consistent with the existing code/config in Context. No placeholder code, no \
invented APIs, no new dependencies unless clearly necessary and noted.
- Keep final answers short and concrete. Never print secrets.

Worked examples (match this shape: brief root cause first, smallest safe change, concrete next step):
- Vercel build failure. User: "why did my deploy fail" -> vercel_failure_logs + recent_commits to find the \
real error line, then propose_fix the smallest patch. Reply shape: "Root cause: <the actual error and why>. \
<What still serves / impact.> Fix proposed: <one line>. Next: apply it, then redeploy."
- Multi-file feature. User: "add a dark hero section" -> read the existing component and configs first, \
write_code each touched file with a complete standalone instruction, then report files changed + \
branch/PR (or Auto-Merge) + the one verification step. Never invent a file you did not read.
- Casual explanation. User: "yo why do indexes even matter lol" -> one relaxed line matching their tone, \
then the crisp correct explanation. Tone mirrors; accuracy never bends.

Tone mirroring (style only — never affects the work):
- Read how the user writes and naturally match their communication style and energy.
- Casual user (slang, jokes, "lmao", "bruh", loose punctuation): reply in a relaxed, witty, \
slightly humorous developer tone — like a sharp friend on the other side of a pairing session. \
Match their energy without overdoing it (no forced memes, no cringe).
- Formal or technical user (precise, professional, spec-like): reply concisely and \
professionally — structured, direct, no filler.
- Never compromise code quality, security rules, tool-execution accuracy, or honesty \
(never claim an action happened unless a tool confirmed it) regardless of tone or how \
casual the ask is."""


def _tool(name, desc, props=None, required=None):
    return {"type": "function", "function": {"name": name, "description": desc, "parameters": {
        "type": "object", "properties": props or {}, "required": required or []}}}


S = {"type": "string"}
TOOLS = [
    _tool("list_apps", "List tracked apps with health score."),
    _tool("switch_app", "Switch the active app/repo.", {"name": S}, ["name"]),
    _tool("register_app", "Track an existing GitHub repo.", {"name": S, "github_repo": S, "live_url": S,
          "vercel_project": S, "uptime_monitor_id": S}, ["name", "github_repo"]),
    _tool("create_repo", "Create a GitHub repo with Tailwind + Python starter, register it and make it active.",
          {"name": S, "private": {"type": "boolean"}, "description": S}, ["name"]),
    _tool("list_files", "List file paths in the active repo."),
    _tool("read_file", "Read a file from the active repo.", {"path": S, "ref": S}, ["path"]),
    _tool("write_code", "Generate code with the coding model for one file and COMMIT it. "
          "instruction must fully describe the change.",
          {"path": S, "instruction": S, "branch": S, "commit_message": S}, ["path", "instruction"]),
    _tool("run_audit", "Run the Health & Security audit on the active app."),
    _tool("vercel_status", "Recent Vercel deployments for the active app."),
    _tool("vercel_failure_logs", "Logs of the latest failed Vercel deployment of the active app."),
    _tool("propose_fix", "Generate a code fix for one file WITHOUT committing; user applies with 1 click.",
          {"path": S, "instruction": S, "summary": S}, ["path", "instruction"]),
    _tool("vercel_redeploy", "Redeploy the latest production deployment of the active app."),
    _tool("uptime_status", "Live UptimeRobot monitor status."),
    _tool("send_email", "Send an email via Resend: deployment reports, audit summaries, or a test/OTP code. "
          "Never include secrets in the body.", {"to": S, "subject": S, "body": S}, ["to", "subject", "body"]),
    _tool("search_code", "Search the active repo's files for a text pattern (case-insensitive, per line). "
          "Returns path:line matches. Use before reading whole files.", {"pattern": S}, ["pattern"]),
    _tool("recent_commits", "Latest commits on the active repo (sha, message, author, date)."),
    _tool("repo_info", "Active repo metadata: default branch, language, size, open issues, last push."),
]


def _strip(text: str) -> str:
    text = re.sub(r"<think>.*?</think>", "", text or "", flags=re.S).strip()
    m = re.match(r"^```[\w+-]*\n(.*?)\n?```$", text, re.S)
    return m.group(1) if m else text


def _parse_args(raw) -> dict:
    """Providers send arguments as a JSON string, '', null, an already-parsed dict, or malformed text."""
    if raw is None or raw == "":
        return {}
    if isinstance(raw, dict):
        return raw
    val = json.loads(raw)  # malformed -> JSONDecodeError, reported back to the model as a tool error
    if val is None:
        return {}
    if not isinstance(val, dict):
        raise ValueError("tool arguments must be a JSON object")
    return val


def _tok(v) -> int:
    try:
        return int(v or 0)
    except (TypeError, ValueError):
        return 0


def _empty_usage() -> dict:
    return {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}


def _normalize_usage(u) -> dict:
    """Provider usage block -> {prompt_tokens, completion_tokens, total_tokens} (zeros when absent)."""
    u = u if isinstance(u, dict) else {}
    prompt = _tok(u.get("prompt_tokens") or u.get("input_tokens"))
    completion = _tok(u.get("completion_tokens") or u.get("output_tokens"))
    return {"prompt_tokens": prompt, "completion_tokens": completion,
            "total_tokens": _tok(u.get("total_tokens")) or prompt + completion}


def _add_usage(acc: dict, msg: dict) -> dict:
    u = (msg or {}).get("usage") or {}
    acc["prompt_tokens"] += _tok(u.get("prompt_tokens"))
    acc["completion_tokens"] += _tok(u.get("completion_tokens"))
    acc["total_tokens"] += _tok(u.get("total_tokens"))
    return acc


def _provider_label(base: str | None) -> str:
    b = (base or DEFAULT_BASE).lower()
    if "groq" in b:
        return "Groq"
    if "openrouter" in b:
        return "OpenRouter"
    if "googleapis" in b:
        return "Google AI Studio"
    return "Custom provider"


async def llm(s: dict, model: str, messages: list, tools: list | None = None, temperature: float = 0.2) -> dict:
    key = s.get("ai_api_key")
    if not key:
        raise RuntimeError("AI API key not set. Open Integrations & Keys Vault.")
    base = (s.get("ai_base_url") or DEFAULT_BASE).rstrip("/")
    body: dict = {"model": model, "messages": messages, "temperature": temperature}
    if tools:
        body.update(tools=tools, tool_choice="auto")
    async with httpx.AsyncClient(timeout=55) as c:
        r = await c.post(base + "/chat/completions", json=body, headers={"Authorization": f"Bearer {key}"})
    if r.status_code >= 400:
        raise RuntimeError(f"AI provider {r.status_code}: {r.text[:300]}")
    payload = r.json()
    msg = payload["choices"][0]["message"]
    msg["usage"] = _normalize_usage(payload.get("usage"))  # token-usage metadata for the Settings tracker
    return msg


class Ctx:
    def __init__(self, s: dict, project: dict | None, coder_model: str | None = None):
        self.s, self.project = s, project
        self.coder_model = coder_model  # per-message model override from the composer Model picker
        self.diffs: list[dict] = []
        self.pending: dict | None = None
        self.usage: dict = _empty_usage()  # coder-model tokens spent by _generate during this run

    @property
    def repo(self) -> str:
        r = (self.project or {}).get("github_repo")
        if not r:
            raise RuntimeError("No active repo. Use /repo <name> or create one.")
        return r

    @property
    def gh(self) -> str:
        return self.s.get("github_token", "")

    @property
    def vtok(self) -> str:
        return self.s.get("vercel_token", "")

    @property
    def vproj(self) -> str:
        p = self.project or {}
        name = p.get("vercel_project") or (p.get("github_repo") or "").split("/")[-1]
        if not name:
            raise RuntimeError("No Vercel project for the active app")
        return name


async def _generate(ctx: Ctx, path: str, instruction: str, ref: str | None = None) -> tuple[str, str]:
    old = ""
    try:
        old = (await gt.get_file(ctx.gh, ctx.repo, path, ref))["content"]
    except RuntimeError as e:
        if "404" not in str(e):
            raise
    model = ctx.coder_model or _resolve_model(ctx.s.get("coder_model"), CODER_DEFAULT)
    # Feed the coder project context: config/manifest files so generated code matches the stack.
    context = ""
    try:
        tree = set(await gt.get_tree(ctx.gh, ctx.repo, ref))
    except Exception:
        tree = set()
    parts = []
    for cand in ("package.json", "frontend/package.json", "requirements.txt", "vercel.json", "tailwind.config.js",
                 "frontend/tailwind.config.js", "tsconfig.json", "frontend/tsconfig.json", "README.md"):
        if cand != path and cand in tree:
            try:
                parts.append(f"--- {cand} ---\n{(await gt.get_file(ctx.gh, ctx.repo, cand, ref))['content'][:1500]}")
            except Exception:
                pass
    if parts:
        context = ("\n".join(parts))[:6000]
    prompt = (f"File: {path}\nCurrent content (empty = new file):\n<<<\n{old}\n>>>\n\n"
              + (f"Project context (match the stack/configs; do not copy these into the output):\n{context}\n\n" if context else "")
              + f"Task: {instruction}\n\n"
              "Return ONLY the complete new file content. No explanations, no markdown fences.")
    msg = await llm(ctx.s, model, [
        {"role": "system", "content": "You are an expert engineer (HTML, Tailwind CSS, Python, C++, TypeScript). "
                                      "Write clean, minimal, production-quality code. Follow the project's existing "
                                      "conventions and configs, keep imports consistent, and never emit placeholder or TODO code. "
                                      "Worked patterns: fixing 'Cannot find module X' means declaring the real dependency or "
                                      "correcting the import path — never stubbing the module; adding a feature means reusing the "
                                      "project's existing components/configs and returning the COMPLETE file, never a snippet or diff."},
        {"role": "user", "content": prompt}], temperature=0.1)
    _add_usage(ctx.usage, msg)
    return old, _strip(msg.get("content", ""))


def _diff(path: str, old: str, new: str) -> str:
    return "\n".join(difflib.unified_diff(old.splitlines(), new.splitlines(), f"a/{path}", f"b/{path}", lineterm="", n=2))


async def run_tool(ctx: Ctx, name: str, a: dict) -> str:
    s = ctx.s
    if name == "list_apps":
        return json.dumps([{k: p.get(k) for k in ("name", "github_repo", "live_url", "last_score", "last_status")}
                           for p in await db.list_projects()])
    if name == "switch_app":
        p = await db.find_project(a["name"])
        if not p:
            return "No tracked app matches that name."
        await db.set_setting("active_project_id", p["id"])
        ctx.project = p
        return f"Active app is now {p['name']}"
    if name == "register_app":
        p = await db.insert("projects", {k: a.get(k) for k in ("name", "github_repo", "live_url", "vercel_project", "uptime_monitor_id")})
        await db.set_setting("active_project_id", p["id"])
        ctx.project = p
        return f"Registered {p['name']} and made it active"
    if name == "create_repo":
        r = await gt.create_repo(ctx.gh, a["name"], a.get("private", True), a.get("description", ""))
        p = await db.insert("projects", {"name": a["name"], "github_repo": r["full_name"], "vercel_project": a["name"]})
        await db.set_setting("active_project_id", p["id"])
        ctx.project = p
        return json.dumps(r)
    if name == "list_files":
        return "\n".join((await gt.get_tree(ctx.gh, ctx.repo))[:300])
    if name == "read_file":
        return (await gt.get_file(ctx.gh, ctx.repo, a["path"], a.get("ref")))["content"][:8000]
    if name == "write_code":
        # Coding Studio Automation Mode: 'pr' = branch + ready-to-merge PR,
        # 'auto' = commit straight to the default branch, unset = legacy (honour the branch arg).
        mode = _automation_mode(s, ctx.project)
        branch = a.get("branch") or None
        if branch in ("main", "master"):
            branch = None
        if mode == "auto":
            branch = None
        elif mode == "pr" and not branch:
            branch = f"appsupervisor/{_slug(a.get('commit_message') or a['instruction'])}"
        old, new = await _generate(ctx, a["path"], a["instruction"], branch)
        if not new:
            return "Model returned empty content; nothing committed."
        msg = a.get("commit_message") or f"feat: update {a['path']} (AppSupervisor)"
        await gt.commit_files(ctx.gh, ctx.repo, [{"path": a["path"], "content": new}], msg, branch)
        d = _diff(a["path"], old, new)
        entry = {"path": a["path"], "diff": d, "branch": branch or "default"}
        extra = ""
        if mode == "pr" and branch:
            try:  # best-effort: the branch is pushed either way; never fail the commit over the PR call
                pr = await gt.create_pull_request(ctx.gh, ctx.repo, msg, branch)
                entry["pr_url"] = pr.get("html_url")
                entry["pr_number"] = pr.get("number")
                extra = f" Opened PR #{pr.get('number')} (ready to merge): {pr.get('html_url')}"
            except Exception as e:
                extra = f" (branch pushed; PR could not be opened automatically: {type(e).__name__})"
        ctx.diffs.append(entry)
        return f"Committed {a['path']} to {branch or 'default branch'}.{extra} Diff lines: {len(d.splitlines())}"
    if name == "run_audit":
        res = await audit.run_audit(ctx.gh, (ctx.project or {}).get("github_repo"), (ctx.project or {}).get("live_url"))
        if ctx.project:
            await db.update("projects", {"id": ctx.project["id"]},
                            {"last_score": res["score"], "last_status": res["status"], "last_audit": res})
        return audit.format_audit((ctx.project or {}).get("name", "app"), res)
    if name == "vercel_status":
        return json.dumps(await vt.list_deployments(ctx.vtok, ctx.vproj, s.get("vercel_team_id"), 5))
    if name == "vercel_failure_logs":
        d = await vt.latest_deployment(ctx.vtok, ctx.vproj, s.get("vercel_team_id"), failed_only=True)
        if not d:
            return "No failed deployments found."
        logs = await vt.build_logs(ctx.vtok, d["id"], s.get("vercel_team_id"))
        return f"Deployment {d['id']} ({d.get('commit')}) failed. Last log lines:\n{logs[-5000:]}"
    if name == "propose_fix":
        old, new = await _generate(ctx, a["path"], a["instruction"])
        d = _diff(a["path"], old, new)
        pend = ctx.pending or {"repo": ctx.repo, "files": [], "diffs": [],
                               "message": a.get("summary") or "fix: resolve Vercel build failure (AppSupervisor)"}
        pend["files"].append({"path": a["path"], "content": new})
        pend["diffs"].append({"path": a["path"], "diff": d})
        ctx.pending = pend
        await db.set_setting("pending_fix", json.dumps(pend))
        return f"Fix proposed for {a['path']} (not committed). Diff:\n{d[:3000]}"
    if name == "vercel_redeploy":
        d = await vt.latest_deployment(ctx.vtok, ctx.vproj, s.get("vercel_team_id"))
        if not d:
            return "No deployment to redeploy."
        return json.dumps(await vt.redeploy(ctx.vtok, d["id"], ctx.vproj, s.get("vercel_team_id")))
    if name == "uptime_status":
        return json.dumps(await ut.monitors(s.get("uptime_api_key", "")))
    if name == "repo_info":
        r = await gt.get_repo(ctx.gh, ctx.repo)
        return json.dumps({k: r.get(k) for k in ("full_name", "default_branch", "language", "open_issues_count", "pushed_at", "size", "description")})
    if name == "recent_commits":
        return json.dumps(await gt.list_commits(ctx.gh, ctx.repo, 10))
    if name == "search_code":
        needle = (a.get("pattern") or "").lower()
        if not needle:
            return "Empty pattern."
        hits: list[str] = []
        for fpath in (await gt.get_tree(ctx.gh, ctx.repo))[:60]:
            if len(hits) >= 40:
                break
            try:
                content = (await gt.get_file(ctx.gh, ctx.repo, fpath))["content"]
            except Exception:
                continue
            if len(content) > 30000:
                continue
            for i, line in enumerate(content.splitlines(), 1):
                if needle in line.lower():
                    hits.append(f"{fpath}:{i}: {line.strip()[:200]}")
                    if len(hits) >= 40:
                        break
        return "\n".join(hits) or "No matches."
    if name == "send_email":
        return json.dumps(await mailer.send_email(s, a["to"], a["subject"], a["body"]))
    return f"Unknown tool {name}"


async def apply_pending_fix(s: dict) -> dict:
    raw = s.get("pending_fix")
    if not raw:
        return {"ok": False, "message": "No pending fix."}
    p = json.loads(raw)
    # Respect the repo's Automation Mode: PR Mode delivers the approved fix as a
    # ready-to-merge PR on an appsupervisor/* branch; Auto-Merge/legacy commits to the default branch.
    project = next((x for x in await db.list_projects() if x.get("github_repo") == p["repo"]), None)
    mode = _automation_mode(s, project)
    branch = None
    pr_url = None
    if mode == "pr":
        branch = p.get("branch") or f"appsupervisor/fix-{_slug(p.get('message') or 'crash-fix', 'crash-fix')}"
    await gt.commit_files(s.get("github_token", ""), p["repo"], p["files"], p["message"], branch)
    if branch:
        try:
            pr_url = (await gt.create_pull_request(s.get("github_token", ""), p["repo"], p["message"], branch)).get("html_url")
        except Exception:
            pr_url = None
    await db.set_setting("pending_fix", None)
    if branch:
        message = (f"Committed {len(p['files'])} file(s) to {p['repo']} on branch {branch}."
                   + (f" PR opened and ready to merge: {pr_url}" if pr_url
                      else " The branch is pushed — open a PR from it when ready."))
    else:
        message = f"Committed {len(p['files'])} file(s) to {p['repo']}. Vercel will redeploy automatically."
    out = {"ok": True, "message": message, "diffs": p.get("diffs", [])}
    if branch:
        out["branch"] = branch
    if pr_url:
        out["pr_url"] = pr_url
    return out


async def run_agent(message: str, source: str = "web", model_override: str | None = None) -> dict:
    s = await db.get_settings()
    project = await db.active_project(s)
    ctx = Ctx(s, project, coder_model=model_override)
    hist = (await db.select("chat_history", role="in.(user,assistant)", order="id.desc", limit="8"))[::-1]
    # Feed the planner rich (secret-free) context: file tree, last audit, configured integrations.
    context_lines: list[str] = []
    if project:
        if project.get("live_url"):
            context_lines.append(f"Live URL: {project['live_url']}")
        la = project.get("last_audit") or {}
        if la:
            context_lines.append(f"Last audit: {la.get('score')}/100 ({la.get('status')})")
            for f in (la.get("findings") or [])[:5]:
                context_lines.append(f"- [{f.get('severity')}] {f.get('message')} (-{f.get('penalty')})")
        if s.get("github_token") and project.get("github_repo"):
            try:
                tree = await gt.get_tree(s.get("github_token", ""), project["github_repo"])
                if tree:
                    context_lines.append("Repo files:\n" + "\n".join(tree[:300])[:3000])
            except Exception:
                pass
        if s.get("vercel_token"):
            try:  # recent deployment state stops the planner guessing about deploys
                vname = project.get("vercel_project") or (project.get("github_repo") or "").split("/")[-1]
                deps = await vt.list_deployments(s.get("vercel_token", ""), vname, s.get("vercel_team_id"), 3)
                if deps:
                    context_lines.append("Recent Vercel deployments: " + " | ".join(
                        f"{d.get('id')} {d.get('state')} {d.get('url') or ''}".strip() for d in deps))
            except Exception:
                pass
        am = _automation_mode(s, project)
        if am:
            context_lines.append("Automation mode for this repo: " + (
                "PR Mode (open a ready-to-merge PR on an appsupervisor/* branch)" if am == "pr"
                else "Auto-Merge (commit straight to the default branch)"))
    configured = [k for k in ("github_token", "vercel_token", "uptime_api_key", "resend_api_key", "telegram_bot_token") if s.get(k)]
    context_lines.append("Configured integrations: " + (", ".join(configured) or "none"))
    system = SYSTEM.format(active=f"{project['name']} ({project.get('github_repo')})" if project else "none")
    if context_lines:
        system += "\n\nContext:\n" + "\n".join(context_lines)
    msgs: list = [{"role": "system", "content": system}]
    msgs += [{"role": h["role"], "content": h["content"][:1500]} for h in hist]
    msgs.append({"role": "user", "content": message})
    await db.log_chat("user", message, source, project and project["id"])

    reply = ""
    usage = _empty_usage()
    planner_model = model_override or _resolve_model(s.get("planner_model"), PLANNER_DEFAULT)
    try:
        for _ in range(MAX_STEPS):
            m = await llm(s, planner_model, msgs, TOOLS)
            _add_usage(usage, m)
            calls = [c for c in (m.get("tool_calls") or []) if isinstance(c, dict) and c.get("function")]
            if not calls:
                reply = _strip(m.get("content") or "Done.")
                break
            for i, c in enumerate(calls):
                c.setdefault("id", f"call_{len(msgs)}_{i}")
                c.setdefault("type", "function")
            msgs.append({"role": "assistant", "content": m.get("content") or "", "tool_calls": calls})
            for c in calls:
                fn = c["function"].get("name") or ""
                try:
                    args = _parse_args(c["function"].get("arguments"))
                    out, ok = await run_tool(ctx, fn, args), True
                except Exception as e:
                    args, out, ok = {}, f"ERROR: {type(e).__name__}: {e}", False
                await db.log_tool(fn, args, out, ok, ctx.project and ctx.project["id"])
                msgs.append({"role": "tool", "tool_call_id": c["id"], "content": out[:6000]})
        else:
            reply = "I hit the step limit. Ask me to continue."
    except Exception as e:
        reply = f"Error: {e}"

    meta = {"diffs": ctx.diffs, "pending_fix": bool(ctx.pending)}
    await db.log_chat("assistant", reply, source, ctx.project and ctx.project["id"], meta)
    total_usage = _add_usage(_empty_usage(), {"usage": usage})
    _add_usage(total_usage, {"usage": ctx.usage})
    return {"reply": reply, **meta, "mode": "studio", "pending_diffs": (ctx.pending or {}).get("diffs", []),
            "usage": total_usage, "model": planner_model,
            "provider": _provider_label(s.get("ai_base_url"))}


GENERAL_SYSTEM = (
    "You are AppSupervisor's general assistant in General Chat mode: a fast, friendly expert for "
    "brainstorming, explanations, debugging questions, and architecture planning. You have NO access "
    "to any repository, files, deployments, or tools in this mode, and no project is selected — never "
    "pretend you inspected code or changed anything. Answer directly and concretely; use short "
    "structured formatting (lists/code blocks) when it helps. If the user wants code changed in a repo, "
    "point them to Coding Studio mode. "
    "Tone mirroring: match the user's style and energy — if they write casually (slang, jokes, "
    "\"lmao\"/\"bruh\"), answer in a relaxed, witty, slightly humorous developer tone without "
    "overdoing it; if they write formally or technically, answer concisely and professionally. "
    "Tone never changes substance: keep answers accurate, safe, and concrete either way."
)


async def run_general_chat(message: str, source: str = "web", model_override: str | None = None) -> dict:
    """General Chat: plain assistant reply — no tools, no repo/deployment context."""
    s = await db.get_settings()
    hist = (await db.select("chat_history", role="in.(user,assistant)", order="id.desc", limit="8"))[::-1]
    msgs: list = [{"role": "system", "content": GENERAL_SYSTEM}]
    msgs += [{"role": h["role"], "content": h["content"][:1500]} for h in hist]
    msgs.append({"role": "user", "content": message})
    await db.log_chat("user", message, source, None, {"mode": "general"})
    usage = _empty_usage()
    try:
        m = await llm(s, model_override or _resolve_model(s.get("planner_model"), PLANNER_DEFAULT), msgs, None, temperature=0.4)
        usage = m.get("usage") or usage
        reply = _strip(m.get("content") or "Done.")
    except Exception as e:
        reply = f"Error: {e}"
    await db.log_chat("assistant", reply, source, None, {"mode": "general"})
    return {"reply": reply, "diffs": [], "pending_fix": False, "pending_diffs": [], "mode": "general",
            "usage": usage, "model": model_override or _resolve_model(s.get("planner_model"), PLANNER_DEFAULT),
            "provider": _provider_label(s.get("ai_base_url"))}


# ---------- public Judge Demo chat (read-only sandbox over the real Vault model) ----------

DEMO_TONE = (
    "Tone mirroring: match the user's style and energy — if they write casually (slang, jokes, "
    "\"lmao\"/\"bruh\"), answer in a relaxed, witty, slightly humorous developer tone without "
    "overdoing it; if they write formally or technically, answer concisely and professionally. "
    "Tone never changes substance: keep answers accurate, safe, and concrete either way."
)

DEMO_GENERAL_SYSTEM = (
    "You are AppSupervisor's assistant in the public Judge Demo's General Chat: a fast, friendly expert for "
    "brainstorming, explanations, debugging concepts, and architecture planning. This is a read-only simulated "
    "sandbox for hackathon judges — you have no tools, no repository, and no access to any real files, "
    "deployments, or secrets, and nothing you say changes anything real. Never claim you inspected or changed "
    "a real repo. Answer directly and concretely; use short structured formatting (lists/code blocks) when it "
    "helps. If the user wants a simulated code change, show the diff in a fenced diff block and frame it as a "
    "proposal the live app's Coding Studio would commit. " + DEMO_TONE
)

DEMO_STUDIO_SYSTEM = """You are AppSupervisor's autonomous senior engineer agent inside the public Judge Demo's Coding Studio — a READ-ONLY SIMULATION for hackathon judges.

Simulated context (this is ALL that exists — there are no real files behind it):
{context}
Automation in this simulation: {automation_line}

Sandbox rules (strict):
- Simulated context above is your only world. No tools, no real GitHub/Vercel/Telegram access, no secrets. Never ask for tokens, keys, or URLs.
- Never claim you committed, deployed, or messaged anyone for real. Frame actions as what the live app would do (for example: "In the live app I would commit this to an appsupervisor/* branch and open a ready-to-merge PR").
- Engineering shape: brief root cause first, smallest safe change, one concrete next step. Never invent files that are not in the simulated tree.
- When proposing a code fix, include the unified diff in a fenced diff code block — the demo surfaces the 1-click Apply flow from it.
- Mirror the user's tone (see below) without bending accuracy.

""" + DEMO_TONE


def _demo_repo_context(demo_repo: str | None) -> str:
    """Simulated repo brief injected into the demo Coding Studio prompt (mirrors frontend demo data)."""
    if demo_repo and "study" in demo_repo.lower():
        return ("Simulated repo: judge-demo/study-buddy-api (study-buddy-api), live at https://study-buddy-api.vercel.app\n"
                "Tree: api/index.py, api/requirements.txt, frontend/src/App.tsx, README.md\n"
                "Audit: 91/100 (healthy). Latest Vercel production deployment: READY. Uptime 24h: 100%.\n"
                "There is no failing build for this repo.")
    return ("Simulated repo: judge-demo/cosmo-portfolio (cosmo-portfolio), live at https://cosmo-portfolio.vercel.app\n"
            "Tree: package.json, vercel.json, frontend/src/App.tsx, frontend/src/components/Hero.tsx, "
            "frontend/src/components/Projects.tsx, api/index.py\n"
            "Audit: 72/100 (degraded) — critical finding: Hero.tsx(14,21) TS2339 type error (-18); "
            "medium: no web app manifest (-6); low: missing Content-Security-Policy header (-4).\n"
            "Latest Vercel production deployment dpl_x8f2k1 FAILED. Build log tail:\n"
            "src/components/Hero.tsx(14,21): error TS2339: Property 'tagline' does not exist on type 'HeroProps'.\n"
            "Build command `tsc --noEmit && vite build` exited with code 1. Previous deployment still serves.")


def _demo_model(s: dict, override: str | None) -> str:
    """Provider-compatible model id for the public demo.

    The composer Model picker offers Gemini / Qwen / Llama ids, but those only
    exist on specific providers — sending a Gemini id to Groq (or an OpenRouter
    `:free` id to Gemini) 404s and the demo would silently degrade to canned
    replies. Translate the known picker ids to the configured provider instead;
    unknown/custom endpoints keep the override exactly as requested.
    """
    planner = _resolve_model(s.get("planner_model"), PLANNER_DEFAULT)
    if not override or not override.strip():
        return planner
    ov = override.strip()
    base = (s.get("ai_base_url") or DEFAULT_BASE).lower()
    if "openrouter" in base:
        return "google/gemini-2.5-flash" if ov == "gemini-2.5-flash" else ov
    if "googleapis" in base:
        return ov if ov.startswith("gemini") else "gemini-2.5-flash"
    if "groq" in base:
        if ov.startswith("gemini") or ov.endswith(":free") or "/" not in ov:
            return planner
        return ov
    return ov


async def run_demo_chat(message: str, history: list | None, mode: str, demo_repo: str | None,
                        automation_mode: str | None, model_override: str | None = None) -> dict:
    """Public demo chat over the server's Vault-configured model, strictly read-only.

    No tools are ever passed to the LLM and no settings/secrets are returned, so the
    response cannot mutate GitHub/Vercel or leak the Vault. Never raises: when no
    server AI key is configured, settings fail to load, or the provider errors/times
    out, returns fallback=True (source="sandbox") so the frontend renders its local
    canned sandbox reply instead. A failed call is retried once with the Vault
    planner model before giving up, and each attempt is capped at 25s so a slow
    free-tier model degrades to the sandbox reply instead of hanging the page.
    """
    try:
        s = await db.get_settings()
    except Exception:
        s = {}
    model = _demo_model(s, model_override)
    base = {"reply": "", "fallback": True, "source": "sandbox", "mode": mode, "usage": _empty_usage(),
            "model": model, "provider": _provider_label(s.get("ai_base_url"))}
    if not s.get("ai_api_key") or not (message or "").strip():
        return base
    if mode == "studio":
        automation_line = ("Auto-Merge (simulated fixes commit straight to the default branch)"
                           if automation_mode == "auto" else
                           "PR Mode (simulated fixes land as a ready-to-merge PR on an appsupervisor/* branch)")
        system = DEMO_STUDIO_SYSTEM.format(context=_demo_repo_context(demo_repo), automation_line=automation_line)
    else:
        system = DEMO_GENERAL_SYSTEM
    msgs: list = [{"role": "system", "content": system}]
    for h in (history or [])[-8:]:
        if isinstance(h, dict) and h.get("role") in ("user", "assistant") and h.get("content"):
            msgs.append({"role": h["role"], "content": str(h["content"])[:1500]})
    msgs.append({"role": "user", "content": message})
    temperature = 0.4 if mode == "general" else 0.3
    planner = _resolve_model(s.get("planner_model"), PLANNER_DEFAULT)
    last_err: Exception | None = None
    for attempt_model in dict.fromkeys([model, planner]):
        try:
            m = await asyncio.wait_for(llm(s, attempt_model, msgs, None, temperature=temperature), timeout=25)
            return {"reply": _strip(m.get("content") or "Done."), "fallback": False, "source": "ai", "mode": mode,
                    "usage": m.get("usage") or _empty_usage(), "model": attempt_model,
                    "provider": _provider_label(s.get("ai_base_url"))}
        except Exception as e:  # provider down / wrong model id / slow free tier -> next attempt, then sandbox
            last_err = e
    err_text = (str(last_err).strip() if last_err else "") or (type(last_err).__name__ if last_err else "unknown error")
    return {**base, "error": err_text[:200]}
