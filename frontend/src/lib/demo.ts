import type { Audit, Deployment, DiffFile, Project } from '../types'

/**
 * Judge Demo sandbox data + canned-but-smart simulated replies.
 * Everything here is local sample state (two student repos, a simulated failed
 * Vercel build, an audit score) so judges can exercise General Chat, Coding
 * Studio and the crash -> Telegram flow with zero API keys and zero network.
 */

export const DEMO_PROJECTS: Project[] = [
  {
    id: 'demo-cosmo',
    name: 'cosmo-portfolio',
    github_repo: 'judge-demo/cosmo-portfolio',
    vercel_project: 'cosmo-portfolio',
    live_url: 'https://cosmo-portfolio.vercel.app',
    last_score: 72,
    last_status: 'degraded',
  },
  {
    id: 'demo-study',
    name: 'study-buddy-api',
    github_repo: 'judge-demo/study-buddy-api',
    vercel_project: 'study-buddy-api',
    live_url: 'https://study-buddy-api.vercel.app',
    last_score: 91,
    last_status: 'healthy',
  },
]

export const DEMO_TREE = [
  'README.md',
  'package.json',
  'vercel.json',
  'frontend/src/App.tsx',
  'frontend/src/main.tsx',
  'frontend/src/components/Hero.tsx',
  'frontend/src/components/Projects.tsx',
  'frontend/public/index.html',
  'api/index.py',
  'api/requirements.txt',
]

export const DEMO_DEPLOYMENTS: Deployment[] = [
  {
    id: 'dpl_x8f2k1',
    url: 'cosmo-portfolio-a1b2.vercel.app',
    state: 'ERROR',
    target: 'production',
    created: 1735689600000,
    commit: 'feat: add achievements page',
  },
  {
    id: 'dpl_prev9m',
    url: 'cosmo-portfolio-p3q8.vercel.app',
    state: 'READY',
    target: 'production',
    created: 1735603200000,
    commit: 'fix: hero copy typos',
  },
]

export const DEMO_BUILD_LOGS = [
  '▲ Vercel CLI 37.2.0',
  'Detected `npm run build` command',
  'Running "npm run build"',
  '',
  '> cosmo-portfolio@1.0.0 build',
  '> tsc --noEmit && vite build',
  '',
  'src/components/Hero.tsx(14,21): error TS2339: Property \'tagline\' does not exist on type \'HeroProps\'.',
  '',
  '✗ Build failed in 3.42s',
  '',
  'Error: Command "npm run build" exited with code 1',
  'npm ERR! code ELIFECYCLE',
  'npm ERR! errno 1',
  'npm ERR! cosmo-portfolio@1.0.0 build: `tsc --noEmit && vite build`',
  'Deployment dpl_x8f2k1 failed — see above for the root cause.',
].join('\n')

export const DEMO_AUDIT: Audit = {
  score: 72,
  status: 'degraded',
  findings: [
    { id: 'hero-tagline-type', severity: 'critical', message: 'Hero.tsx reads props.tagline, but HeroProps does not declare it — the production type-check fails with TS2339', penalty: 18 },
    { id: 'manifest', severity: 'medium', message: 'No web app manifest found (PWA installability)', penalty: 6 },
    { id: 'headers', severity: 'low', message: 'Content-Security-Policy header is missing on the live site', penalty: 4 },
  ],
}

export const DEMO_CRASH_DIFF: DiffFile[] = [
  {
    path: 'src/components/Hero.tsx',
    branch: 'appsupervisor/fix-hero-tagline-prop',
    diff: [
      '--- a/src/components/Hero.tsx',
      '+++ b/src/components/Hero.tsx',
      '@@ -1,6 +1,8 @@',
      ' interface HeroProps {',
      '   title: string',
      '+  tagline?: string',
      ' }',
      ' ',
      ' export default function Hero(props: HeroProps) {',
      '   return (',
      '     <section>',
      '       <h1>{props.title}</h1>',
      '+      {props.tagline && <p>{props.tagline}</p>}',
      '     </section>',
    ].join('\n'),
  },
]

