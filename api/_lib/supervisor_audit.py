"""AppSupervisor-Guard: zero-cost heuristic audit -> 0-100 Health & Readiness Score.

Weights are mirrored in frontend/src/lib/audit.ts (TypeScript parity). Keep both in sync.
"""
import json
import re
import time
import httpx
import github_tools as gt

WEIGHTS = {
    "env_committed": 30, "secret_found": 25, "secret_cap": 40,
    "no_gitignore": 5, "no_readme": 3, "vercel_json_invalid": 10, "no_vercel_json": 3,
    "no_manifest": 4, "manifest_invalid": 6,
    "unreachable": 50, "http_5xx": 40, "http_4xx": 25, "no_https": 15,
    "latency_slow": 15, "latency_mid": 7, "missing_header": 2, "header_cap": 6,
}
SECRET_PATTERNS = {
    "GitHub token": r"gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{50,}",
    "Groq/OpenAI key": r"gsk_[A-Za-z0-9]{30,}|sk-[A-Za-z0-9]{32,}",
    "AWS access key": r"AKIA[0-9A-Z]{16}",
    "Private key": r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----",
    "Telegram bot token": r"\b\d{8,10}:[A-Za-z0-9_-]{35}\b",
    "Supabase service JWT": r"eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}",
}
SEC_HEADERS = ["strict-transport-security", "x-content-type-options", "x-frame-options", "content-security-policy"]
SCAN_EXT = (".py", ".js", ".ts", ".tsx", ".jsx", ".json", ".yml", ".yaml", ".toml", ".cfg", ".ini", ".txt", ".md", ".html")


def classify(score: int) -> str:
    return "healthy" if score >= 80 else "degraded" if score >= 50 else "critical"


def finalize(findings: list[dict], extra: dict | None = None) -> dict:
    """findings: [{id, severity, message, penalty}] -> result dict."""
    score = max(0, 100 - sum(f["penalty"] for f in findings))
    return {"score": score, "status": classify(score), "findings": findings, **(extra or {})}


def _f(fid: str, sev: str, msg: str, penalty: int) -> dict:
    return {"id": fid, "severity": sev, "message": msg, "penalty": penalty}


async def audit_url(url: str) -> tuple[list[dict], dict]:
    findings: list[dict] = []
    info: dict = {"url": url}
    if not url:
        return findings, info
    if url.startswith("http://"):
        findings.append(_f("no_https", "high", "Site is served over plain HTTP", WEIGHTS["no_https"]))
    try:
        t0 = time.perf_counter()
        async with httpx.AsyncClient(timeout=10, follow_redirects=True) as c:
            r = await c.get(url, headers={"User-Agent": "AppSupervisor-Guard/1.0"})
        ms = int((time.perf_counter() - t0) * 1000)
        info.update(status_code=r.status_code, latency_ms=ms)
        if r.status_code >= 500:
            findings.append(_f("http_5xx", "critical", f"Server error {r.status_code}", WEIGHTS["http_5xx"]))
        elif r.status_code >= 400:
            findings.append(_f("http_4xx", "high", f"Client error {r.status_code}", WEIGHTS["http_4xx"]))
        if ms > 2000:
            findings.append(_f("latency_slow", "high", f"Slow response: {ms} ms", WEIGHTS["latency_slow"]))
        elif ms > 800:
            findings.append(_f("latency_mid", "medium", f"Sluggish response: {ms} ms", WEIGHTS["latency_mid"]))
        missing = [h for h in SEC_HEADERS if h not in r.headers]
        pen = min(len(missing) * WEIGHTS["missing_header"], WEIGHTS["header_cap"])
        if missing:
            findings.append(_f("missing_header", "low", "Missing security headers: " + ", ".join(missing), pen))
        # PWA manifest
        m = re.search(r'<link[^>]+rel=["\']manifest["\'][^>]*href=["\']([^"\']+)', r.text or "", re.I)
        if not m:
            findings.append(_f("no_manifest", "low", "No PWA manifest linked", WEIGHTS["no_manifest"]))
        else:
            try:
                async with httpx.AsyncClient(timeout=8, follow_redirects=True) as mc:
                    mr = await mc.get(str(httpx.URL(url).join(m.group(1))))
                mj = mr.json()
                if not (mj.get("name") or mj.get("short_name")) or not mj.get("icons") or not mj.get("start_url"):
                    raise ValueError
            except Exception:
                findings.append(_f("manifest_invalid", "medium", "PWA manifest invalid (needs name, icons, start_url)",
                                   WEIGHTS["manifest_invalid"]))
    except Exception as e:
        info["error"] = str(e)[:120]
        findings.append(_f("unreachable", "critical", f"URL unreachable: {str(e)[:80]}", WEIGHTS["unreachable"]))
    return findings, info


