import { useCallback, useEffect, useState } from 'react'
import { api, clearToken, getToken } from './api'
import type { ChatMsg, Project } from './types'
import Sidebar from './components/Sidebar'
import Chat from './components/Chat'
import Inspector from './components/Inspector'
import VaultModal from './components/VaultModal'
import Login from './components/Login'

export default function App() {
  const [authed, setAuthed] = useState(!!getToken())
  const [projects, setProjects] = useState<Project[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [msgs, setMsgs] = useState<ChatMsg[]>([])
  const [vault, setVault] = useState(false)
  const [loadErr, setLoadErr] = useState('')
  const [tab, setTab] = useState<'apps' | 'chat' | 'health'>('chat')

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
      setProjects(s.projects); setActiveId(s.active_project_id); setPending(s.pending_fix); setMsgs(h); setLoadErr('')
    } catch (e: any) { setLoadErr(e?.message || 'Failed to load') }
  }, [])

  // Telegram <-> Web sync: poll shared Supabase state
  useEffect(() => {
    if (!authed) return
    refresh()
    const t = setInterval(() => { if (!document.hidden) refresh() }, 8000)
    return () => clearInterval(t)
  }, [authed, refresh])

  if (!authed) return <Login onDone={() => setAuthed(true)} />
  const active = projects.find((p) => p.id === activeId)
  const select = async (id: string) => { setActiveId(id); try { await api.setActive(id) } catch (e: any) { setLoadErr(e.message) } setTab('chat'); refresh() }

  return (
    <div className="flex h-full flex-col md:flex-row">
      <div className={`${tab === 'apps' ? 'block' : 'hidden'} h-full md:block md:w-72 md:shrink-0`}>
        <Sidebar projects={projects} activeId={activeId} onSelect={select} onChanged={refresh} onVault={() => setVault(true)} />
      </div>
      <main className={`${tab === 'chat' ? 'flex' : 'hidden'} min-h-0 flex-1 flex-col md:flex`}>
        <header className="flex items-center justify-between gap-3 border-b border-zinc-800 px-4 py-2.5">
          <span className="flex min-w-0 items-center gap-2 text-sm">
            <span className={`h-2 w-2 shrink-0 rounded-full ${active ? 'bg-emerald-400' : 'bg-zinc-600'}`} aria-hidden="true" />
            <span className="truncate font-medium text-zinc-200">{active ? active.name : 'No active app'}</span>
            {active?.github_repo && <span className="hidden truncate font-mono text-xs text-zinc-500 sm:inline">{active.github_repo}</span>}
          </span>
          <button className="shrink-0 rounded-lg px-2.5 py-1 text-xs text-zinc-400 ring-1 ring-zinc-800 transition hover:text-zinc-100 hover:ring-zinc-700" aria-label="Lock and sign out" onClick={() => { clearToken(); setAuthed(false) }}>Lock</button>
        </header>
        {loadErr && <div role="alert" className="border-b border-red-900 bg-red-950/40 px-4 py-2 text-xs text-red-200">Could not sync: {loadErr} (retrying every 8s)</div>}
        <div className="min-h-0 flex-1"><Chat messages={msgs} pendingFix={pending} refresh={refresh} /></div>
      </main>
      <div className={`${tab === 'health' ? 'block' : 'hidden'} h-full border-l border-zinc-800 bg-zinc-950/40 md:block md:w-80 md:shrink-0`}>
        <Inspector project={active} onAudited={refresh} />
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
