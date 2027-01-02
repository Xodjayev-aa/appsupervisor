"""GitHub REST helpers (PAT, BYOK)."""
import base64
import difflib
import httpx

API = "https://api.github.com"


async def gh(token: str, method: str, path: str, **kw):
    if not token:
        raise RuntimeError("GitHub token not configured (add it in the Vault)")
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
               "X-GitHub-Api-Version": "2022-11-28"}
    async with httpx.AsyncClient(timeout=25) as c:
        r = await c.request(method, API + path, headers=headers, **kw)
    if r.status_code >= 400:
        raise RuntimeError(f"GitHub {r.status_code}: {r.text[:300]}")
    return r.json() if r.text else {}


async def whoami(token: str) -> dict:
    return await gh(token, "GET", "/user")


async def get_repo(token: str, repo: str) -> dict:
    return await gh(token, "GET", f"/repos/{repo}")


async def list_repos(token: str, limit: int = 100) -> list[dict]:
    """All repos visible to the saved token (for the Coding Studio repo picker)."""
    rows = await gh(token, "GET", "/user/repos",
                    params={"per_page": str(min(limit, 100)), "sort": "updated", "type": "owner"})
    out = []
    for r in rows or []:
        out.append({"full_name": r.get("full_name"), "name": r.get("name"),
                    "private": bool(r.get("private")), "default_branch": r.get("default_branch"),
                    "pushed_at": r.get("pushed_at"), "html_url": r.get("html_url"),
                    "language": r.get("language"), "description": r.get("description")})
    return out


async def create_pull_request(token: str, repo: str, title: str, head: str, base: str | None = None) -> dict:
    """Open a ready-to-merge PR from `head` into the default branch. Returns slim PR info."""
    base = base or await default_branch(token, repo)
    pr = await gh(token, "POST", f"/repos/{repo}/pulls",
                  json={"title": title, "head": head, "base": base,
                        "body": "Opened by AppSupervisor Coding Studio (PR Mode). Review the diff, then merge when ready."})
    return {"number": pr.get("number"), "html_url": pr.get("html_url"), "state": pr.get("state"),
            "title": pr.get("title"), "head": head, "base": base}


async def merge_pull_request(token: str, repo: str, number: int, method: str = "merge") -> dict:
    """Merge an open PR (used by Auto-Merge flows that go through a branch)."""
    return await gh(token, "PUT", f"/repos/{repo}/pulls/{number}/merge", json={"merge_method": method})


async def list_commits(token: str, repo: str, limit: int = 10) -> list[dict]:
    rows = await gh(token, "GET", f"/repos/{repo}/commits", params={"per_page": str(limit)})
    out = []
    for c in rows or []:
        commit = c.get("commit") or {}
        out.append({"sha": (c.get("sha") or "")[:7], "message": (commit.get("message") or "").splitlines()[0][:120] if commit.get("message") else "",
                    "author": (commit.get("author") or {}).get("name"), "date": (commit.get("author") or {}).get("date"),
                    "url": c.get("html_url")})
    return out


async def default_branch(token: str, repo: str) -> str:
    return (await gh(token, "GET", f"/repos/{repo}"))["default_branch"]


async def get_tree(token: str, repo: str, ref: str | None = None) -> list[str]:
    ref = ref or await default_branch(token, repo)
    data = await gh(token, "GET", f"/repos/{repo}/git/trees/{ref}", params={"recursive": "1"})
    return [t["path"] for t in data.get("tree", []) if t["type"] == "blob"]


async def get_file(token: str, repo: str, path: str, ref: str | None = None) -> dict:
    params = {"ref": ref} if ref else None
    d = await gh(token, "GET", f"/repos/{repo}/contents/{path}", params=params)
    raw = base64.b64decode(d.get("content", "")).decode("utf-8", errors="replace")
    return {"path": path, "content": raw, "sha": d.get("sha")}


async def create_branch(token: str, repo: str, branch: str, base: str | None = None):
    base = base or await default_branch(token, repo)
    ref = await gh(token, "GET", f"/repos/{repo}/git/ref/heads/{base}")
    await gh(token, "POST", f"/repos/{repo}/git/refs",
             json={"ref": f"refs/heads/{branch}", "sha": ref["object"]["sha"]})


async def put_file(token: str, repo: str, path: str, content: str, message: str, branch: str | None = None) -> str:
    """Create or update a file. Returns a unified diff against the previous version."""
    old, sha = "", None
    try:
        cur = await get_file(token, repo, path, branch)
        old, sha = cur["content"], cur["sha"]
    except RuntimeError as e:
        if "404" not in str(e):
            raise
    body = {"message": message, "content": base64.b64encode(content.encode()).decode()}
    if sha:
        body["sha"] = sha
    if branch:
        body["branch"] = branch
    await gh(token, "PUT", f"/repos/{repo}/contents/{path}", json=body)
    diff = difflib.unified_diff(old.splitlines(), content.splitlines(),
                                fromfile=f"a/{path}", tofile=f"b/{path}", lineterm="", n=2)
    return "\n".join(diff) or f"(no textual change) {path}"


async def commit_files(token: str, repo: str, files: list[dict], message: str, branch: str | None = None) -> list[str]:
    if branch:
        try:
            await create_branch(token, repo, branch)
        except RuntimeError as e:
            if "422" not in str(e):  # already exists is fine
                raise
    return [await put_file(token, repo, f["path"], f["content"], message, branch) for f in files]


STARTER = {
    "README.md": "# {name}\n\nTailwind + Python (FastAPI) starter scaffolded by AppSupervisor.\n\nDeploy: import this repo in Vercel.\n",
    ".gitignore": ".env\n.env.*\n__pycache__/\n.venv/\nnode_modules/\n.vercel\n",
    "requirements.txt": "fastapi\nhttpx\n",
    "vercel.json": '{\n  "rewrites": [{ "source": "/api/(.*)", "destination": "/api/index" }]\n}\n',
    "api/index.py": 'from fastapi import FastAPI\n\napp = FastAPI()\n\n\n@app.get("/api/health")\ndef health():\n    return {"ok": True}\n',
    "public/index.html": '<!doctype html>\n<html lang="en" class="dark">\n<head>\n<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">\n<title>{name}</title>\n<script src="https://cdn.tailwindcss.com"></script>\n</head>\n<body class="bg-zinc-950 text-zinc-100 min-h-screen grid place-items-center">\n<main class="text-center"><h1 class="text-4xl font-bold">{name}</h1><p class="text-zinc-400 mt-2">Tailwind + Python starter</p></main>\n</body>\n</html>\n',
}


async def create_repo(token: str, name: str, private: bool = True, description: str = "") -> dict:
    r = await gh(token, "POST", "/user/repos",
                 json={"name": name, "private": private, "description": description, "auto_init": True})
    full = r["full_name"]
    for path, tpl in STARTER.items():
        await put_file(token, full, path, tpl.replace("{name}", name), "chore: scaffold starter (AppSupervisor)")
    return {"full_name": full, "html_url": r["html_url"], "files": list(STARTER)}