export const DEMO_DARK_DIFF: DiffFile[] = [
  {
    path: 'frontend/src/components/Hero.tsx',
    branch: 'appsupervisor/dark-mode-hero',
    diff: [
      '--- a/frontend/src/components/Hero.tsx',
      '+++ b/frontend/src/components/Hero.tsx',
      '@@ -3,7 +3,9 @@',
      " export default function Hero() {",
      '   return (',
      '-    <section className="bg-white text-zinc-900">',
      '+    <section className="bg-zinc-950 text-zinc-100">',
      '       <h1>Cosmo Hacks — my project</h1>',
      '-      <p className="text-sm text-zinc-600">Built in 24 hours.</p>',
      '+      <p className="text-sm text-cyan-300/80">Built in 24 hours. Deployed & monitored by AppSupervisor.</p>',
      '     </section>',
      '   )',
      ' }',
    ].join('\n'),
  },
]

export const DEMO_TELEGRAM_DIGEST = [
  'AppSupervisor daily digest — demo',
  'study-buddy-api • status: up • score: 91/100 • uptime 24h: 100.000%',
  'cosmo-portfolio • status: deploy failed • score: 72/100 • uptime 24h: 99.412%',
  'Summary: 2 app(s) tracked, 1 with a failed deployment — fix proposed, waiting on Apply.',
].join('\n')

export interface DemoReply {
  content: string
  diffs?: DiffFile[]
  /** true when the reply proposes a fix that the demo "Apply" flow should surface */
  proposeFix?: boolean
}