async def audit_repo(token: str, repo: str) -> tuple[list[dict], dict]:
    findings: list[dict] = []
    tree = await gt.get_tree(token, repo)
    lower = {p.lower() for p in tree}
    envs = [p for p in tree if re.search(r"(^|/)\.env(\.[\w.-]+)?$", p) and not p.endswith((".example", ".sample", ".template"))]
    if envs:
        findings.append(_f("env_committed", "critical", "Committed env file(s): " + ", ".join(envs[:4]), WEIGHTS["env_committed"]))
    if ".gitignore" not in lower:
        findings.append(_f("no_gitignore", "medium", "No .gitignore", WEIGHTS["no_gitignore"]))
    if not any(p.startswith("readme") for p in lower):
        findings.append(_f("no_readme", "low", "No README", WEIGHTS["no_readme"]))
    if "vercel.json" in lower:
        try:
            json.loads((await gt.get_file(token, repo, "vercel.json"))["content"])
        except Exception:
            findings.append(_f("vercel_json_invalid", "high", "vercel.json is not valid JSON", WEIGHTS["vercel_json_invalid"]))
    else:
        findings.append(_f("no_vercel_json", "low", "No vercel.json", WEIGHTS["no_vercel_json"]))
    # secret scan (bounded: 15 small source files)
    cands = [p for p in tree if p.lower().endswith(SCAN_EXT) and "node_modules/" not in p and "package-lock" not in p][:15]
    hits = []
    for p in cands + envs[:3]:
        try:
            txt = (await gt.get_file(token, repo, p))["content"][:60000]
        except Exception:
            continue
        for label, rx in SECRET_PATTERNS.items():
            if re.search(rx, txt):
                hits.append(f"{label} in {p}")
    if hits:
        pen = min(len(hits) * WEIGHTS["secret_found"], WEIGHTS["secret_cap"])
        findings.append(_f("secret_found", "critical", "Possible exposed secrets: " + "; ".join(hits[:5]), pen))
    return findings, {"repo": repo, "files": len(tree)}


async def run_audit(token: str | None, repo: str | None, url: str | None) -> dict:
    findings: list[dict] = []
    info: dict = {}
    if repo and token:
        f, i = await audit_repo(token, repo)
        findings += f
        info["repo"] = i
    if url:
        f, i = await audit_url(url)
        findings += f
        info["live"] = i
    if not findings and not info:
        findings.append(_f("nothing", "medium", "Nothing to audit: set a GitHub repo or live URL", 20))
    return finalize(findings, {"info": info, "checked_at": int(time.time())})


def format_audit(name: str, a: dict) -> str:
    icon = {"healthy": "[OK]", "degraded": "[WARN]", "critical": "[CRIT]"}[a["status"]]
    lines = [f"{icon} {name}: {a['score']}/100 ({a['status']})"]
    lines += [f"- {f['severity'].upper()}: {f['message']}" for f in a["findings"]] or ["- No issues found"]
    return "\n".join(lines)
