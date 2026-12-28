import { useState } from 'react'
import { api, isOwnerSession } from '../api'
import type { Project } from '../types'

function scoreClasses(score: number) {
  if (score >= 80) return 'bg-emerald-600/15 text-emerald-300 ring-emerald-700/50'
  if (score >= 50) return 'bg-amber-600/15 text-amber-300 ring-amber-700/50'
  return 'bg-red-600/15 text-red-300 ring-red-700/50'
}

export default function Sidebar({ projects, activeId, onSelect, onChanged, onVault }: {
  projects: Project[]
  activeId: string | null
  onSelect: (id: string) => void
  onChanged: () => void
  onVault: () => void
}) {
  const [name, setName] = useState('')
  const [repo, setRepo] = useState('')
  const [url, setUrl] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const owner = isOwnerSession()

  const add = async () => {
    if (!name.trim() || busy) return
    setErr(''); setBusy(true)
    try {
      await api.addProject({
        name: name.trim(),
        github_repo: repo.trim() || null,
        live_url: url.trim() || null,
      })
      setName(''); setRepo(''); setUrl('')
      onChanged()
    } catch (e: any) { setErr(e?.message || 'Failed to add project') }
    setBusy(false)
  }

  const del = async (id: string) => {
    try { await api.delProject(id); onChanged() } catch (e: any) { setErr(e?.message || 'Failed to delete') }
  }

  return (
    <div className="flex h-full flex-col border-r border-zinc-800 bg-zinc-950/60">
      <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-3">
        <span className="flex items-center gap-2 font-semibold tracking-tight">
          <svg width="22" height="22" viewBox="0 0 512 512" aria-hidden="true">
            <circle cx="256" cy="256" r="190" fill="none" stroke="#10b981" strokeWidth="42" />
            <path d="M168 260 l64 64 l116 -140" fill="none" stroke="#10b981" strokeWidth="52" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          AppSupervisor
        </span>
        {owner && (
          <button className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 transition hover:border-emerald-600 hover:text-emerald-300" onClick={onVault} aria-label="Open vault settings">
            Vault
          </button>
        )}
      </div>
      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {projects.length === 0 && <div className="px-2 py-4 text-xs leading-relaxed text-zinc-500">No apps tracked yet. Add one below, or ask the agent to create a repo.</div>}
        {projects.map((p) => (
          <div key={p.id} className={`group flex items-center justify-between rounded-xl px-2.5 py-2 text-sm transition ${p.id === activeId ? 'bg-emerald-700/15 ring-1 ring-emerald-700/50' : 'hover:bg-zinc-900'}`}>
            <button className="min-w-0 flex-1 text-left" aria-current={p.id === activeId ? 'true' : undefined} onClick={() => onSelect(p.id)}>
              <span className="flex items-center gap-2">
                <span className="truncate font-medium">{p.name}</span>
                {p.last_score != null && (
                  <span className={`shrink-0 rounded-full px-1.5 py-px text-[10px] font-semibold ring-1 ${scoreClasses(p.last_score)}`} title={p.last_status || ''}>
                    {p.last_score}
                  </span>
                )}
              </span>
              {p.github_repo && <span className="block truncate font-mono text-[11px] text-zinc-500">{p.github_repo}</span>}
              {p.last_score != null && <span className="block text-[11px] text-zinc-500">{p.last_status || ''}</span>}
            </button>
            {owner && <button className="ml-2 hidden text-xs text-red-400 group-hover:block" title="Delete project" aria-label={`Delete ${p.name}`} onClick={() => del(p.id)}>delete</button>}
          </div>
        ))}
      </div>
      <div className="space-y-2 border-t border-zinc-800 p-3">
        <div className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">Track an app</div>
        <label htmlFor="add-name" className="sr-only">App name</label>
        <input id="add-name" className="input" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <label htmlFor="add-repo" className="sr-only">GitHub repository, owner/repo (optional)</label>
        <input id="add-repo" className="input font-mono" placeholder="owner/repo (optional)" value={repo} onChange={(e) => setRepo(e.target.value)} />
        <label htmlFor="add-url" className="sr-only">Live URL (optional)</label>
        <input id="add-url" className="input font-mono" placeholder="https://live-url (optional)" value={url} onChange={(e) => setUrl(e.target.value)} />
        {err && <div role="alert" className="rounded-lg border border-red-900 bg-red-950/40 px-2 py-1 text-xs text-red-200">{err}</div>}
        <button className="btn-primary w-full" disabled={busy || !name.trim()} onClick={add}>{busy ? 'Adding...' : 'Add app'}</button>
      </div>
    </div>
  )
}
