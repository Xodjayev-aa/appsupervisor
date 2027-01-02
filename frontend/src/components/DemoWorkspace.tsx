import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { ChatMsg, DiffFile, Project, WorkspaceMode } from '../types'
import {
  Activity, AlertTriangle, ArrowUp, Check, Code, FolderOpen, GitMerge, GitPullRequest,
  LogOut, MessageSquare, PanelRight, RotateCcw, ScrollText, Send, Settings, ShieldCheck, SquarePen,
} from 'lucide-react'
import AppSupervisorLogo, { LogoLockup } from './AppSupervisorLogo'
import DiffViewer from './DiffViewer'
import { Markdown } from './Chat'
import RepoPicker from './RepoPicker'
import ModelPicker from './ModelPicker'
import SettingsModal, { type ThemeName } from './SettingsModal'
import { api } from '../api'
import { recordTokenUsage } from '../lib/stats'
import {
  DEMO_AUDIT,
  DEMO_BUILD_LOGS,
  DEMO_DEPLOYMENTS,
  DEMO_PROJECTS,
  demoReply,
} from '../lib/demo'

type Automation = 'pr' | 'auto'
type Tab = 'apps' | 'chat' | 'health'

interface DemoMsg extends ChatMsg {
  diffs?: DiffFile[]
  /** 'ai' = real model via /api/demo/chat; 'local' = built-in sandbox brain; undefined = demo system message. */
  via?: 'ai' | 'local'
}

const QUICK_ACTIONS: Record<WorkspaceMode, string[]> = {
  studio: ['Audit my repository health', 'Fix my latest failed Vercel build', 'Generate a new full-stack feature'],
  general: ['Generate a new full-stack feature', 'Brainstorm a pitch for my hackathon project', 'How would you design a 24-hour status digest?'],
}

function scoreClasses(score: number) {
  if (score >= 80) return 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/25'
  if (score >= 50) return 'bg-amber-500/10 text-amber-300 ring-amber-500/25'
  return 'bg-red-500/10 text-red-300 ring-red-500/25'
}

function DemoDot({ project }: { project: Project }) {
  const st = (project.last_status || '').toLowerCase()
  if (st === 'down' || st === 'deploy failed') return <span className="status-dot-error h-2 w-2 shrink-0 rounded-full bg-red-400" aria-label="Build error" />
  if (st === 'healthy' || (project.last_score != null && project.last_score >= 80)) return <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" aria-label="Healthy" />
  if (project.last_score != null) return <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" aria-label="Degraded" />
  return <span className="h-2 w-2 shrink-0 rounded-full bg-zinc-600" aria-label="Unknown" />
}