export function demoReply(raw: string, mode: 'general' | 'studio', projectName: string): DemoReply {
  const m = raw.toLowerCase()
  const studio = mode === 'studio'
  const isStudy = projectName.toLowerCase().includes('study')
  // Tone mirroring (light-touch, mirrors the real prompts): casual/slang input gets a
  // relaxed opener; formal/technical input stays crisp and professional.
  const casual = /\b(wassup|what'?s up|yo|sup|lol|bruh|haha|yeah|yep|nope)\b|😂|🔥|💪/.test(m)
  const yo = casual ? 'Yo — got you. ' : ''
  const nice = casual ? 'nice, ' : ''

  const studyTree = ['README.md', 'api/index.py', 'api/requirements.txt', 'frontend/src/App.tsx', 'frontend/src/main.tsx', 'vercel.json']
  const treeLines = (isStudy ? studyTree : DEMO_TREE).map((f) => '• ' + f).join('\n')

  const crashFixReply = (): DemoReply => ({
    content:
      `${yo}Triaged ${projectName}: the latest production deployment (dpl_x8f2k1) failed because Hero.tsx reads props.tagline, but the HeroProps type never declares it — tsc stops with TS2339 and the build exits with code 1. The previous deployment is still serving, which is why the site looks "up but stale".\n\nSmallest safe fix: declare the optional tagline prop and render it when present (diff below, not committed yet). Apply it and I'll push it as a ready-to-merge PR — Vercel then rebuilds automatically.`,
    diffs: DEMO_CRASH_DIFF,
    proposeFix: true,
  })

  const healthyReply = (): DemoReply => ({
    content: studio
      ? `${nice}${projectName} is actually in great shape right now: latest production deployment is READY, uptime over the last 24h is 100%, and the audit sits at 91/100 — there's no failing build to fix here.\n\nWant me to improve something instead? Try "add rate limiting to the API", "list the repo files", or flip over to cosmo-portfolio in the sidebar to see the crash-recovery flow.`
      : `${nice}good news — ${projectName} has nothing on fire: latest Vercel production deployment is READY, 24h uptime 100%, audit 91/100.\n\nThe interesting demo lives on cosmo-portfolio (red dot in the sidebar): a TS2339 type error killed its build, and AppSupervisor's webhook → log analysis → Telegram → 1-click fix flow is the whole story. Switch repos up top and ask me to fix the failed build.`,
  })

  // --- greetings / small talk (incl. casual "wassup") ---
  if (/^\s*(hi|hello|hey+|hiya|howdy|yo|wassup|what'?s up|sup|good (morning|afternoon|evening))\b/.test(m)) {
    return {
      content: studio
        ? (isStudy
          ? `${yo}hey hey! Coding Studio (demo sandbox) — ${projectName} loaded, and honestly it's the healthy one: READY deploy, 91/100 audit, zero drama. Ask me for a status check, an audit breakdown, or a small improvement like rate limiting. For the full crash-recovery show, switch to cosmo-portfolio in the sidebar.`
          : `${yo}welcome in! You're in Coding Studio (demo sandbox) with ${projectName} loaded — sample tree, a very failed deploy (dpl_x8f2k1), and a 72/100 audit to fix. Try: "why did my build fail?", "fix it", "audit my repo", or hit "Simulate Vercel Crash" in the right panel and watch the Telegram fix flow. Everything here is simulated — no real GitHub/Vercel calls happen in the demo.`)
        : `${yo}hey! General Chat (demo) — no repo attached, no keys, no signup. ${nice}brainstorm a pitch, ask how the crash webhook works, or just vibe. For simulated code changes, flip to Coding Studio in the sidebar.`,
    }
  }
  if (/thank|thx|appreciated|you'?re (the best|awesome|great)/.test(m)) {
    return { content: casual ? `anytime 😄 — that's literally what I'm here for. poke around: try "simulate the crash" in the panel, or ask me how the audit scoring works.` : `Anytime — happy to help. If you want the deeper tour, ask me how AppSupervisor works, or try the simulated Vercel crash in the right panel.` }
  }
  if (/^\s*(bye|gtg|cya|see you|goodbye|night)/.test(m)) {
    return { content: casual ? `peace ✌️ thanks for stopping by the demo — come back anytime, the sandbox never sleeps.` : `Thanks for trying the demo — everything you saw (chat, crash flow, audit) also runs on real repos in the live workspace.` }
  }

  // --- identity / capabilities / help ---
  if (/who are you|what are you|your name|introduce/.test(m) || /\bhelp\b|what can you do/.test(m)) {
    return {
      content: studio
        ? `I'm the AppSupervisor demo agent — the same Coding Studio brain as the live app, running on simulated rails: no tools, no real repos, nothing leaves this sandbox.\n\nThings to try with ${projectName}:\n• "Why did my build fail?" / "fix it" — root-cause + a real diff you can 1-click apply\n• "Audit my repo" — the 0–100 health & security breakdown\n• "List the files" — the tree I plan against\n• "Add a dark-mode hero" — a feature diff in the existing style\n• "How do PR Mode and Auto-Merge differ?"\n\nAnd hit "Simulate Vercel Crash → Telegram Alert" in the right panel for the full self-healing flow.`
        : `I'm AppSupervisor's assistant in demo mode — General Chat here means no repo attached, just brains: pitch help, architecture, debugging concepts, and explaining how the live product works (crash webhooks, audits, Telegram digests, the encrypted Vault).\n\nTry asking: "how does AppSupervisor work?", "brainstorm a pitch for my project", or flip to Coding Studio in the sidebar to watch simulated code changes land as diffs.`,
    }
  }

  // --- how the product works ---
  if (/how (does|do|it|this|the app|appsupervisor)|architecture|under the hood|explain.*(appsupervisor|this app)/.test(m)) {
    return {
      content:
        `Here's the loop, end to end:\n\n1. **Track** — connect a GitHub repo; AppSupervisor pairs it with its Vercel project and stores tokens in an encrypted Vault (never sent to the AI).\n2. **Watch** — a Vercel webhook fires the second a deploy fails; a daily cron checks uptime + deployment health for every tracked app.\n3. **Triage** — the backend pulls the exact build logs, injects the repo tree + deployment state into the planner prompt, and the AI finds the root cause.\n4. **Report** — you get a Telegram message with the cause and the proposed patch.\n5. **Fix** — one click commits it: a ready-to-merge PR (PR Mode) or straight to main (Auto-Merge). Vercel rebuilds on its own.\n\nEvery step you just read about is simulated in this demo — crash button on the right. In the live workspace it's all real.`,
    }
  }

  // --- the TS2339 story, specifically ---
  if (/ts2339|tagline|heroprops/.test(m)) {
    if (isStudy) {
      return { content: `${projectName} has no such error — its build is green and HeroProps isn't part of this repo (it's a FastAPI + small React frontend). TS2339 is cosmo-portfolio's story: Hero.tsx reads props.tagline but HeroProps never declares it. Switch to cosmo-portfolio up top and ask me to fix it — or hit "Simulate Vercel Crash" and apply the patch in one click.` }
    }
    if (studio) return crashFixReply()
    return {
      content:
        `TS2339 — "Property 'tagline' does not exist on type 'HeroProps'" — is cosmo-portfolio's killer: the component reads \`props.tagline\` but the props type never declares it, so \`tsc\` fails the production build before Vite even runs.\n\nThe fix is one optional line — \`tagline?: string\` on the interface, plus rendering it when present. In the live app I'd propose exactly that diff, you'd tap Apply in Telegram, and Vercel rebuilds itself. Want to watch it? Switch to Coding Studio (demo) and say "fix my build" — or hit "Simulate Vercel Crash" in the right panel.`,
    }
  }

  // --- vault / keys / safety ---
  if (/vault|api key|secret|token|encrypt|password|leak|safe.*(key|data|token)|secure/.test(m)) {
    return {
      content:
        `Short version: keys live in the Vault, encrypted at rest (AES-GCM, derived from your access token) — and they are never sent to the AI model, never returned by the API, and never logged. The planner only ever sees "a key is configured", never the key itself.\n\nAnd this demo? It's read-only by construction: the public demo endpoint passes the model zero tools and zero settings, so even a jailbreak attempt can't touch GitHub, Vercel, or the Vault — worst case it writes a very confident paragraph about Hero.tsx.\n\nIn the live app, Vault access is owner-only; invited user sessions can't open it at all.`,
    }
  }

  // --- automation modes ---
  if (/pr mode|auto-?merge|automation|pull request|merge/.test(m)) {
    return {
      content: studio
        ? `Two delivery modes, same brain:\n\n• **PR Mode** (toggle up top) — the fix lands on an \`appsupervisor/*\` branch with a ready-to-merge PR. You review, you merge. This is the default and the one I'd recommend for anything you care about.\n• **Auto-Merge** — the fix commits straight to the default branch. Zero clicks between "approved" and "deploying", zero review. Great for fixing a 2am crash, spicy for everything else.\n\nTry it: ask me to fix the build, then hit Apply under each mode and watch where the simulated commit "lands".`
        : `PR Mode vs Auto-Merge is the trust dial: PR Mode lands every AI fix as a reviewable pull request on an \`appsupervisor/*\` branch; Auto-Merge commits straight to the default branch. Same planner, same patch — different blast radius. In Coding Studio (demo) you can flip the toggle up top and watch the Apply button commit to a simulated PR or to main.`,
    }
  }

  // --- pricing / free tiers ---
  if (/price|pricing|cost|free tier|pay(?!pal)|expensive|budget/.test(m)) {
    return {
      content:
        `The whole stack runs on free tiers: Groq or Google AI Studio (Gemini) for the model, Supabase free Postgres for state, Vercel's hobby plan for hosting, GitHub/Vercel/Telegram APIs free at this scale. AppSupervisor is bring-your-own-keys, so the AI bill is whatever your provider charges — 0 on the free tiers above.\n\nThe public demo is rate-limited (20 chats/hour per visitor) precisely so nobody can burn the owner's free quota — once you're in, it's unlimited.`,
    }
  }

  // --- pitch / brainstorm / big idea ---
  if (/pitch|brainstorm|hackathon (idea|project|pitch)|idea for|startup idea/.test(m)) {
    return {
      content: studio
        ? `Pitch brain engaged — but you're in Coding Studio, where I ship code. Quick version for ${projectName}: lead with the pain ("deploys fail at 2am and nobody knows why until users do"), demo the webhook → Telegram → 1-click fix loop live, close with the audit score climbing after the fix. Want the full pitch structure? Flip to General Chat and ask again — that's my storytelling mode.`
        : `Here's a pitch skeleton that works: (1) the 30-second pain — "my deploy broke at 2am, I found out from a user"; (2) the live loop — webhook fires, AI reads the logs, Telegram lands with cause + patch, one tap and Vercel rebuilds; (3) the proof — run the simulated crash right in this demo and watch the score climb 72 → fixed; (4) the close — "it's not a chatbot, it's a supervisor: encrypted Vault, PR-gated fixes, daily digest while you sleep."\n\nWant help sharpening any beat? Tell me your project name and audience.`,
    }
  }

  // --- full-stack app ideas (General quick pill) ---
  if (/full-?stack|build (an?|me an?) app|app idea|saas|web app idea/.test(m) && !studio) {
    return {
      content:
        `Love it — here's a 24h-buildable concept: **"DeployDoctor"** — a tiny FastAPI + React app that watches your Vercel deployments, and the moment one fails it (1) pulls the build log, (2) asks an LLM for the root cause, (3) pings you on Telegram with the fix and an Apply button. That's… actually this app. 😄\n\nHackathon sizing: backend webhook + log fetch (2h), Telegram bot with inline buttons (2h), PR-mode commit via GitHub API (3h), a health-score audit page (2h), polish + demo script (the rest).\n\nWant a different flavour? Say "another idea" — or flip to Coding Studio and I'll generate the first feature diff instead of just talking about it.`,
    }
  }

  // --- status / uptime questions ---
  if (/status|uptime|alive|online|is .* (up|running|ok|down)|doing/.test(m) && !/audit|digest|telegram|report|notification/.test(m)) {
    return {
      content: isStudy
      ? `${projectName} status: 🟢 up. Latest production deployment READY, 24h uptime 100%, audit 91/100 (healthy). The daily Telegram digest would say exactly that — boring is good.\n\nIts sibling cosmo-portfolio is the drama: deploy failed, 72/100. Switch repos up top if you want the crash-recovery theatre.`
      : `${projectName} status: 🔴 deploy failed, 🟢 site still up (previous build serving) — the dangerous kind of broken, because it looks fine. 24h uptime 99.412%, audit 72/100, blocker: TS2339 in Hero.tsx.\n\nIn the live app this state triggers an instant Telegram alert with the proposed fix the moment Vercel reports the failure — and a daily 09:00 digest until it's resolved. Here: hit "Simulate Vercel Crash" in the right panel.`,
    }
  }

  // --- build failures / crashes / generic "fix" ---
  if (/\b(crash|failed|failure|error|build|deploy|deployment|vercel|broken|down|fix|it'?s not working)\b/.test(m)) {
    if (isStudy) return healthyReply()
    if (studio) return crashFixReply()
    return {
      content:
        `${yo}that's exactly the failure AppSupervisor's crash webhook is built for:\n\n1. Vercel fires a \`deployment.error\` event.\n2. The backend pulls the exact build logs (here: TS2339 — Property 'tagline' does not exist on type 'HeroProps').\n3. The root-cause analyzer reads the log tail + repo tree and proposes the smallest patch.\n4. You get a Telegram message with the cause and a 1-click Apply button — nothing commits until you approve.\n\nIn the live app, try the Coding Studio flow, or hit "Simulate Vercel Crash" in the demo panel to watch the Telegram card arrive.`,
    }
  }

  // --- audit / health score ---
  if (/\b(audit|health|score|security)\b/.test(m)) {
    if (isStudy) {
      return {
        content: studio
          ? `${projectName} audit: 91/100 (healthy) — no criticals, nothing on fire.\n\n• [medium] No web app manifest (PWA installability) (-6)\n• [low] README says nothing about local dev commands (-3)\n• Everything else green: build passes, headers present, uptime 100%.\n\nWant me to fix the manifest gap? Say "add a web app manifest".`
          : `A good pre-demo audit: (1) build passes from a clean clone; (2) security headers (CSP, HSTS, X-Content-Type-Options); (3) manifest + icons for installability; (4) an uptime monitor so a dead deploy pages you before users do. ${projectName} scores 91/100 — only the manifest (-6) and a thin README (-3) stand between it and a perfect score.`,
      }
    }
    return {
      content: studio
        ? `${projectName} audit: 72/100 (degraded).\n\n• [critical] Hero.tsx reads props.tagline but HeroProps does not declare it — TS2339 fails the production build (-18)\n• [medium] No web app manifest (PWA installability) (-6)\n• [low] Content-Security-Policy header missing on the live site (-4)\n\nFix the type first (I can propose that patch right now), then re-run the audit from the Health panel.`
        : `A good pre-hackathon-demo audit checklist: (1) build passes from a clean clone — dependencies declared, not just installed locally; (2) security headers present (CSP, HSTS, X-Content-Type-Options); (3) a manifest + icons if you want installability; (4) an uptime monitor so a dead deploy pages you before judges arrive. AppSupervisor runs this as a 0–100 score — in the demo, ${projectName} sits at 72/100 mainly because of the Hero.tsx TS2339 type error.`,
    }
  }

  // --- telegram / digest ---
  if (/\b(telegram|digest|daily|report|notification|notify|ping me|message me)\b/.test(m)) {
    return {
      content: `Here's what the 24-hour Telegram digest looks like (Vercel Cron, daily 09:00):\n\n${DEMO_TELEGRAM_DIGEST}\n\nIn the live app this is sent by GET /api/cron/daily-report — which checks UptimeRobot uptime + the latest Vercel deployment for every tracked app, then messages the owner. A failed deployment also triggers an instant alert the moment it happens, long before the digest. Hit "Simulate Vercel Crash" in the right panel to see the instant version.`,
    }
  }

  // --- repo tree / files ---
  if (/\b(file|files|tree|structure|repo|repository|codebase|folders?)\b/.test(m)) {
    return {
      content: studio
        ? `${projectName} repo tree (injected into my context before I plan — this is what stops the hallucinations):\n\n${treeLines}\n\nTell me what to change and I'll read the exact file before editing it.`
        : `In Coding Studio I inject the repo tree + recent Vercel deployments into the planner's context on every run, and the coder model additionally sees the config/manifest files (package.json, vercel.json, …). That's why it edits real files instead of inventing them. Switch to Coding Studio and ask me to list the files — I'll show you the demo repo's tree.`,
    }
  }

  // --- redeploy / rollback / promote ---
  if (/\b(redeploy|rollback|promote|preview)\b/.test(m)) {
    return {
      content: studio
        ? `Use the Vercel panel on the right: Redeploy rebuilds as Production, and the live app adds Promote (preview → production, no rebuild) and Rollback (last good deploy back in production, instant). ${isStudy ? `For ${projectName} everything is green, so a redeploy is just for fun.` : `In this demo the failed dpl_x8f2k1 is what's blocking — apply the TS2339 fix first, then Redeploy.`}`
        : `Vercel deployment controls, demystified: Redeploy = new production build from the same source; Promote = make an existing preview deployment the production one (no rebuild); Rollback = redeploy a previous good deployment as Production (instant, no rebuild). AppSupervisor puts all three one click away in the Coding Studio's control panel, right beside the chat.`,
    }
  }

  // --- rate limiting improvement (study-buddy's one real finding) ---
  if (/rate limit/.test(m)) {
    return {
      content: studio
        ? `Good call — that's ${projectName}'s one medium finding (audit 91, the -5 gap). Plan: in-memory sliding window in the FastAPI app — 60 req/min/IP on /api/*, health endpoint exempt — returning 429 + Retry-After. In the live app I'd patch \`api/index.py\`, run the audit to confirm the score climbs, and ship it per your Automation Mode. (Demo sandbox: described, not committed — ask me to "add a web app manifest" above for a diff you can actually apply.)`
        : `Rate limiting in one line: count requests per IP in a sliding window, reject with 429 + Retry-After past the limit. AppSupervisor's own public demo endpoint does exactly this (20 chats/hour/IP) to protect the owner's free AI quota — and falls back to a built-in demo brain instead of dying, which is the part I'd copy.`,
    }
  }

  // --- feature requests / page work (studio gets a real diff) ---
  if (/\b(dark|page|feature|add|hero|component|landing|section|ui|design|manifest)\b/.test(m)) {
    if (studio) {
      if (/manifest/.test(m)) {
        return {
          content: `Adding a web app manifest to ${projectName} — that closes the audit's (-6) PWA finding. Here's the simulated diff (creates \`public/manifest.webmanifest\` + the <link> in index.html); in the live app this commits per your Automation Mode.`,
          diffs: [{
            path: 'frontend/public/manifest.webmanifest',
            branch: 'appsupervisor/add-web-manifest',
            diff: [
              '--- a/frontend/public/manifest.webmanifest',
              '+++ b/frontend/public/manifest.webmanifest',
              '@@ -0,0 +1,9 @@',
              '+{',
              '+  "name": "' + projectName + '",',
              '+  "short_name": "' + projectName.split('-')[0] + '",',
              '+  "start_url": "/",',
              '+  "display": "standalone",',
              '+  "background_color": "#09090b",',
              '+  "theme_color": "#10B981",',
              '+  "icons": []',
              '+}',
            ].join('\n'),
          }],
        }
      }
      return {
        content: `${yo}done — I inspected ${projectName}'s tree (Hero.tsx renders the landing section), then rewrote it in the existing Tailwind style: obsidian background, emerald accent copy. Here's the exact diff I generated; in the live app this commits to a branch and opens a ready-to-merge PR (or lands directly in Auto-Merge mode). Flip Auto-Merge up top and Apply to see the difference.`,
        diffs: DEMO_DARK_DIFF,
      }
    }
    return {
      content:
        `For a dark hero section: keep the component structure, swap the palette to your brand tokens (in this app's case obsidian #09090b + emerald accents), and bump the supporting copy one contrast step up. The trick that keeps it looking "designed" rather than inverted: change background and muted text together, and add exactly one accent color. Want me to apply it? Flip to Coding Studio and pick a repo — I'll generate the diff against the real file.`,
    }
  }

  // --- fallback: honest plan instead of a random diff ---
  if (studio) {
    return {
      content: `${yo}here's how I'd approach "${raw.trim().slice(0, 80)}" in ${projectName}:\n\n1. Read the relevant files first (the tree is already in my context).\n2. Make the smallest change that matches the existing stack and conventions.\n3. Deliver per your Automation Mode toggle: a ready-to-merge PR on an \`appsupervisor/*\` branch, or straight to the default branch in Auto-Merge.\n\nConcrete things I can do right now in this sandbox: explain/fix the failed build, run the audit breakdown, list the repo files, or draft a feature diff (try "add a dark-mode hero" or "add a web app manifest").\n\n(Demo sandbox reply — the live Coding Studio executes this for real, diff included, on your actual repos.)`,
    }
  }
  return {
    content: `${nice}good question — here's a structured take on "${raw.trim().slice(0, 80)}":\n\n• Core idea: describe the outcome, not the steps — a good agent (or teammate) fills in the how from context.\n• Watch out for: missing context is the #1 cause of wrong-but-confident answers, which is why Coding Studio injects the repo tree and deployment state before planning.\n• Next step: if this needs code changed, flip to Coding Studio and pick a repo; if it's a crash, hit "Simulate Vercel Crash" in the panel and watch the Telegram fix flow.\n\n(Demo sandbox — with a Vault AI key configured, a real model answers here instead.)`,
  }
}

export const DEMO_ARENA_A: DemoReply = {
  content:
    '**Approach A — config-first.** A Vercel cron hitting an authenticated /api/cron/daily-report endpoint every 24h is the cleanest fit: no always-on server, state lives in Supabase, and the digest reuses the same uptime + deployment checks the crash webhook already does. Set CRON_SECRET in Vercel so only the cron can trigger it.',
}
export const DEMO_ARENA_B: DemoReply = {
  content:
    '**Approach B — event-first.** Skip the schedule entirely: react to deployment.error webhooks + UptimeRobot down alerts in real time, and only send a digest when something changed. Fewer messages, but a silently-degraded app (up, but stale) never gets reported — the scheduled digest is the safety net.',
}
