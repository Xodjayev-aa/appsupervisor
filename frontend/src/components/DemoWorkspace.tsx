import { useEffect, useRef, useState } from 'react'
import type { ChatMsg, DiffFile, Project } from '../types'
import { Activity, AlertTriangle, ArrowUp, Check, Code, Columns2, LogOut, MessageSquare, RotateCcw, ScrollText, Send } from 'lucide-react'
import AppSupervisorLogo, { LogoLockup } from './AppSupervisorLogo'
import DiffViewer from './DiffViewer'
import {
  DEMO_ARENA_A,
  DEMO_ARENA_B,
  DEMO_AUDIT,
  DEMO_BUILD_LOGS,
  DEMO_DEPLOYMENTS,
  DEMO_PROJECTS,
  demoReply,
} from '../lib/demo'

type Mode = 'general' | 'studio'
type Automation = 'pr' | 'auto'

interface DemoMsg extends ChatMsg {
  diffs?: DiffFile[]
}

const DEMO_EXAMPLES: Record<Mode, string[]> = {
  general: [
    'How would you design a 24-hour status digest for my apps?',
    'Why does my Vercel build keep failing?',
    'Brainstorm a pitch for my hackathon project',
  ],
  studio: [
    'Why did my latest Vercel build fail? Propose a fix',
    'Add a dark-mode hero section',
    'Run an audit and tell me what to fix',
  ],
}

function scoreClasses(score: number) {
  if (score >= 80) return 'bg-emerald-600/15 text-emerald-300 ring-emerald-700/50'
  if (score >= 50) return 'bg-amber-600/15 text-amber-300 ring-amber-700/50'
  return 'bg-red-600/15 text-red-300 ring-red-700/50'
}

/**
 * 1-click Judge Demo: a fully simulated AppSupervisor workspace (sample repos, a failed
 * Vercel build with real-looking logs, an audit score, and canned-smart chat) that runs
 * entirely in the browser. No token, no Supabase, no GitHub/Vercel/Telegram calls.
 */
