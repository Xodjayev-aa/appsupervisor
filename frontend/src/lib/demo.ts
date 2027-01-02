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
  'vite v5.4.11 building for production...',
  'transforming...',
  '✓ 124 modules transformed.',
  '✗ Build failed in 3.42s',
  'Error: Cannot find module \'react\'',
  'Require stack:',
  '- /vercel/path0/node_modules/@vitejs/plugin-react/dist/index.cjs',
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
    { id: 'deps-react', severity: 'critical', message: 'package.json is missing the "react" dependency — the production build cannot succeed', penalty: 18 },
    { id: 'manifest', severity: 'medium', message: 'No web app manifest found (PWA installability)', penalty: 6 },
    { id: 'headers', severity: 'low', message: 'Content-Security-Policy header is missing on the live site', penalty: 4 },
  ],
}

export const DEMO_CRASH_DIFF: DiffFile[] = [
  {
    path: 'package.json',
    branch: 'appsupervisor/fix-add-react-dependency',
    diff: [
      '--- a/package.json',
      '+++ b/package.json',
      '@@ -1,4 +1,7 @@',
      ' {',
      '   "name": "cosmo-portfolio",',
      '   "scripts": { "build": "tsc --noEmit && vite build" },',
      '+  "dependencies": {',
      '+    "react": "^18.3.1",',
      '+    "react-dom": "^18.3.1"',
      '+  },',
      '   "devDependencies": { "vite": "^5.4.11", "typescript": "^5.6.3" }',
      ' }',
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
  '📊 AppSupervisor daily digest — demo',
  '🟢 study-buddy-api • status: up • score: 91/100 • uptime 24h: 100.000%',
  '🔴 cosmo-portfolio • status: deploy failed • score: 72/100 • uptime 24h: 99.412%',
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

  if (/\b(crash|failed|failure|error|build|deploy|vercel|broken|down)\b/.test(m)) {
    if (studio) {
      return {
        content:
          `Triaged ${projectName}: the latest production deployment (dpl_x8f2k1) failed because package.json is missing the "react" dependency — Vite cannot resolve it during transform, so the build exits with code 1. The previous deployment is still serving, which is why the site looks "up but stale".\n\nSmallest safe fix: declare react + react-dom in dependencies (below, not committed yet). Apply it and I'll push it as a ready-to-merge PR — Vercel then rebuilds automatically.`,
        diffs: DEMO_CRASH_DIFF,
        proposeFix: true,
      }
    }
    return {
      content:
        `That's exactly the failure AppSupervisor's crash webhook is built for:\n\n1. Vercel fires a \`deployment.error\` event.\n2. The backend pulls the exact build logs (here: "Cannot find module 'react'" during the Vite transform).\n3. The AI root-cause analyzer reads the log tail + the repo tree and proposes the smallest patch.\n4. You get a Telegram message with the cause and a 1-click Apply button — nothing commits until you approve.\n\nIn the live app, try the Coding Studio's "Why did my build fail?" flow, or hit "Simulate Vercel crash" in the demo panel to watch the Telegram card arrive.`,
    }
  }

  if (/\b(audit|health|score|security)\b/.test(m)) {
    return {
      content: studio
        ? `${projectName} audit: 72/100 (degraded).\n\n• [critical] package.json is missing the "react" dependency — the production build cannot succeed (-18)\n• [medium] No web app manifest (PWA installability) (-6)\n• [low] Content-Security-Policy header missing on the live site (-4)\n\nFix the dependency first (I can propose that patch), then re-run the audit from the Health panel.`
        : `A good pre-hackathon-demo audit checklist: (1) build passes from a clean clone — dependencies declared, not just installed locally; (2) security headers present (CSP, HSTS, X-Content-Type-Options); (3) a manifest + icons if you want installability; (4) an uptime monitor so a dead deploy pages you before judges arrive. AppSupervisor runs this as a 0–100 score — in the demo, ${projectName} sits at 72/100 mainly because of the missing react dependency.`,
    }
  }

  if (/\b(dark|page|feature|add|hero|component)\b/.test(m)) {
    if (studio) {
      return {
        content: `Done — I inspected ${projectName}'s tree (Hero.tsx renders the landing section), then rewrote it in the existing Tailwind style: obsidian background, cyan accent copy. Here's the exact diff I generated; in the live app this commits to a branch and opens a ready-to-merge PR (or lands directly in Auto-Merge mode).`,
        diffs: DEMO_DARK_DIFF,
      }
    }
    return {
      content:
        `For a dark hero section: keep the component structure, swap the palette to your brand tokens (in this app's case obsidian #09090b + emerald/cyan accents), and bump the supporting copy one contrast step up. The trick that keeps it looking "designed" rather than inverted: change background and muted text together, and add exactly one accent color. Want me to apply it? Flip to Coding Studio and pick a repo — I'll generate the diff against the real file.`,
    }
  }

  if (/\b(telegram|digest|daily|report|notification)\b/.test(m)) {
    return {
      content: `Here's what the 24-hour Telegram digest looks like (Vercel Cron, daily 09:00):\n\n${DEMO_TELEGRAM_DIGEST}\n\nIn the live app this is sent by GET /api/cron/daily-report — which checks UptimeRobot uptime + the latest Vercel deployment for every tracked app, then messages the owner. A failed deployment also triggers an instant alert the moment it happens, long before the digest.`,
    }
  }

  if (/\b(file|files|tree|structure|repo|repository)\b/.test(m)) {
    return {
      content: studio
        ? `${projectName} repo tree (injected into my context before I plan — this is what stops the hallucinations):\n\n${DEMO_TREE.map((f) => '• ' + f).join('\n')}\n\nTell me what to change and I'll read the exact file before editing it.`
        : `In Coding Studio I inject the repo tree + recent Vercel deployments into the planner's context on every run, and the coder model additionally sees the config/manifest files (package.json, vercel.json, …). That's why it edits real files instead of inventing them. Switch to Coding Studio and ask me to list the files — I'll show you the demo repo's tree.`,
    }
  }

  if (/\b(redeploy|rollback|promote|preview)\b/.test(m)) {
    return {
      content: studio
        ? `Use the Vercel panel on the right: Redeploy rebuilds the latest deployment as Production, Promote pushes a preview build live, and Rollback redeploys the last READY deployment as Production. In this demo the failed dpl_x8f2k1 is what's blocking — apply the react fix first, then Redeploy.`
        : `Vercel deployment controls, demystified: Redeploy = new production build from the same source; Promote = make an existing preview deployment the production one (no rebuild); Rollback = redeploy a previous good deployment as Production (instant, no rebuild). AppSupervisor puts all three one click away in the Coding Studio's control panel, right beside the chat.`,
    }
  }

  if (/^\s*(hi|hello|hey)\b/.test(m)) {
    return {
      content: studio
        ? `Hey! You're in Coding Studio (demo sandbox) with ${projectName} loaded — sample tree, sample failed deploy, sample 72/100 audit. Ask me to explain the build failure, add a dark-mode hero, or list the repo files. Anything I "commit" here is simulated — no real GitHub/Vercel calls happen in the demo.`
        : `Hey! General Chat (demo) — no repo attached, no keys needed. Brainstorm a pitch, ask how the crash webhook works, or try the Arena toggle to compare two model answers side-by-side. For real code changes, flip to Coding Studio above.`,
    }
  }

  if (studio) {
    return {
      content: `On it — here's how I'd approach "${raw.trim().slice(0, 80)}" in ${projectName}:\n\n1. Read the relevant files first (tree is already in my context).\n2. Make the smallest change that matches the existing stack/conventions.\n3. Deliver per your Automation Mode: a ready-to-merge PR on an appsupervisor/* branch, or straight to the default branch in Auto-Merge.\n\n(Demo sandbox reply — in the live app this creates a real branch/PR with a visual diff.)`,
      diffs: DEMO_DARK_DIFF,
    }
  }
  return {
    content: `Good question — here's a structured take on "${raw.trim().slice(0, 80)}":\n\n• The core idea: describe the outcome, not the steps — a good agent (or teammate) fills in the how from context.\n• Watch out for: missing context is the #1 cause of wrong-but-confident answers, which is why Coding Studio injects the repo tree and deployment state before planning.\n• Next step: if this needs code changed, flip to Coding Studio and pick a repo; if it's a crash, hit "Simulate Vercel crash" in the panel and watch the Telegram fix flow.\n\n(Demo sandbox — the live General Chat answers with your own BYOK model.)`,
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
