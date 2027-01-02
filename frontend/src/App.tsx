import { useCallback, useEffect, useRef, useState } from 'react'
import { api, clearToken, getToken } from './api'
import type { AutomationMode, ChatMsg, GithubRepo, Project, WorkspaceMode } from './types'
import Sidebar from './components/Sidebar'
import Chat from './components/Chat'
import Inspector from './components/Inspector'
import VaultModal from './components/VaultModal'
import Login from './components/Login'
import { Activity, Code, Columns2, FolderOpen, GitMerge, GitPullRequest, Lock, MessageSquare, PanelRight, X } from 'lucide-react'
import AppSupervisorLogo, { LogoLockup } from './components/AppSupervisorLogo'
import DemoWorkspace from './components/DemoWorkspace'

export default function App() {
  const [authed, setAuthed] = useState(!!getToken())
  const [projects, setProjects] = useState<Project[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [msgs, setMsgs] = useState<ChatMsg[]>([])
  const [vault, setVault] = useState(false)
  const [loadErr, setLoadErr] = useState('')
  const [tab, setTab] = useState<'apps' | 'chat' | 'health'>('chat')
  const [arenaMode, setArenaMode] = useState(false)
  const [inspectorOpen, setInspectorOpen] = useState(true)
  const lock = () => { clearToken(); setAuthed(false) }
  // Dual-mode workspace + per-project automation mode + judge demo (client-only sandbox).
  const [demo, setDemo] = useState(() => localStorage.getItem('appsupervisor.demo') === '1')
  const [mode, setMode] = useState<WorkspaceMode>(() =>
    localStorage.getItem('appsupervisor.mode') === 'general' ? 'general' : 'studio')
  const [automationModes, setAutomationModes] = useState<Record<string, AutomationMode>>({})
  const [ghRepos, setGhRepos] = useState<GithubRepo[]>([])
  const [ghErr, setGhErr] = useState('')
  const modePersistedFor = useRef<Set<string>>(new Set())

  const switchMode = (m: WorkspaceMode) => {
    setMode(m)
    localStorage.setItem('appsupervisor.mode', m)
  }
  const startDemo = () => {
    localStorage.setItem('appsupervisor.demo', '1')
    setDemo(true)
  }
  const exitDemo = () => {
    localStorage.removeItem('appsupervisor.demo')
    setDemo(false)
    setAuthed(false)
  }

  useEffect(() => { const h = () => setAuthed(false); window.addEventListener('unauthorized', h); return () => window.removeEventListener('unauthorized', h) }, [])

  // PWA install prompt (Android/Chrome): offer "Install" instead of hunting the browser menu.
  const [installEvt, setInstallEvt] = useState<any>(null)
  const [installDismissed, setInstallDismissed] = useState(false)
  useEffect(() => {
    const onPrompt = (e: any) => { e.preventDefault(); setInstallEvt(e) }
    const onInstalled = () => setInstallEvt(null)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled) }
  }, [])
  const installApp = async () => {
    if (!installEvt) return
    installEvt.prompt()
    await installEvt.userChoice
    setInstallEvt(null)
  }

  const refresh = useCallback(async () => {
    try {
      const [s, h] = await Promise.all([api.state(), api.history()])
      setProjects(s.projects); setActiveId(s.active_project_id); setPending(s.pending_fix); setMsgs(h); setAutomationModes(s.automation_modes || {}); setLoadErr('')
    } catch (e: any) { setLoadErr(e?.message || 'Failed to load') }
  }, [])

  // Coding Studio: auto-load the token's GitHub repos (no manual URL pasting).
  useEffect(() => {
    if (!authed || demo || mode !== 'studio') return
    let live = true
    api.githubRepos()
      .then((repos) => { if (live) { setGhRepos(repos); setGhErr('') } })
      .catch((e: any) => { if (live) setGhErr(e?.message || '') })
    return () => { live = false }
  }, [authed, demo, mode])

  // Default every repo to PR Mode once (persisted server-side so the agent delivers PRs).
  useEffect(() => {
    if (!authed || demo || mode !== 'studio' || !activeId) return
    if (automationModes[activeId] || modePersistedFor.current.has(activeId)) return
    modePersistedFor.current.add(activeId)
    api.setAutomationMode(activeId, 'pr')
      .then(() => setAutomationModes((m) => ({ ...m, [activeId]: 'pr' })))
      .catch(() => { /* non-owner session: local default 'pr' still applies in the UI */ })
  }, [authed, demo, mode, activeId, automationModes])

  // Telegram <-> Web sync: poll shared Supabase state
  useEffect(() => {
    if (!authed) return
    refresh()
    const t = setInterval(() => { if (!document.hidden) refresh() }, 8000)
    return () => clearInterval(t)
  }, [authed, refresh])

  if (demo) return <DemoWorkspace onExit={exitDemo} />
  if (!authed) return <Login onDone={() => setAuthed(true)} onDemo={startDemo} />
  const active = projects.find((p) => p.id === activeId)
  const select = async (id: string) => { setActiveId(id); try { await api.setActive(id) } catch (e: any) { setLoadErr(e.message) } setTab('chat'); refresh() }

  const activeAutomation: AutomationMode = (activeId && automationModes[activeId]) || 'pr'
  const setAutomation = async (m: AutomationMode) => {
    if (!activeId) return
    setAutomationModes((prev) => ({ ...prev, [activeId]: m }))
    try { await api.setAutomationMode(activeId, m) } catch (e: any) { setLoadErr(e.message) }
  }
  const pickRepo = async (value: string) => {
    if (!value) return
    if (!value.startsWith('gh:')) { select(value); return }
    // A GitHub repo that isn't tracked yet: register it as a project, then make it active.
    const full = value.slice(3)
    const repo = ghRepos.find((r) => r.full_name === full)
    try {
      const row = await api.addProject({
        name: (repo?.name || full.split('/').pop() || full).trim(),
        github_repo: full,
        vercel_project: repo?.name || null,
      })
      setActiveId(row.id); refresh()
    } catch (e: any) { setLoadErr(e.message) }
  }

  return (
    <div className="flex h-full flex-col bg-[#09090b] md:flex-row">
      <div className={`${tab === 'apps' ? 'block' : 'hidden'} h-full md:block md:w-60 md:shrink-0`}>
        <Sidebar projects={projects} activeId={activeId} onSelect={select} onChanged={refresh} onVault={() => setVault(true)} onLock={lock} />
      </div>
      <main className={`${tab === 'chat' ? 'flex' : 'hidden'} min-h-0 min-w-0 flex-1 flex-col md:flex`}>
        {/* 52px top bar: brand + repo selector | mode segmented (+ Arena in General) | automation + inspector + lock */}
        <header className="flex h-[52px] shrink-0 items-center gap-2 border-b border-white/[0.07] bg-[#0c0c0f]/80 px-3 backdrop-blur sm:gap-3 sm:px-4">
          <span className="hidden shrink-0 md:inline-flex">
            <LogoLockup size={26} />
          </span>
          <span className="shrink-0 md:hidden">
            <AppSupervisorLogo size={26} />
          </span>
          <span className="hidden h-5 w-px shrink-0 bg-white/[0.07] sm:block" aria-hidden="true" />
          <label htmlFor="studio-repo" className="sr-only">Select repository</label>
          <select
            id="studio-repo"
            aria-label="Select repository"
            className="min-w-0 max-w-[150px] truncate rounded-lg border border-white/[0.07] bg-white/[0.02] px-2 py-1.5 font-mono text-xs text-zinc-200 transition duration-150 hover:bg-white/[0.04] focus:border-emerald-500/40 focus:outline-none sm:max-w-[230px]"
            value={activeId || ''}
            onChange={(e) => pickRepo(e.target.value)}
          >
            {!activeId && <option value="">Select a repo…</option>}
            {projects.map((pr) => (
              <option key={pr.id} value={pr.id}>{pr.github_repo || pr.name}</option>
            ))}
            {ghRepos.filter((r) => !projects.some((pr) => pr.github_repo === r.full_name)).length > 0 && (
              <optgroup label="Your GitHub repos">
                {ghRepos
                  .filter((r) => !projects.some((pr) => pr.github_repo === r.full_name))
                  .map((r) => (
                    <option key={r.full_name} value={`gh:${r.full_name}`}>{r.full_name}{r.private ? ' (private)' : ''}</option>
                  ))}
              </optgroup>
            )}
          </select>

          <div className="flex flex-1 items-center justify-center gap-2">
            <span className="segmented" role="tablist" aria-label="Workspace mode">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'general'}
                aria-label="General Chat mode"
                onClick={() => switchMode('general')}
                className={`segmented-btn ${mode === 'general' ? 'segmented-btn-active' : ''}`}
              >
                <MessageSquare size={14} strokeWidth={1.75} aria-hidden="true" />
                <span className="hidden sm:inline">General Chat</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'studio'}
                aria-label="Coding Studio mode"
                onClick={() => switchMode('studio')}
                className={`segmented-btn ${mode === 'studio' ? 'segmented-btn-active' : ''}`}
              >
                <Code size={14} strokeWidth={1.75} aria-hidden="true" />
                <span className="hidden sm:inline">Coding Studio</span>
              </button>
            </span>
            {mode === 'general' && (
              <button
                type="button"
                aria-pressed={arenaMode}
                aria-label="Arena compare mode"
                title="Arena Compare: run this prompt on two models side by side"
                onClick={() => setArenaMode(!arenaMode)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition duration-150 ${
                  arenaMode ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-white/[0.07] bg-white/[0.02] text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100'
                }`}
              >
                <Columns2 size={14} strokeWidth={1.75} aria-hidden="true" />
                <span className="hidden sm:inline">Arena</span>
              </button>
            )}
          </div>

          <span className="flex shrink-0 items-center gap-2">
            {mode === 'studio' && (
              <span className="segmented" role="group" aria-label="Automation mode">
                <button
                  type="button"
                  aria-pressed={activeAutomation === 'pr'}
                  onClick={() => setAutomation('pr')}
                  title="PR Mode — agent commits to an appsupervisor/* branch and opens a ready-to-merge PR"
                  className={`segmented-btn !px-2.5 ${activeAutomation === 'pr' ? 'segmented-btn-active' : ''}`}
                >
                  <GitPullRequest size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span className="hidden sm:inline">PR Mode</span>
                </button>
                <button
                  type="button"
                  aria-pressed={activeAutomation === 'auto'}
                  onClick={() => setAutomation('auto')}
                  title="Auto-Merge — agent commits straight to the default branch"
                  className={`segmented-btn !px-2.5 ${activeAutomation === 'auto' ? 'segmented-btn-active' : ''}`}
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
                inspectorOpen ? 'border-white/[0.09] bg-white/[0.05] text-zinc-100' : 'border-white/[0.07] text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100'
              }`}
            >
              <PanelRight size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <button className="shrink-0 rounded-lg border border-white/[0.07] p-2 text-zinc-400 transition duration-150 hover:bg-white/[0.04] hover:text-zinc-100" aria-label="Lock and sign out" title="Lock" onClick={lock}>
              <Lock size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </span>
        </header>
        {loadErr && <div role="alert" className="border-b border-red-500/20 bg-red-500/[0.06] px-4 py-2 text-xs text-red-200">Could not sync: {loadErr} (retrying every 8s)</div>}
        {mode === 'studio' && ghErr && (
          <div className="border-b border-amber-500/20 bg-amber-500/[0.05] px-4 py-1.5 text-[11px] text-amber-200/90">{ghErr}</div>
        )}
        <div className="min-h-0 flex-1"><Chat messages={msgs} pendingFix={pending} refresh={refresh} mode={mode} arenaMode={arenaMode} onArenaModeChange={setArenaMode} /></div>
      </main>
      <div className={`${tab === 'health' ? 'block' : 'hidden'} ${inspectorOpen ? 'md:block' : 'md:hidden'} h-full w-full shrink-0 border-l border-white/[0.07] bg-[#0c0c0f] md:w-[300px]`}>
        <Inspector project={active} onAudited={refresh} mode={mode} />
      </div>
      <nav className="grid grid-cols-3 border-t border-white/[0.07] bg-[#0c0c0f]/95 text-[11px] backdrop-blur md:hidden" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }} aria-label="Main">
        {([
          ['apps', 'Apps', FolderOpen],
          ['chat', 'Chat', MessageSquare],
          ['health', 'Health', Activity],
        ] as const).map(([t, label, Icon]) => (
          <button key={t} onClick={() => setTab(t)} aria-pressed={tab === t} aria-label={`Show ${label}`} className={`flex flex-col items-center gap-0.5 border-t-2 py-2.5 transition duration-150 ${tab === t ? 'border-emerald-500 text-emerald-300' : 'border-transparent text-zinc-500 hover:text-zinc-300'}`}>
            <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
            {label}
          </button>
        ))}
      </nav>
      {installEvt && !installDismissed && (
        <div className="fixed inset-x-3 bottom-20 z-40 flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-[#0c0c0f]/95 p-3 shadow-pop backdrop-blur md:bottom-4 md:left-auto md:right-4 md:w-80" role="region" aria-label="Install app">
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-zinc-300">Install AppSupervisor on this device for one-tap access from your home screen.</p>
          <button className="btn-primary shrink-0" onClick={installApp}>Install</button>
          <button className="shrink-0 rounded-md p-1 text-zinc-500 transition duration-150 hover:text-zinc-100" onClick={() => setInstallDismissed(true)} aria-label="Dismiss install prompt">
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      )}
      {vault && <VaultModal onClose={() => setVault(false)} />}
    </div>
  )
}
