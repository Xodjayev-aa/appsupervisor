import { useEffect, useState } from 'react'
import { KeyRound, Lock, Plus, ShieldCheck, Trash2, X } from 'lucide-react'
import { api, isOwnerSession } from '../api'
import type { Project } from '../types'
import { LogoLockup } from './AppSupervisorLogo'

function scoreClasses(score: number) {
  if (score >= 80) return 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/25'
  if (score >= 50) return 'bg-amber-500/10 text-amber-300 ring-amber-500/25'
  return 'bg-red-500/10 text-red-300 ring-red-500/25'
}

/** Live status dot: red pulsing = down/deploy failed, green = healthy, amber = degraded, grey = unknown. */
function StatusDot({ project }: { project: Project }) {
  const st = (project.last_status || '').toLowerCase()
  if (st === 'down' || st === 'deploy failed') {
    return <span className="status-dot-error h-2 w-2 shrink-0 rounded-full bg-red-400" title={project.last_status || 'error'} aria-label="Build error" />
  }
  if (st === 'healthy' || (project.last_score != null && project.last_score >= 80)) {
    return <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" title="Healthy" aria-label="Healthy" />
  }
  if (project.last_score != null) {
    return <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" title={project.last_status || 'Degraded'} aria-label="Degraded" />
  }
  return <span className="h-2 w-2 shrink-0 rounded-full bg-zinc-600" title="Not audited yet" aria-label="Unknown" />
}

