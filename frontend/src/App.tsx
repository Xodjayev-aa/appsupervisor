import { useCallback, useEffect, useRef, useState } from 'react'
import { api, clearToken, getToken } from './api'
import type { AutomationMode, ChatMsg, GithubRepo, Project, WorkspaceMode } from './types'
import Sidebar from './components/Sidebar'
import Chat from './components/Chat'
import Inspector from './components/Inspector'
import VaultModal from './components/VaultModal'
import Login from './components/Login'
import AppSupervisorLogo from './components/AppSupervisorLogo'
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
    <div className="flex h-full flex-col md:flex-row">
      <div className={`${tab === 'apps' ? 'block' : 'hidden'} h-full md:block md:w-72 md:shrink-0`}>
        <Sidebar projects={projects} activeId={activeId} onSelect={select} onChanged={refresh} onVault={() => setVault(true)} />
      </div>
      <main className={`${tab === 'chat' ? 'flex' : 'hidden'} min-h-0 flex-1 flex-col md:flex`}>
        <header className="flex flex-wrap items-center gap-2 border-b border-zinc-800 px-4 py-2.5">
          <span className="flex min-w-0 items-center gap-2 text-sm">
            <AppSupervisorLogo size={26} />
            <span className="hidden font-semibold tracking-tight text-zinc-100 md:inline">AppSupervisor</span>
            <span className={`h-2 w-2 shrink-0 rounded-full ${mode === 'studio' && active ? 'bg-emerald-400' : 'bg-zinc-600'}`} aria-hidden="true" />
            <span className="truncate font-medium text-zinc-200">
              {mode === 'general' ? 'General Chat' : active ? active.name : 'No active app'}
            </span>
            {mode === 'studio' && active?.github_repo && <span className="hidden truncate font-mono text-xs text-zinc-500 lg:inline">{active.github_repo}</span>}
          </span>
          <span className="ml-auto flex items-center gap-2">
            <span className="flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900/70 p-1" role="tablist" aria-label="Workspace mode">
              {(['general', 'studio'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  aria-label={m === 'general' ? 'General Chat mode' : 'Coding Studio mode'}
                  onClick={() => switchMode(m)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition sm:px-3 ${mode === m ? 'bg-emerald-600 text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-100'}`}
                >
                  {m === 'general' ? '💬 General Chat' : '🛠 Coding Studio'}
                </button>
              ))}
            </span>
            <button className="shrink-0 rounded-lg px-2.5 py-1.5 text-xs text-zinc-400 ring-1 ring-zinc-800 transition hover:text-zinc-100 hover:ring-zinc-700" aria-label="Lock and sign out" onClick={() => { clearToken(); setAuthed(false) }}>Lock</button>
          </span>
        </header>
        {loadErr && <div role="alert" className="border-b border-red-900 bg-red-950/40 px-4 py-2 text-xs text-red-200">Could not sync: {loadErr} (retrying every 8s)</div>}
        {mode === 'studio' && (
          <div className="flex flex-wrap items-center gap-2 border-b border-zinc-800 bg-zinc-950/50 px-4 py-2 text-xs">
            <label htmlFor="studio-repo" className="text-zinc-400">Repo</label>
            <select
              id="studio-repo"
              aria-label="Select repository"
              className="min-w-0 max-w-full flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 font-mono text-zinc-200 sm:flex-none"
              value={activeId || ''}
              onChange={(e) => pickRepo(e.target.value)}
            >
              {!activeId && <option value="">Select a repo…</option>}
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.github_repo || p.name}</option>
              ))}
              {ghRepos.filter((r) => !projects.some((p) => p.github_repo === r.full_name)).length > 0 && (
                <optgroup label="Your GitHub repos">
                  {ghRepos
                    .filter((r) => !projects.some((p) => p.github_repo === r.full_name))
                    .map((r) => (
                      <option key={r.full_name} value={`gh:${r.full_name}`}>{r.full_name}{r.private ? ' (private)' : ''}</option>
                    ))}
                </optgroup>
              )}
            </select>
            <span className="text-zinc-400" id="automation-label">Automation</span>
            <span className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900/70 p-0.5" role="group" aria-labelledby="automation-label">
              <button
                type="button"
                aria-pressed={activeAutomation === 'pr'}
                onClick={() => setAutomation('pr')}
                title="Agent commits to an appsupervisor/* branch and opens a ready-to-merge PR"
                className={`rounded-md px-2 py-1 transition ${activeAutomation === 'pr' ? 'bg-emerald-600 text-white' : 'text-zinc-400 hover:text-zinc-100'}`}
              >
                PR Mode
              </button>
              <button
                type="button"
                aria-pressed={activeAutomation === 'auto'}
                onClick={() => setAutomation('auto')}
                title="Agent commits straight to the default branch — no PR"
                className={`rounded-md px-2 py-1 transition ${activeAutomation === 'auto' ? 'bg-emerald-600 text-white' : 'text-zinc-400 hover:text-zinc-100'}`}
              >
                Auto-Merge
              </button>
            </span>
            <span className="hidden text-zinc-600 xl:inline">
              {activeAutomation === 'pr' ? 'ready-to-merge PRs' : 'direct commits to the default branch'}
            </span>
            {ghErr && <span className="w-full text-amber-300/90 sm:w-auto">{ghErr}</span>}
          </div>
        )}
        <div className="min-h-0 flex-1"><Chat messages={msgs} pendingFix={pending} refresh={refresh} mode={mode} /></div>
      </main>
      <div className={`${tab === 'health' ? 'block' : 'hidden'} h-full border-l border-zinc-800 bg-zinc-950/40 md:block md:w-80 md:shrink-0`}>
        <Inspector project={active} onAudited={refresh} mode={mode} />
      </div>
      <nav className="grid grid-cols-3 border-t border-zinc-800 bg-zinc-950/90 text-sm backdrop-blur md:hidden" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }} aria-label="Main">
        {(['apps', 'chat', 'health'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} aria-pressed={tab === t} aria-label={`Show ${t}`} className={`border-t-2 py-3 capitalize transition ${tab === t ? 'border-emerald-500 text-emerald-300' : 'border-transparent text-zinc-500 hover:text-zinc-300'}`}>{t}</button>
        ))}
      </nav>
      {installEvt && !installDismissed && (
        <div className="fixed inset-x-3 bottom-20 z-40 flex items-center gap-3 rounded-2xl border border-zinc-700 bg-zinc-900/95 p-3 shadow-2xl shadow-black/50 backdrop-blur md:bottom-4 md:left-auto md:right-4 md:w-80" role="region" aria-label="Install app">
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-zinc-300">Install AppSupervisor on this device for one-tap access from your home screen.</p>
          <button className="btn-primary shrink-0" onClick={installApp}>Install</button>
          <button className="shrink-0 px-1 text-xs text-zinc-500 hover:text-zinc-300" onClick={() => setInstallDismissed(true)} aria-label="Dismiss install prompt">✕</button>
        </div>
      )}
      {vault && <VaultModal onClose={() => setVault(false)} />}
    </div>
  )
}