function NavRow({ icon, label, active, onClick }: { icon: ReactNode; label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-current={active ? 'true' : undefined}
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition duration-150 ${
        active
          ? 'bg-line/[0.06] font-medium text-ink ring-1 ring-line/[0.07]'
          : 'text-inkfaint hover:bg-line/[0.03] hover:text-inksoft'
      }`}
    >
      {icon}
      {label}
    </button>
  )
}

/**
 * 1-click Judge Demo: the exact same Arena-style workspace as the real app
 * (240px sidebar, 52px top bar, hero empty state, floating composer, inspector),
 * with simulated repos/deployments, talking to the public read-only
 * POST /api/demo/chat sandbox (real Vault model when configured, built-in
 * demo brain otherwise) — no login, and no real GitHub/Vercel mutations ever.
 */
export default function DemoWorkspace({ onExit, theme, onThemeChange }: {
  onExit: () => void
  theme: ThemeName
  onThemeChange: (t: ThemeName) => void
}) {
  const [mode, setMode] = useState<WorkspaceMode>('studio')
  const [projectId, setProjectId] = useState(DEMO_PROJECTS[0].id)
  const [automation, setAutomation] = useState<Automation>('pr')
  const [tab, setTab] = useState<Tab>('chat')
  const [inspectorOpen, setInspectorOpen] = useState(true)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [model, setModel] = useState('auto')
  const projects: Project[] = DEMO_PROJECTS
  const active = projects.find((p) => p.id === projectId) || projects[0]

  const [msgs, setMsgs] = useState<DemoMsg[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [pendingFix, setPendingFix] = useState(false)
  const [fixApplied, setFixApplied] = useState(false)
  const [deployments, setDeployments] = useState(DEMO_DEPLOYMENTS)
  const [showLogs, setShowLogs] = useState(false)
  const [auditRun, setAuditRun] = useState(false)
  const [telegram, setTelegram] = useState<null | { applied: boolean }>(null)
  const [redeploying, setRedeploying] = useState(false)
  // Live-AI status chip: null until the first exchange, then reflects how the last reply was produced.
  const [aiState, setAiState] = useState<'live' | 'sandbox' | 'limited' | null>(null)
  const [aiNote, setAiNote] = useState('')
  const end = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [msgs.length, busy])
  // Desktop nicety: cursor ready in the composer on entry (never pops the mobile keyboard).
  useEffect(() => { if (window.matchMedia?.('(pointer: fine)').matches) inputRef.current?.focus() }, [])

  const push = (m: DemoMsg) => setMsgs((prev) => [...prev, m])
  const isEmpty = msgs.length === 0

  const navMode = (m: WorkspaceMode) => { setMode(m); setTab('chat') }
  const newChat = () => {
    setMsgs([])
    setPendingFix(false)
    setText('')
    setTab('chat')
  }
  const selectProject = (id: string) => { setProjectId(id); setTab('chat') }

  const applyFix = () => {
    setPendingFix(false)
    setFixApplied(true)
    setTelegram((t) => (t ? { applied: true } : t))
    setDeployments((deps) =>
      deps.map((d, i) => (i === 0 ? { ...d, state: 'BUILDING', commit: 'fix: declare HeroProps.tagline prop (TS2339)' } : d)),
    )
    push({
      id: `demo-${Date.now()}`,
      role: 'assistant',
      source: 'demo-agent',
      content:
        automation === 'pr'
          ? 'Fix applied on branch appsupervisor/fix-hero-tagline-prop — PR #42 opened and ready to merge: github.com/judge-demo/cosmo-portfolio/pull/42\n\nMerging triggers a Vercel rebuild automatically. The deployment in the right panel is now BUILDING with the fix.'
          : 'Auto-Merge: fix committed straight to main on judge-demo/cosmo-portfolio.\n\nVercel is rebuilding now (see the right panel). In PR Mode this same fix would have landed as a ready-to-merge PR instead.',
      meta: null,
    })
    window.setTimeout(() => {
      setDeployments((deps) => deps.map((d, i) => (i === 0 ? { ...d, state: 'READY', url: 'cosmo-portfolio-fix42.vercel.app' } : d)))
      push({
        id: `demo-${Date.now()}-deploy`,
        role: 'alert',
        source: 'vercel',
        content: 'Deployment READY — cosmo-portfolio-fix42.vercel.app is live. (Simulated Vercel rebuild finished.)',
        meta: null,
      })
    }, 2600)
  }

  const simulateCrash = () => {
    if (telegram) return
    setDeployments((deps) => [
      { id: 'dpl_demo_crash', url: 'cosmo-portfolio-z9x7.vercel.app', state: 'ERROR', target: 'production', created: Date.now(), commit: 'feat: achievements page (simulated crash)' },
      ...deps,
    ])
    setTelegram({ applied: false })
    setPendingFix(true)
    setFixApplied(false)
    setShowLogs(true)
    setTab('chat')
    push({
      id: `demo-crash-${Date.now()}`,
      role: 'alert',
      source: 'vercel-webhook',
      content: 'Vercel deployment.error received for cosmo-portfolio (dpl_demo_crash). AppSupervisor pulled the build logs and ran root-cause triage — see the Telegram card in the right panel.',
      meta: null,
    })
  }

  const send = (raw?: string) => {
    const m = (raw ?? text).trim()
    if (!m || busy) return
    setText('')
    setBusy(true)
    const history = msgs
      .filter((x) => x.role === 'user' || x.role === 'assistant')
      .slice(-8)
      .map((x) => ({ role: x.role, content: x.content.slice(0, 1500) }))
    push({ id: `demo-u-${Date.now()}`, role: 'user', source: 'demo', content: m, meta: null })
    // Local sandbox brain — used when the server has no AI key configured
    // (endpoint fallback=true), the provider is unreachable, or any call fails.
    // The demo never dead-ends: every send ends with a useful reply.
    const pushLocal = () => {
      const reply = demoReply(m, mode, active.name)
      push({
        id: `demo-a-${Date.now()}`,
        role: 'assistant',
        source: mode === 'general' ? 'demo-general' : 'demo-agent',
        via: 'local',
        content: reply.content,
        diffs: reply.diffs,
        meta: reply.diffs ? { diffs: reply.diffs } : null,
      })
      if (reply.proposeFix) setPendingFix(true)
    }
    void (async () => {
      try {
        // Real AI in a read-only sandbox (POST /api/demo/chat, public + rate-limited).
        const res = await api.demoChat({
          message: m,
          history,
          mode,
          model: model !== 'auto' ? model : undefined,
          demo_repo: active.github_repo || active.name,
          automation_mode: automation,
        })
        if (!res.fallback && res.reply) {
          try { recordTokenUsage(res.usage, res.provider || res.model) } catch { /* stats must never break chat */ }
          setAiState('live')
          setAiNote(`Live AI · ${res.provider || 'model'}${res.model ? ` · ${res.model}` : ''}`)
          push({
            id: `demo-ai-${Date.now()}`,
            role: 'assistant',
            source: mode === 'general' ? 'demo-ai' : 'demo-agent',
            via: 'ai',
            content: res.reply,
            meta: null,
          })
          if (mode === 'studio' && /```diff/.test(res.reply)) setPendingFix(true)
        } else {
          setAiState('sandbox')
          setAiNote('Sandbox replies')
          pushLocal()
        }
      } catch (e: any) {
        if (e?.status === 429 || /rate limit/i.test(e?.message || '')) {
          setAiState('limited')
          setAiNote('Demo limit · sandbox replies')
          push({
            id: `demo-limit-${Date.now()}`,
            role: 'alert',
            source: 'demo',
            content: 'Demo AI rate limit reached (20 requests/hour) — switching to the built-in sandbox brain so the demo keeps flowing. Live AI answers again within the hour.',
            meta: null,
          })
        } else {
          setAiState('sandbox')
          setAiNote('Sandbox replies')
        }
        pushLocal()
      } finally {
        setBusy(false)
        inputRef.current?.focus()
      }
    })()
  }

  const redeploy = () => {
    if (redeploying) return
    setRedeploying(true)
    window.setTimeout(() => {
      setDeployments((deps) => [
        { id: 'dpl_demo_redeploy', url: 'cosmo-portfolio-re9.vercel.app', state: 'READY', target: 'production', created: Date.now(), commit: 'manual redeploy from AppSupervisor control panel' },
        ...deps,
      ])
      setRedeploying(false)
      push({
        id: `demo-redeploy-${Date.now()}`,
        role: 'assistant',
        source: 'demo-vercel',
        content: `Redeployed ${active.name} as Production (simulated) — new deployment dpl_demo_redeploy is READY at cosmo-portfolio-re9.vercel.app. In the live app this is one click in the Vercel control panel, next to Promote and Rollback.`,
        meta: null,
      })
    }, 1100)
  }

  const latest = deployments[0]
  const shownDiffs = (m: DemoMsg): DiffFile[] | undefined => m.diffs || (m.meta?.diffs as DiffFile[] | undefined)

  const composerBox = (
    <div className="rounded-2xl border border-line/[0.08] bg-panel p-2 shadow-pop transition duration-150 focus-within:border-emerald-500/30">
      <label htmlFor="demo-chat-input" className="sr-only">Message the demo agent</label>
      <textarea
        id="demo-chat-input"
        ref={inputRef}
        className="w-full resize-none bg-transparent px-2 py-1.5 text-sm text-ink outline-none placeholder:text-inkdim"
        rows={2}
        placeholder={mode === 'general' ? 'Ask anything…' : `Tell the demo agent what to do in ${active.name}…`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }}
      />
      <div className="flex items-center gap-2 px-1 pb-0.5 pt-1">
        <ModelPicker value={model} onChange={setModel} />
        <span className="flex-1" />
        <button className="btn-primary h-9 shrink-0 !rounded-xl !px-3.5" disabled={busy || !text.trim()} onClick={() => send()} aria-label="Send message">
          <ArrowUp size={16} strokeWidth={1.75} aria-hidden="true" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </div>
    </div>
  )

  return (
    <div className="flex h-full flex-col bg-canvas md:flex-row" aria-label="AppSupervisor interactive demo">
      {/* Left sidebar — same structure as the real workspace */}
      <div className={`${tab === 'apps' ? 'block' : 'hidden'} h-full md:block md:w-60 md:shrink-0`}>
        <div className="flex h-full flex-col border-r border-line/[0.07] bg-panel">
          <div className="flex h-[52px] items-center border-b border-line/[0.07] px-3">
            <LogoLockup size={24} wordmarkClassName="truncate text-sm font-semibold tracking-[-0.03em] text-ink" />
          </div>

          <div className="space-y-0.5 p-2 pb-1">
            <button type="button" onClick={newChat} className="btn-primary mb-2 w-full !rounded-xl">
              <SquarePen size={15} strokeWidth={1.75} aria-hidden="true" />
              New Chat
            </button>
            <NavRow
              icon={<MessageSquare size={16} strokeWidth={1.75} aria-hidden="true" />}
              label="General Chat"
              active={mode === 'general'}
              onClick={() => navMode('general')}
            />
            <NavRow
              icon={<Code size={16} strokeWidth={1.75} aria-hidden="true" />}
              label="Coding Studio"
              active={mode === 'studio'}
              onClick={() => navMode('studio')}
            />
          </div>

          <div className="mx-3 my-1.5 border-t border-line/[0.07]" aria-hidden="true" />

          <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-2">
            <p className="px-2 pb-1 pt-1 text-[10px] font-medium uppercase tracking-wide text-inkdim">Tracked repositories</p>
            {projects.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => selectProject(p.id)}
                aria-current={p.id === projectId ? 'true' : undefined}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm transition duration-150 ${
                  p.id === projectId ? 'bg-line/[0.06] ring-1 ring-line/[0.07]' : 'hover:bg-line/[0.04]'
                }`}
              >
                <DemoDot project={p} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-inksoft">{p.name}</span>
                  <span className="block truncate font-mono text-[11px] text-inkdim">{p.github_repo}</span>
                </span>
                {p.last_score != null && (
                  <span className={`shrink-0 rounded-full px-1.5 py-px font-mono text-[10px] font-semibold ring-1 ${scoreClasses(p.last_score)}`} title={p.last_status || ''}>
                    {p.last_score}
                  </span>
                )}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setTab('chat')
                push({
                  id: `demo-connect-${Date.now()}`,
                  role: 'assistant',
                  source: 'demo',
                  content:
                    'Demo sandbox — these two repos are sample data baked into the page, so connecting one here is a no-op. In the live app, Connect repo tracks a real GitHub repo, and every repo your Vault token can see also auto-loads in the picker up top.',
                  meta: null,
                })
              }}
              className="mt-2 flex w-full items-center gap-2 rounded-lg border border-dashed border-line/[0.09] px-2.5 py-2 text-[13px] text-inkfaint transition duration-150 hover:border-emerald-500/40 hover:bg-line/[0.03] hover:text-ink"
            >
              Connect repo
            </button>
            <p className="px-2 pt-1.5 text-[11px] leading-relaxed text-inkdim">
              Sample repos only — nothing here touches GitHub, Vercel, Supabase, or Telegram.
            </p>
          </div>

          <div className="space-y-2 border-t border-line/[0.07] p-2.5">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Open settings"
              className="flex w-full items-center gap-2 rounded-lg border border-line/[0.07] bg-line/[0.02] px-2.5 py-2 text-[13px] font-medium text-inksoft transition duration-150 hover:bg-line/[0.04] hover:text-ink"
            >
              <Settings size={15} strokeWidth={1.75} className="shrink-0 text-inkfaint" aria-hidden="true" />
              <span className="truncate">Settings</span>
            </button>
            <div className="flex items-center gap-2">
              <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 px-1 text-[11px] text-inkfaint">
                <ShieldCheck size={13} strokeWidth={1.75} className="shrink-0 text-emerald-400" aria-hidden="true" />
                Keys encrypted at rest
              </span>
              <button
                type="button"
                onClick={onExit}
                aria-label="Exit demo"
                title="Exit demo"
                className="shrink-0 rounded-lg border border-line/[0.07] bg-line/[0.02] p-2 text-inkfaint transition duration-150 hover:bg-line/[0.04] hover:text-ink"
              >
                <LogOut size={15} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Center: top bar + chat */}
      <main className={`${tab === 'chat' ? 'flex' : 'hidden'} min-h-0 min-w-0 flex-1 flex-col md:flex`}>
        <header className="flex h-[52px] shrink-0 items-center gap-2 border-b border-line/[0.07] bg-panel/80 px-3 backdrop-blur sm:gap-3 sm:px-4">
          <span className="shrink-0 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
            Demo mode
          </span>
          {aiState && (
            <span
              className={`hidden min-w-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold sm:inline-flex ${
                aiState === 'live'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : aiState === 'limited'
                    ? 'border-red-500/30 bg-red-500/10 text-red-300'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              }`}
              title={aiState === 'live' ? "The last reply came from the server's real AI model (read-only sandbox — no tools, no secrets)" : 'Replies are coming from the built-in demo brain'}
            >
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${aiState === 'live' ? 'bg-emerald-400' : aiState === 'limited' ? 'bg-red-400' : 'bg-amber-400'}`} aria-hidden="true" />
              <span className="max-w-[220px] truncate">{aiNote}</span>
            </span>
          )}
          <RepoPicker projects={projects} ghRepos={[]} activeId={projectId} onPick={selectProject} />
          <div className="flex min-w-0 flex-1 items-center justify-center">
            <span className="hidden truncate text-[11px] font-medium uppercase tracking-[0.08em] text-inkdim sm:block">
              {mode === 'studio' ? 'Coding Studio' : 'General Chat'}
            </span>
          </div>
          <span className="flex shrink-0 items-center gap-2">
            {mode === 'studio' && (
              <span className="segmented" role="group" aria-label="Automation mode">
                <button
                  type="button"
                  aria-pressed={automation === 'pr'}
                  onClick={() => setAutomation('pr')}
                  title="PR Mode — fixes land as a ready-to-merge PR (simulated)"
                  className={`segmented-btn !px-2.5 ${automation === 'pr' ? 'segmented-btn-active' : ''}`}
                >
                  <GitPullRequest size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span className="hidden sm:inline">PR Mode</span>
                </button>
                <button
                  type="button"
                  aria-pressed={automation === 'auto'}
                  onClick={() => setAutomation('auto')}
                  title="Auto-Merge — fixes commit straight to the default branch (simulated)"
                  className={`segmented-btn !px-2.5 ${automation === 'auto' ? 'segmented-btn-active' : ''}`}
                >
                  <GitMerge size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span className="hidden sm:inline">Auto-Merge</span>
                </button>
              </span>
            )}
            <button
              type="button"
              aria-pressed={inspectorOpen}
              aria-label="Toggle inspector panel"
              title="Toggle inspector"
              onClick={() => setInspectorOpen(!inspectorOpen)}
              className={`hidden shrink-0 rounded-lg border p-2 transition duration-150 md:inline-flex ${
                inspectorOpen ? 'border-line/[0.09] bg-line/[0.05] text-ink' : 'border-line/[0.07] text-inkfaint hover:bg-line/[0.04] hover:text-ink'
              }`}
            >
              <PanelRight size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onExit}
              aria-label="Exit demo"
              title="Exit demo"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line/[0.07] px-2.5 py-2 text-xs font-medium text-inkfaint transition duration-150 hover:bg-line/[0.04] hover:text-ink"
            >
              <LogOut size={14} strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden sm:inline">Exit demo</span>
            </button>
          </span>
        </header>

        {isEmpty ? (
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-4 py-8">
            <div className="w-full max-w-2xl">
              <h1 className="text-center text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink">What would you like to build or supervise?</h1>
              <p className="mt-2 text-center text-sm text-inkfaint">
                {mode === 'general' ? 'General Chat (demo) — no repo needed, just ask.' : `Coding Studio (demo) — simulated work in ${active.name}.`}
              </p>
              <div className="mt-5">{composerBox}</div>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {QUICK_ACTIONS[mode].map((action) => (
                  <button
                    key={action}
                    type="button"
                    disabled={busy}
                    onClick={() => send(action)}
                    className="rounded-full border border-line/[0.07] bg-line/[0.02] px-3.5 py-1.5 text-[13px] text-inkfaint transition duration-150 hover:bg-line/[0.04] hover:text-ink disabled:opacity-50"
                  >
                    {action}
                  </button>
                ))}
              </div>
              <div className="mt-8 grid gap-2 text-left sm:grid-cols-3">
                {([
                  ['💬', '1 · Just ask', 'Type anything — "wassup", "why did my build fail?", "audit my repo". The real AI answers when a Vault key is set; otherwise the built-in demo brain replies instantly.'],
                  ['🚨', '2 · Simulate a crash', 'Fire the red button below (or in the Vercel panel) to simulate a failed production deploy.'],
                  ['✅', '3 · Apply the fix', 'A Telegram-style alert proposes the exact patch — one click applies it and the deploy "rebuilds" green.'],
                ] as const).map(([icon, title, body]) => (
                  <div key={title} className="rounded-xl border border-line/[0.07] bg-line/[0.02] p-3">
                    <p className="text-xs font-semibold text-ink"><span aria-hidden="true">{icon}</span> {title}</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-inkdim">{body}</p>
                  </div>
                ))}
              </div>
              {!telegram && (
                <button
                  type="button"
                  onClick={simulateCrash}
                  className="btn-ghost mt-4 !border-red-500/30 !text-red-300 hover:!bg-red-500/[0.08]"
                >
                  <AlertTriangle size={14} strokeWidth={1.75} aria-hidden="true" />
                  Simulate Vercel Crash → Telegram Alert
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto" role="log" aria-label="Demo conversation">
              <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-6">
                {msgs.map((m) =>
                  m.role === 'alert' ? (
                    <div key={m.id} role="alert" className="animate-msg flex items-start gap-2.5 rounded-xl border border-red-500/20 bg-red-500/[0.06] px-3.5 py-2.5 text-sm text-red-200">
                      <AlertTriangle size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden="true" />
                      <span className="whitespace-pre-wrap break-words">{m.content}</span>
                    </div>
                  ) : m.role === 'user' ? (
                    <div key={m.id} className="animate-msg flex justify-end">
                      <div className="max-w-[85%] rounded-[22px] bg-line/[0.06] px-4 py-2.5 ring-1 ring-line/[0.07]">
                        <div className="whitespace-pre-wrap break-words text-sm leading-6 text-ink">{m.content}</div>
                      </div>
                    </div>
                  ) : (
                    <div key={m.id} className="animate-msg flex gap-3">
                      <AppSupervisorLogo size={26} className="mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <Markdown text={m.content} />
                        {shownDiffs(m) && <DiffViewer files={shownDiffs(m)!} />}
                        <div className="mt-2 text-[11px] font-medium uppercase tracking-wide text-inkdim">
                          {m.via === 'ai' ? 'Live AI · read-only sandbox' : m.via === 'local' ? 'Sandbox reply · built-in demo brain' : `Demo agent · ${m.source}`}
                        </div>
                      </div>
                    </div>
                  ),
                )}

                {pendingFix && mode === 'studio' && (
                  <div className="animate-msg flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3.5 py-2.5 text-sm text-amber-100">
                    <span>A proposed fix is waiting (simulated — nothing real is committed).</span>
                    <button type="button" className="btn-primary !px-3 !py-1.5 text-xs" onClick={applyFix}>
                      {automation === 'pr' ? 'Apply fix — open PR (1-click)' : 'Apply fix — commit to main (1-click)'}
                    </button>
                  </div>
                )}

                {busy && (
                  <div className="animate-msg flex items-center gap-3" aria-live="polite">
                    <AppSupervisorLogo size={26} />
                    <span className="flex gap-1" aria-hidden="true">
                      <span className="typing-dot h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      <span className="typing-dot h-1.5 w-1.5 rounded-full bg-emerald-400" style={{ animationDelay: '0.15s' }} />
                      <span className="typing-dot h-1.5 w-1.5 rounded-full bg-emerald-400" style={{ animationDelay: '0.3s' }} />
                    </span>
                    <span className="text-sm text-inkdim">{mode === 'general' ? 'Thinking…' : 'Agent working…'}</span>
                  </div>
                )}
                <div ref={end} />
              </div>
            </div>
            <div className="px-3 pb-3 pt-1 sm:px-4 sm:pb-4">
              <div className="mx-auto w-full max-w-3xl">{composerBox}</div>
            </div>
          </>
        )}
      </main>

      {/* Right panel: Vercel control panel + audit + simulated Telegram */}
      <div className={`${tab === 'health' ? 'block' : 'hidden'} ${inspectorOpen ? 'md:block' : 'md:hidden'} h-full w-full shrink-0 overflow-y-auto border-l border-line/[0.07] bg-panel md:w-[300px]`}>
        <div className="space-y-3 p-3 text-sm">
          <section className="card space-y-2" aria-label="Demo Vercel control panel">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-ink">Vercel control panel</h2>
              <span className="rounded-full border border-cyan-500/25 bg-cyan-500/10 px-2 py-px text-[10px] font-semibold uppercase tracking-wide text-cyan-300">Simulated</span>
            </div>
            <p className="break-words font-mono text-[11px] text-inkdim">{active.name} · {active.live_url}</p>
            <ul className="space-y-1.5 font-mono text-[11px]">
              {deployments.map((d) => (
                <li key={d.id} className="rounded-lg border border-line/[0.05] bg-line/[0.015] px-2.5 py-1.5 transition duration-150 hover:bg-line/[0.04]">
                  <span className={d.state === 'ERROR' ? 'font-semibold text-red-300' : d.state === 'READY' ? 'font-semibold text-emerald-300' : 'font-semibold text-amber-300'}>
                    {d.state}
                  </span>{' '}
                  <span className="text-inksoft">{d.url}</span>
                  {d.commit && <span className="block truncate text-inkdim">{d.commit}</span>}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" className="btn-primary !px-2.5 !py-1.5 text-xs" disabled={redeploying} onClick={redeploy}>
                <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />
                {redeploying ? 'Redeploying…' : 'Redeploy'}
              </button>
              <button type="button" className="btn-ghost !px-2.5 !py-1.5 text-xs" onClick={() => setShowLogs((v) => !v)}>
                <ScrollText size={14} strokeWidth={1.75} aria-hidden="true" />
                {showLogs ? 'Hide logs' : 'Build / error logs'}
              </button>
            </div>
            <button
              type="button"
              className="btn-ghost w-full !border-red-500/30 !text-red-300 hover:!bg-red-500/[0.08] disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!!telegram}
              onClick={simulateCrash}
              title="Fire a simulated Vercel deployment.error webhook"
            >
              <AlertTriangle size={14} strokeWidth={1.75} aria-hidden="true" />
              Simulate Vercel Crash → Telegram Alert
            </button>
            {showLogs && (
              <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line/[0.07] bg-black/50 p-2.5 font-mono text-[11px] leading-relaxed text-inksoft">
                {DEMO_BUILD_LOGS}
              </pre>
            )}
            <p className="text-[11px] text-inkdim">
              Latest: <span className="font-mono text-inkfaint">{latest?.id} · {latest?.state}</span>. In the live app these buttons call the real Vercel API.
            </p>
          </section>

          <section className="card space-y-2" aria-label="Demo audit">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-ink">Health &amp; security audit</h2>
              <button type="button" className="btn-ghost !px-2.5 !py-1.5 text-xs" onClick={() => setAuditRun(true)}>
                <Activity size={14} strokeWidth={1.75} aria-hidden="true" />
                Run audit
              </button>
            </div>
            {auditRun ? (
              <div>
                <div className="text-2xl font-bold text-amber-400">
                  {DEMO_AUDIT.score}<span className="text-sm font-medium text-inkdim">/100</span>{' '}
                  <span className="text-xs capitalize text-inkfaint">{DEMO_AUDIT.status}</span>
                </div>
                <ul className="mt-1.5 space-y-1.5 text-xs">
                  {DEMO_AUDIT.findings.map((f) => (
                    <li key={f.id} className="flex items-start gap-2">
                      <span className="mt-px shrink-0 rounded-full bg-red-600/15 px-1.5 py-px text-[10px] font-semibold uppercase text-red-300 ring-1 ring-red-700/50">
                        {f.severity}
                      </span>
                      <span className="min-w-0 flex-1 text-inksoft">
                        {f.message} <span className="text-inkdim">(-{f.penalty})</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-xs text-inkdim">Sample score for {active.name}: {active.last_score}/100 ({active.last_status}). Run the audit to see the simulated findings.</p>
            )}
          </section>

          {telegram && (
            <section className="animate-pop rounded-2xl border border-line/[0.08] bg-panel p-3 shadow-pop" aria-label="Simulated Telegram crash alert">
              <div className="mb-2 flex items-center gap-2">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-sky-600 text-white" aria-hidden="true"><Send size={14} strokeWidth={1.75} /></span>
                <div>
                  <div className="text-xs font-semibold text-ink">AppSupervisor bot</div>
                  <div className="text-[10px] text-inkdim">Telegram · simulated — no real message sent</div>
                </div>
              </div>
              <div className="whitespace-pre-wrap break-words rounded-xl rounded-tl-sm bg-line/[0.05] px-3 py-2 text-xs leading-relaxed text-ink ring-1 ring-line/[0.06]">
                {`Crash report: cosmo-portfolio — Vercel deployment failed
Deployment: dpl_demo_crash

Likely cause: Hero.tsx reads props.tagline, but HeroProps does not declare it — tsc fails with TS2339 and the build exits with code 1.

Log tail:
src/components/Hero.tsx(14,21): error TS2339: Property 'tagline' does not exist on type 'HeroProps'. …`}
              </div>
              {telegram.applied || fixApplied ? (
                <p className="mt-2 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.08] px-2 py-1.5 text-xs text-emerald-200">
                  <span className="inline-flex items-center gap-1.5"><Check size={13} strokeWidth={1.75} aria-hidden="true" /> Fix applied{automation === 'pr' ? ' — PR #42 is ready to merge' : ' — committed to main'}. Vercel is rebuilding.</span>
                </p>
              ) : (
                <div className="mt-2 flex gap-1.5">
                  <button type="button" className="btn-primary !px-2.5 !py-1.5 text-xs" onClick={applyFix}>
                    <Check size={14} strokeWidth={1.75} aria-hidden="true" />
                    Apply fix
                  </button>
                  <button
                    type="button"
                    className="btn-ghost !px-2.5 !py-1 text-xs"
                    onClick={() => {
                      setTelegram({ applied: false })
                      setPendingFix(false)
                      push({ id: `demo-discard-${Date.now()}`, role: 'assistant', source: 'demo-agent', content: 'Fix discarded — the proposed patch stays uncommitted, exactly like the real 1-click approval flow.', meta: null })
                    }}
                  >
                    Discard
                  </button>
                </div>
              )}
            </section>
          )}

          <section className="card text-xs leading-relaxed text-inkdim" aria-label="Demo notes">
            <p>
              Simulated repos — the chat brain is strictly read-only: it can&apos;t touch real GitHub/Vercel
              and never sees any API keys. Press “Simulate Vercel Crash → Telegram Alert” above to watch the
              self-healing crash flow, then apply the fix in one click.
            </p>
            <button type="button" className="btn-ghost mt-2 w-full md:hidden" onClick={onExit}>
              <LogOut size={14} strokeWidth={1.75} aria-hidden="true" />
              Exit demo
            </button>
          </section>
        </div>
      </div>

      <nav className="grid grid-cols-3 border-t border-line/[0.07] bg-panel/95 text-[11px] backdrop-blur md:hidden" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }} aria-label="Main">
        {([
          ['apps', 'Apps', FolderOpen],
          ['chat', 'Chat', MessageSquare],
          ['health', 'Health', Activity],
        ] as const).map(([t, label, Icon]) => (
          <button key={t} onClick={() => setTab(t)} aria-pressed={tab === t} aria-label={`Show ${label}`} className={`flex flex-col items-center gap-0.5 border-t-2 py-2.5 transition duration-150 ${tab === t ? 'border-emerald-500 text-emerald-300' : 'border-transparent text-inkdim hover:text-inksoft'}`}>
            <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
            {label}
          </button>
        ))}
      </nav>

      {settingsOpen && (
        <SettingsModal
          onClose={() => setSettingsOpen(false)}
          theme={theme}
          onThemeChange={onThemeChange}
          installEvt={null}
          onInstall={() => { /* demo sandbox: no PWA prompt */ }}
          installed={false}
        />
      )}
    </div>
  )
}