export default function Sidebar({ projects, activeId, onSelect, onChanged, onVault, onLock }: {
  projects: Project[]
  activeId: string | null
  onSelect: (id: string) => void
  onChanged: () => void
  onVault: () => void
  onLock?: () => void
}) {
  const [connectOpen, setConnectOpen] = useState(false)
  const [name, setName] = useState('')
  const [repo, setRepo] = useState('')
  const [url, setUrl] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const owner = isOwnerSession()

  useEffect(() => {
    if (!connectOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setConnectOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [connectOpen])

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
      setConnectOpen(false)
      onChanged()
    } catch (e: any) { setErr(e?.message || 'Failed to add project') }
    setBusy(false)
  }

  const del = async (id: string) => {
    try { await api.delProject(id); onChanged() } catch (e: any) { setErr(e?.message || 'Failed to delete') }
  }

  return (
    <div className="flex h-full flex-col border-r border-white/[0.07] bg-[#0c0c0f]">
      <div className="flex h-[52px] items-center border-b border-white/[0.07] px-3">
        <LogoLockup size={24} wordmarkClassName="truncate text-sm font-semibold tracking-[-0.03em] text-zinc-50" />
      </div>

      <div className="flex-1 space-y-0.5 overflow-y-auto p-2">
        {projects.length === 0 && (
          <div className="px-2 py-4 text-xs leading-relaxed text-zinc-500">
            No apps tracked yet. Connect a repo below, or ask the agent to create one.
          </div>
        )}
        {projects.map((p) => (
          <div
            key={p.id}
            className={`group flex items-center gap-1 rounded-lg px-2 py-2 text-sm transition duration-150 ${
              p.id === activeId ? 'bg-white/[0.06] ring-1 ring-white/[0.07]' : 'hover:bg-white/[0.04]'
            }`}
          >
            <button className="flex min-w-0 flex-1 items-center gap-2.5 text-left" aria-current={p.id === activeId ? 'true' : undefined} onClick={() => onSelect(p.id)}>
              <StatusDot project={p} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-zinc-200">{p.name}</span>
                {p.github_repo && <span className="block truncate font-mono text-[11px] text-zinc-500">{p.github_repo}</span>}
              </span>
              {p.last_score != null && (
                <span className={`shrink-0 rounded-full px-1.5 py-px font-mono text-[10px] font-semibold ring-1 ${scoreClasses(p.last_score)}`} title={p.last_status || ''}>
                  {p.last_score}
                </span>
              )}
            </button>
            {owner && (
              <button
                className="shrink-0 rounded-md p-1 text-zinc-600 opacity-0 transition duration-150 hover:bg-white/[0.06] hover:text-red-300 group-hover:opacity-100"
                title="Delete project"
                aria-label={`Delete ${p.name}`}
                onClick={() => del(p.id)}
              >
                <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>
        ))}

        <button
          type="button"
          onClick={() => { setConnectOpen(true); setErr('') }}
          className="mt-2 flex w-full items-center gap-2 rounded-lg border border-dashed border-white/[0.09] px-2.5 py-2 text-[13px] text-zinc-400 transition duration-150 hover:border-emerald-500/40 hover:bg-white/[0.03] hover:text-zinc-100"
        >
          <Plus size={15} strokeWidth={1.75} aria-hidden="true" />
          Connect repo
        </button>
        <p className="px-2 pt-1.5 text-[11px] leading-relaxed text-zinc-600">
          Tip: in Coding Studio your GitHub repos load automatically from the Vault token.
        </p>
      </div>

      {/* Bottom bar: Vault (+ encryption status) and Lock */}
      <div className="flex items-center gap-2 border-t border-white/[0.07] p-2.5">
        {owner ? (
          <button
            type="button"
            onClick={onVault}
            aria-label="Open vault settings"
            className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.02] px-2.5 py-2 text-[13px] font-medium text-zinc-200 transition duration-150 hover:bg-white/[0.04]"
          >
            <KeyRound size={15} strokeWidth={1.75} className="shrink-0 text-zinc-400" aria-hidden="true" />
            <span className="truncate">Vault</span>
            <span className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-px text-[10px] font-semibold text-emerald-300">
              <ShieldCheck size={11} strokeWidth={1.75} aria-hidden="true" />
              Encrypted
            </span>
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-1 text-[11px] text-zinc-500">
            <ShieldCheck size={13} strokeWidth={1.75} className="text-emerald-400" aria-hidden="true" />
            Keys encrypted at rest
          </span>
        )}
        {onLock && (
          <button
            type="button"
            onClick={onLock}
            aria-label="Lock and sign out"
            title="Lock"
            className="shrink-0 rounded-lg border border-white/[0.07] bg-white/[0.02] p-2 text-zinc-400 transition duration-150 hover:bg-white/[0.05] hover:text-zinc-100"
          >
            <Lock size={15} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Connect-repo modal (manual inputs live here, not in the sidebar) */}
      {connectOpen && (
        <div className="animate-fade fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onClick={() => setConnectOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Connect a repository"
            className="animate-pop w-full max-w-sm rounded-2xl border border-white/[0.08] bg-[#0c0c0f] p-5 shadow-pop"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold tracking-[-0.01em] text-zinc-50">Connect a repo</h2>
                <p className="mt-0.5 text-xs text-zinc-500">Track an existing GitHub repo in AppSupervisor. Only the name is required.</p>
              </div>
              <button type="button" onClick={() => setConnectOpen(false)} aria-label="Close connect repo dialog" className="rounded-md p-1 text-zinc-500 transition duration-150 hover:bg-white/[0.06] hover:text-zinc-100">
                <X size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label htmlFor="add-name" className="mb-1 block text-xs text-zinc-400">App name</label>
                <input id="add-name" className="input" placeholder="my-app" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
              </div>
              <div>
                <label htmlFor="add-repo" className="mb-1 block text-xs text-zinc-400">GitHub repository <span className="text-zinc-600">(owner/repo, optional)</span></label>
                <input id="add-repo" className="input font-mono" placeholder="owner/repo" value={repo} onChange={(e) => setRepo(e.target.value)} />
              </div>
              <div>
                <label htmlFor="add-url" className="mb-1 block text-xs text-zinc-400">Live URL <span className="text-zinc-600">(optional)</span></label>
                <input id="add-url" className="input font-mono" placeholder="https://live-url" value={url} onChange={(e) => setUrl(e.target.value)} />
              </div>
              {err && <div role="alert" className="rounded-lg border border-red-500/25 bg-red-500/[0.08] px-2.5 py-1.5 text-xs text-red-200">{err}</div>}
              <div className="flex gap-2 pt-1">
                <button type="button" className="btn-ghost flex-1" onClick={() => setConnectOpen(false)}>Cancel</button>
                <button type="button" className="btn-primary flex-1" disabled={busy || !name.trim()} onClick={add}>{busy ? 'Connecting…' : 'Connect repo'}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