export default function DemoWorkspace({ onExit }: { onExit: () => void }) {
  const [mode, setMode] = useState<Mode>('studio')
  const [projectId, setProjectId] = useState(DEMO_PROJECTS[0].id)
  const [automation, setAutomation] = useState<Automation>('pr')
  const projects: Project[] = DEMO_PROJECTS
  const active = projects.find((p) => p.id === projectId) || projects[0]

  const [msgs, setMsgs] = useState<DemoMsg[]>([
    {
      id: 'demo-welcome',
      role: 'assistant',
      source: 'demo',
      content:
        'Judge Demo sandbox — everything here is simulated locally, no API keys needed.\n\n• Coding Studio (default): cosmo-portfolio is loaded with a FAILED Vercel build (dpl_x8f2k1). Ask why it failed, or hit "Simulate Vercel crash" in the right panel to watch the instant Telegram crash alert → 1-click fix flow.\n• General Chat: plain brainstorming assistant with an Arena side-by-side compare.\n• Try "Add a dark-mode hero section" to see a visual diff.',
      meta: null,
    },
  ])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [arenaMode, setArenaMode] = useState(false)
  const [arena, setArena] = useState<{ prompt: string; a: string; b: string } | null>(null)
  const [pendingFix, setPendingFix] = useState(false)
  const [fixApplied, setFixApplied] = useState(false)
  const [deployments, setDeployments] = useState(DEMO_DEPLOYMENTS)
  const [showLogs, setShowLogs] = useState(false)
  const [audit, setAudit] = useState(false)
  const [telegram, setTelegram] = useState<null | { applied: boolean }>(null)
  const [redeploying, setRedeploying] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [msgs.length, busy, arena])
  useEffect(() => { if (mode === 'studio') setArenaMode(false) }, [mode])

  const push = (m: DemoMsg) => setMsgs((prev) => [...prev, m])

  const applyFix = () => {
    setPendingFix(false)
    setFixApplied(true)
    setTelegram((t) => (t ? { applied: true } : t))
    setDeployments((deps) =>
      deps.map((d, i) => (i === 0 ? { ...d, state: 'BUILDING', commit: 'fix: add react dependency (AppSupervisor)' } : d)),
    )
    push({
      id: `demo-${Date.now()}`,
      role: 'assistant',
      source: 'demo-agent',
      content:
        automation === 'pr'
          ? 'Fix applied on branch appsupervisor/fix-add-react-dependency — PR #42 opened and ready to merge: github.com/judge-demo/cosmo-portfolio/pull/42\n\nMerging triggers a Vercel rebuild automatically. The deployment in the right panel is now BUILDING with the fix.'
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
    push({
      id: `demo-crash-${Date.now()}`,
      role: 'alert',
      source: 'vercel-webhook',
      content: 'Vercel deployment.error received for cosmo-portfolio (dpl_demo_crash). AppSupervisor pulled the build logs and ran root-cause triage — see the Telegram card in the right panel.',
      meta: null,
    })
  }

  const send = () => {
    const m = text.trim()
    if (!m || busy) return
    setText('')
    setBusy(true)
    push({ id: `demo-u-${Date.now()}`, role: 'user', source: 'demo', content: m, meta: null })
    window.setTimeout(() => {
      if (arenaMode && mode === 'general') {
        setArena({ prompt: m, a: DEMO_ARENA_A.content, b: DEMO_ARENA_B.content })
      } else {
        const reply = demoReply(m, mode, active.name)
        push({
          id: `demo-a-${Date.now()}`,
          role: 'assistant',
          source: mode === 'general' ? 'demo-general' : 'demo-agent',
          content: reply.content,
          diffs: reply.diffs,
          meta: reply.diffs ? { diffs: reply.diffs } : null,
        })
        if (reply.proposeFix) setPendingFix(true)
      }
      setBusy(false)
      inputRef.current?.focus()
    }, 750)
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

  return (
    <div className="flex h-full flex-col md:flex-row" aria-label="AppSupervisor interactive demo">
      {/* Sidebar: sample repos */}
      <div className="hidden h-full w-60 shrink-0 md:block">
        <div className="flex h-full flex-col border-r border-white/[0.07] bg-[#0c0c0f]">
          <div className="flex h-[52px] items-center gap-2 border-b border-white/[0.07] px-3">
            <LogoLockup size={24} wordmarkClassName="truncate text-sm font-semibold tracking-[-0.03em] text-zinc-50" />
            <span className="ml-auto rounded-full border border-cyan-500/25 bg-cyan-500/10 px-2 py-px text-[10px] font-semibold uppercase tracking-wide text-cyan-300">
              Demo
            </span>
          </div>
          <div className="flex-1 space-y-1 overflow-y-auto p-2">
            <p className="px-2 pb-1 text-[11px] leading-relaxed text-zinc-500">
              Sample student repos. Nothing here touches GitHub, Vercel, Supabase, or Telegram.
            </p>
            {projects.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setProjectId(p.id)}
                aria-current={p.id === projectId ? 'true' : undefined}
                className={`block w-full rounded-lg px-2.5 py-2 text-left text-sm transition duration-150 ${p.id === projectId ? 'bg-white/[0.06] ring-1 ring-white/[0.07]' : 'hover:bg-white/[0.04]'}`}
              >
                <span className="flex items-center gap-2">
                  <span className="font-medium">{p.name}</span>
                  {p.last_score != null && (
                    <span className={`rounded-full px-1.5 py-px text-[10px] font-semibold ring-1 ${scoreClasses(p.last_score)}`}>{p.last_score}</span>
                  )}
                </span>
                <span className="block truncate font-mono text-[11px] text-zinc-500">{p.github_repo}</span>
                <span className="block text-[11px] text-zinc-500">{p.last_status}</span>
              </button>
            ))}
          </div>
          <div className="border-t border-white/[0.07] p-2.5">
            <button
              type="button"
              onClick={onExit}
              className="btn-ghost w-full !justify-start !px-2.5 text-[13px]"
            >
              <LogOut size={15} strokeWidth={1.75} aria-hidden="true" />
              Exit demo (back to sign-in)
            </button>
          </div>
        </div>
      </div>

      {/* Center: mode switcher + chat */}
      <main className="flex min-h-0 flex-1 flex-col">
        <header className="flex h-[52px] shrink-0 items-center gap-3 border-b border-white/[0.07] bg-[#0c0c0f]/80 px-3 backdrop-blur sm:px-4">
          <span className="hidden shrink-0 md:inline-flex">
            <LogoLockup size={26} />
          </span>
          <span className="shrink-0 md:hidden">
            <AppSupervisorLogo size={26} />
          </span>
          <span className="hidden shrink-0 rounded-full border border-cyan-500/25 bg-cyan-500/10 px-2 py-px text-[10px] font-semibold uppercase tracking-wide text-cyan-300 sm:inline-block">
            Judge demo
          </span>
          <div className="flex flex-1 items-center justify-center">
            <span className="segmented" role="tablist" aria-label="Workspace mode">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'general'}
                onClick={() => setMode('general')}
                className={`segmented-btn ${mode === 'general' ? 'segmented-btn-active' : ''}`}
              >
                <MessageSquare size={14} strokeWidth={1.75} aria-hidden="true" />
                <span className="hidden sm:inline">General Chat</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'studio'}
                onClick={() => setMode('studio')}
                className={`segmented-btn ${mode === 'studio' ? 'segmented-btn-active' : ''}`}
              >
                <Code size={14} strokeWidth={1.75} aria-hidden="true" />
                <span className="hidden sm:inline">Coding Studio</span>
              </button>
            </span>
          </div>
          <button
            type="button"
            onClick={onExit}
            aria-label="Exit demo"
            title="Exit demo"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.07] px-2.5 py-2 text-xs text-zinc-400 transition duration-150 hover:bg-white/[0.04] hover:text-zinc-100"
          >
            <LogOut size={14} strokeWidth={1.75} aria-hidden="true" />
            <span className="hidden sm:inline">Exit demo</span>
          </button>
        </header>

        {mode === 'studio' ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.07] bg-[#0c0c0f]/60 px-4 py-2 text-xs">
            <label className="text-zinc-400" htmlFor="demo-repo">Repo</label>
            <select
              id="demo-repo"
              className="rounded-lg border border-white/[0.07] bg-white/[0.02] px-2 py-1.5 font-mono text-zinc-200 transition duration-150 hover:bg-white/[0.04]"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.github_repo}</option>
              ))}
            </select>
            <span className="ml-2 text-zinc-400">Automation</span>
            <div className="segmented" aria-label="Automation mode" role="group">
              <button
                type="button"
                aria-pressed={automation === 'pr'}
                onClick={() => setAutomation('pr')}
                className={`segmented-btn !h-6 !px-2.5 ${automation === 'pr' ? 'segmented-btn-active' : ''}`}
              >
                PR Mode
              </button>
              <button
                type="button"
                aria-pressed={automation === 'auto'}
                onClick={() => setAutomation('auto')}
                className={`segmented-btn !h-6 !px-2.5 ${automation === 'auto' ? 'segmented-btn-active' : ''}`}
              >
                Auto-Merge
              </button>
            </div>
            <span className="text-zinc-600">
              {automation === 'pr' ? 'fixes land as a ready-to-merge PR' : 'fixes commit straight to the default branch'}
            </span>
          </div>
        ) : (
          <div className="border-b border-white/[0.07] bg-[#0c0c0f]/60 px-4 py-2 text-xs text-zinc-500">
            General Chat — no repo required. Brainstorm, plan, ask anything. Turn on <span className="text-zinc-300">Arena</span> to compare two models side-by-side.
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto" role="log" aria-label="Demo conversation">
          <div className="mx-auto w-full max-w-3xl space-y-4 p-4">
            {msgs.map((m) =>
              m.role === 'alert' ? (
                <div key={m.id} role="alert" className="animate-msg flex items-start gap-2.5 rounded-xl border border-red-500/20 bg-red-500/[0.06] px-3.5 py-2.5 text-sm text-red-200">
                  <AlertTriangle size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span className="whitespace-pre-wrap break-words">{m.content}</span>
                </div>
              ) : m.role === 'user' ? (
                <div key={m.id} className="animate-msg flex justify-end">
                  <div className="max-w-[85%] rounded-[22px] bg-white/[0.06] px-4 py-2.5 ring-1 ring-white/[0.07]">
                    <div className="whitespace-pre-wrap break-words text-sm leading-6 text-zinc-100">{m.content}</div>
                  </div>
                </div>
              ) : (
                <div key={m.id} className="animate-msg flex gap-3">
                  <AppSupervisorLogo size={26} className="mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="whitespace-pre-wrap break-words text-sm leading-6 text-zinc-200">{m.content}</div>
                    {shownDiffs(m) && <DiffViewer files={shownDiffs(m)!} />}
                    <div className="mt-2 text-[11px] font-medium uppercase tracking-wide text-zinc-600">
                      Demo agent · {m.source}
                    </div>
                  </div>
                </div>
              ),
            )}

            {arena && (
              <section aria-label="Demo arena compare" className="animate-msg space-y-2">
                <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">Arena compare (demo) — pick a winner in the live app to save it as your coder model</p>
                <div className="grid gap-3 md:grid-cols-2">
                  {(
                    [
                      ['A', 'gemini-2.5-flash', arena.a],
                      ['B', 'qwen/qwen-2.5-coder-32b-instruct:free', arena.b],
                    ] as const
                  ).map(([label, model, reply]) => (
                    <div key={label} className="rounded-2xl border border-white/[0.07] bg-[#0c0c0f] p-4 text-sm shadow-sm">
                      <div className="mb-1.5 font-mono text-xs text-zinc-400">{label} · {model}</div>
                      <div className="whitespace-pre-wrap break-words">{reply}</div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {pendingFix && mode === 'studio' && (
              <div className="animate-msg rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3.5 py-2.5 text-sm text-amber-100">
                A proposed fix is waiting (simulated — nothing real is committed).
                <button type="button" className="btn-primary ml-3" onClick={applyFix}>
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
                <span className="text-sm text-zinc-500">{arenaMode && mode === 'general' ? 'Running both models…' : mode === 'general' ? 'Thinking…' : 'Agent working…'}</span>
              </div>
            )}
            <div ref={end} />
          </div>
        </div>

        <div className="px-3 pb-3 pt-1 sm:px-4 sm:pb-4">
          <div className="mx-auto flex w-full max-w-3xl flex-wrap items-end gap-2 rounded-2xl border border-white/[0.08] bg-[#0c0c0f] p-2 shadow-pop transition duration-150 focus-within:border-emerald-500/30">
            <div className="flex w-full gap-1.5 sm:w-auto sm:flex-1">
              {DEMO_EXAMPLES[mode].map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => { setText(ex); inputRef.current?.focus() }}
                  className="min-w-0 flex-1 truncate rounded-lg border border-zinc-800 bg-zinc-900/60 px-2 py-1 text-left text-[11px] text-zinc-400 transition hover:border-emerald-700 hover:text-zinc-200 sm:flex-none"
                  title={ex}
                >
                  {ex}
                </button>
              ))}
            </div>
            <label htmlFor="demo-chat-input" className="sr-only">Message the demo agent</label>
            <textarea
              id="demo-chat-input"
              ref={inputRef}
              className="min-w-0 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm text-zinc-100 outline-none placeholder:text-zinc-600"
              rows={2}
              placeholder={mode === 'general' ? 'Ask anything — brainstorm, plan, debug…' : `Tell the demo agent what to do in ${active.name}…`}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }}
            />
            {mode === 'general' && (
              <button
                type="button"
                aria-pressed={arenaMode}
                aria-label="Arena compare mode"
                onClick={() => setArenaMode(!arenaMode)}
                className={`mb-0.5 inline-flex shrink-0 items-center gap-1.5 self-center rounded-full border px-2.5 py-1.5 text-xs transition duration-150 ${arenaMode ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-white/[0.07] text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100'}`}
              >
                <Columns2 size={14} strokeWidth={1.75} aria-hidden="true" />
                Arena
              </button>
            )}
            <button type="button" className="btn-primary mb-0.5 h-9 shrink-0 !rounded-xl !px-3.5" disabled={busy || !text.trim()} onClick={send} aria-label="Send message">
              <ArrowUp size={16} strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden sm:inline">{arenaMode && mode === 'general' ? 'Compare' : 'Send'}</span>
            </button>
          </div>
        </div>
      </main>

      {/* Right panel: Vercel control panel + audit + simulated Telegram */}
      <div className="max-h-[52dvh] w-full shrink-0 overflow-y-auto border-t border-white/[0.07] bg-[#0c0c0f] md:h-full md:max-h-none md:w-[300px] md:border-l md:border-t-0">
        <div className="space-y-3 p-3 text-sm">
          {mode === 'studio' ? (
            <section className="card space-y-2" aria-label="Demo Vercel control panel">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">Vercel control panel</h2>
                <span className="rounded-full border border-cyan-500/25 bg-cyan-500/10 px-2 py-px text-[10px] font-semibold uppercase tracking-wide text-cyan-300">Simulated</span>
              </div>
              <p className="break-words font-mono text-[11px] text-zinc-500">{active.name} · {active.live_url}</p>
              <ul className="space-y-1.5 font-mono text-[11px]">
                {deployments.map((d) => (
                  <li key={d.id} className="rounded-lg border border-white/[0.05] bg-white/[0.015] px-2.5 py-1.5 transition duration-150 hover:bg-white/[0.04]">
                    <span className={d.state === 'ERROR' ? 'font-semibold text-red-300' : d.state === 'READY' ? 'font-semibold text-emerald-300' : 'font-semibold text-amber-300'}>
                      {d.state}
                    </span>{' '}
                    <span className="text-zinc-300">{d.url}</span>
                    {d.commit && <span className="block truncate text-zinc-500">{d.commit}</span>}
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
                <button
                  type="button"
                  className="btn-ghost !px-2.5 !py-1.5 text-xs !border-red-500/30 !text-red-300 hover:!bg-red-500/[0.08]"
                  disabled={!!telegram}
                  onClick={simulateCrash}
                  title="Fire a simulated Vercel deployment.error webhook"
                >
                  <AlertTriangle size={14} strokeWidth={1.75} aria-hidden="true" />
                  Simulate Vercel crash
                </button>
              </div>
              {showLogs && (
                <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-white/[0.07] bg-black/50 p-2.5 font-mono text-[11px] leading-relaxed text-zinc-300">
                  {DEMO_BUILD_LOGS}
                </pre>
              )}
              <p className="text-[11px] text-zinc-600">
                Latest: <span className="font-mono text-zinc-400">{latest?.id} · {latest?.state}</span>. In the live app these buttons call the real Vercel API.
              </p>
            </section>
          ) : (
            <section className="card text-xs leading-relaxed text-zinc-400" aria-label="About general chat demo">
              <h2 className="mb-1 text-sm font-semibold text-zinc-200">General Chat</h2>
              No repo, no tools — just a fast assistant ({'gemini-2.5-flash'} in the live presets). Flip to{' '}
              <button type="button" className="text-emerald-400 underline" onClick={() => setMode('studio')}>Coding Studio</button>{' '}
              to load a repo, its file tree, and the Vercel panel.
            </section>
          )}

          <section className="card space-y-2" aria-label="Demo audit">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Health &amp; security audit</h2>
              <button type="button" className="btn-ghost !px-2.5 !py-1.5 text-xs" onClick={() => setAudit(true)}>
                <Activity size={14} strokeWidth={1.75} aria-hidden="true" />
                Run audit
              </button>
            </div>
            {audit ? (
              <div>
                <div className="text-2xl font-bold text-amber-400">
                  {DEMO_AUDIT.score}<span className="text-sm font-medium text-zinc-500">/100</span>{' '}
                  <span className="text-xs capitalize text-zinc-400">{DEMO_AUDIT.status}</span>
                </div>
                <ul className="mt-1.5 space-y-1.5 text-xs">
                  {DEMO_AUDIT.findings.map((f) => (
                    <li key={f.id} className="flex items-start gap-2">
                      <span className="mt-px shrink-0 rounded-full bg-red-600/15 px-1.5 py-px text-[10px] font-semibold uppercase text-red-300 ring-1 ring-red-700/50">
                        {f.severity}
                      </span>
                      <span className="min-w-0 flex-1 text-zinc-300">
                        {f.message} <span className="text-zinc-500">(-{f.penalty})</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-xs text-zinc-500">Sample score for {active.name}: {active.last_score}/100 ({active.last_status}). Run the audit to see the simulated findings.</p>
            )}
          </section>

          {telegram && (
            <section className="animate-pop rounded-2xl border border-white/[0.08] bg-[#0c0c0f] p-3 shadow-pop" aria-label="Simulated Telegram crash alert">
              <div className="mb-2 flex items-center gap-2">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-sky-600" aria-hidden="true"><Send size={14} strokeWidth={1.75} /></span>
                <div>
                  <div className="text-xs font-semibold">AppSupervisor bot</div>
                  <div className="text-[10px] text-zinc-500">Telegram · simulated — no real message sent</div>
                </div>
              </div>
              <div className="whitespace-pre-wrap break-words rounded-xl rounded-tl-sm bg-white/[0.05] px-3 py-2 text-xs leading-relaxed text-zinc-100 ring-1 ring-white/[0.06]">
                {`Crash report: cosmo-portfolio — Vercel deployment failed
Deployment: dpl_demo_crash

Likely cause: package.json is missing the "react" dependency, so Vite fails during transform and the build exits with code 1.

Log tail:
Error: Cannot find module 'react' …`}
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

          <section className="card text-xs leading-relaxed text-zinc-500" aria-label="Demo notes">
            <p>
              Exit anytime with “Exit demo”{/* */}
              {telegram ? ' — the crash card above is what a real deployment.error sends to Telegram instantly.' : ' — then press “Simulate Vercel crash” to see the instant Telegram alert + propose-fix flow.'}
            </p>
            <button type="button" className="btn-ghost mt-2 w-full md:hidden" onClick={onExit}>
              <LogOut size={14} strokeWidth={1.75} aria-hidden="true" />
              Exit demo
            </button>
          </section>
        </div>
      </div>
    </div>
  )
}
