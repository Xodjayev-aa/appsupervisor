import { useCallback, useEffect, useRef, useState } from 'react'
import { api, clearToken, getToken } from './api'
import type { AutomationMode, ChatMsg, GithubRepo, Project, WorkspaceMode } from './types'
import Sidebar, { type NavTarget } from './components/Sidebar'
import Chat from './components/Chat'
import Inspector from './components/Inspector'
import VaultModal from './components/VaultModal'
import RepoPicker from './components/RepoPicker'
import SettingsModal, { type ThemeName } from './components/SettingsModal'
import Login from './components/Login'
import { Activity, FolderOpen, GitMerge, GitPullRequest, MessageSquare, PanelRight } from 'lucide-react'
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
  const [settingsOpen, setSettingsOpen] = useState(false)
  // Appearance (Settings): persisted theme applied via CSS variables on <html>.
  const [theme, setTheme] = useState<ThemeName>(() =>
    localStorage.getItem('appsupervisor.theme') === 'light' ? 'light' : 'dark')
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem('appsupervisor.theme', theme) } catch { /* ignore */ }
  }, [theme])
  // New Chat boundary: messages at/below this server id stay hidden (localStorage-persisted).
  const [chatEpoch, setChatEpoch] = useState<number>(() => Number(localStorage.getItem('appsupervisor.chatEpoch') || 0) || 0)
  const [chatKey, setChatKey] = useState(0)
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

  // PWA install prompt (Android/Chrome): captured here, surfaced in Settings → App & Offline.
  const [installEvt, setInstallEvt] = useState<any>(null)
  const [installed, setInstalled] = useState(() =>
    window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true)
  useEffect(() => {
    const onPrompt = (e: any) => { e.preventDefault(); setInstallEvt(e) }
    const onInstalled = () => { setInstallEvt(null); setInstalled(true) }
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
  const visibleMsgs = chatEpoch > 0 ? msgs.filter((m) => typeof m.id !== 'number' || m.id > chatEpoch) : msgs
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

  const navMode = (target: NavTarget) => {
    if (target === 'studio') switchMode('studio')
    else { switchMode('general'); setArenaMode(target === 'arena') }
    setTab('chat')
  }
  const newChat = () => {
    const maxId = msgs.reduce((mx, m) => (typeof m.id === 'number' && m.id > mx ? m.id : mx), 0)
    const epoch = Math.max(chatEpoch, maxId)
    setChatEpoch(epoch)
    try { localStorage.setItem('appsupervisor.chatEpoch', String(epoch)) } catch { /* ignore */ }
    setChatKey((k) => k + 1)
    setTab('chat')
  }

  return (
    <div className="flex h-full flex-col bg-canvas md:flex-row">
      <div className={`${tab === 'apps' ? 'block' : 'hidden'} h-full md:block md:w-60 md:shrink-0`}>
        <Sidebar
          projects={projects}
          activeId={activeId}
          onSelect={select}
          onChanged={refresh}
          onVault={() => setVault(true)}
          onLock={lock}
          mode={mode}
          arenaMode={arenaMode}
          onModeNav={navMode}
          onNewChat={newChat}
          onSettings={() => setSettingsOpen(true)}
        />
      </div>
      <main className={`${tab === 'chat' ? 'flex' : 'hidden'} min-h-0 min-w-0 flex-1 flex-col md:flex`}>
        {/* 52px top bar: repo popover | current mode | automation (Studio) + inspector toggle.
            The brand lockup and mode navigation live once in the left sidebar. */}
        <header className="flex h-[52px] shrink-0 items-center gap-2 border-b border-line/[0.07] bg-panel/80 px-3 backdrop-blur sm:gap-3 sm:px-4">
          <RepoPicker projects={projects} ghRepos={ghRepos} activeId={activeId} onPick={pickRepo} />
          <div className="flex min-w-0 flex-1 items-center justify-center">
            <span className="hidden truncate text-[11px] font-medium uppercase tracking-[0.08em] text-inkdim sm:block">
              {mode === 'studio' ? 'Coding Studio' : arenaMode ? 'Arena Compare' : 'General Chat'}
            </span>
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
                inspectorOpen ? 'border-line/[0.09] bg-line/[0.05] text-ink' : 'border-line/[0.07] text-inkfaint hover:bg-line/[0.04] hover:text-ink'
              }`}
            >
              <PanelRight size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </span>
        </header>
        {loadErr && <div role="alert" className="border-b border-red-500/20 bg-red-500/[0.06] px-4 py-2 text-xs text-red-200">Could not sync: {loadErr} (retrying every 8s)</div>}
        {mode === 'studio' && ghErr && (
          <div className="border-b border-amber-500/20 bg-amber-500/[0.05] px-4 py-1.5 text-[11px] text-amber-200/90">{ghErr}</div>
        )}
        <div className="min-h-0 flex-1"><Chat key={chatKey} messages={visibleMsgs} pendingFix={pending} refresh={refresh} mode={mode} arenaMode={arenaMode} onArenaModeChange={setArenaMode} /></div>
      </main>
      <div className={`${tab === 'health' ? 'block' : 'hidden'} ${inspectorOpen ? 'md:block' : 'md:hidden'} h-full w-full shrink-0 border-l border-line/[0.07] bg-panel md:w-[300px]`}>
        <Inspector project={active} onAudited={refresh} mode={mode} />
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
      {vault && <VaultModal onClose={() => setVault(false)} />}
      {settingsOpen && (
        <SettingsModal
          onClose={() => setSettingsOpen(false)}
          theme={theme}
          onThemeChange={setTheme}
          installEvt={installEvt}
          onInstall={installApp}
          installed={installed}
        />
      )}
    </div>
  )
}
