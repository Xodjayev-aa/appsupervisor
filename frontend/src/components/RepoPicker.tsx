import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, FolderGit2, Search } from 'lucide-react'
import type { GithubRepo, Project } from '../types'

function RepoDot({ p }: { p: Project }) {
  const st = (p.last_status || '').toLowerCase()
  if (st === 'down' || st === 'deploy failed') return <span className="h-2 w-2 shrink-0 rounded-full bg-red-400" aria-hidden="true" />
  if (st === 'healthy' || (p.last_score != null && p.last_score >= 80)) return <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" aria-hidden="true" />
  if (p.last_score != null) return <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" aria-hidden="true" />
  return <span className="h-2 w-2 shrink-0 rounded-full bg-zinc-600" aria-hidden="true" />
}

/**
 * Custom repo picker popover (replaces the native <select>, whose OS popup menu
 * rendered bright-white/unreadable in dark mode). Panel surface follows the
 * theme tokens: near-black zinc-900 in dark mode, white in light mode.
 */
export default function RepoPicker({ projects, ghRepos, activeId, onPick }: {
  projects: Project[]
  ghRepos: GithubRepo[]
  activeId: string | null
  onPick: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const active = projects.find((p) => p.id === activeId)
  const label = active ? active.github_repo || active.name : 'Select a repo…'
  const untracked = useMemo(
    () => ghRepos.filter((r) => !projects.some((p) => p.github_repo === r.full_name)),
    [ghRepos, projects],
  )
  const q = query.trim().toLowerCase()
  const shownProjects = q ? projects.filter((p) => `${p.name} ${p.github_repo || ''}`.toLowerCase().includes(q)) : projects
  const shownGh = q ? untracked.filter((r) => `${r.name} ${r.full_name}`.toLowerCase().includes(q)) : untracked

  useEffect(() => {
    if (!open) return
    searchRef.current?.focus()
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const pick = (value: string) => {
    setOpen(false)
    setQuery('')
    onPick(value)
  }

  const rowCls = 'flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition duration-150 hover:bg-line/[0.05]'

  return (
    <div ref={rootRef} className="relative min-w-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Select repository"
        onClick={() => setOpen(!open)}
        className="flex max-w-[150px] items-center gap-2 rounded-lg border border-line/[0.07] bg-line/[0.02] px-2.5 py-1.5 transition duration-150 hover:bg-line/[0.04] focus:border-emerald-500/40 focus:outline-none sm:max-w-[260px]"
      >
        <FolderGit2 size={14} strokeWidth={1.75} className="shrink-0 text-inkfaint" aria-hidden="true" />
        <span className="min-w-0 truncate font-mono text-xs text-inksoft">{label}</span>
        <ChevronDown size={14} strokeWidth={1.75} className={`shrink-0 text-inkdim transition duration-150 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Repositories"
          className="animate-pop absolute left-0 top-[calc(100%+6px)] z-50 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-line/[0.08] bg-panel p-1.5 shadow-pop"
        >
          <div className="mb-1 flex items-center gap-2 rounded-lg border border-line/[0.07] bg-line/[0.02] px-2.5 py-1.5 focus-within:border-emerald-500/40">
            <Search size={14} strokeWidth={1.75} className="shrink-0 text-inkdim" aria-hidden="true" />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search repos…"
              aria-label="Search repositories"
              className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-inkdim"
            />
          </div>

          <div className="max-h-64 overflow-y-auto">
            {shownProjects.length > 0 && (
              <>
                <p className="px-2 pb-1 pt-1.5 text-[10px] font-medium uppercase tracking-wide text-inkdim">Tracked</p>
                {shownProjects.map((p) => (
                  <button key={p.id} type="button" role="option" aria-selected={p.id === activeId} onClick={() => pick(p.id)} className={rowCls}>
                    <RepoDot p={p} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium text-ink">{p.name}</span>
                      {p.github_repo && <span className="block truncate font-mono text-[11px] text-inkdim">{p.github_repo}</span>}
                    </span>
                    {p.id === activeId && <Check size={14} strokeWidth={1.75} className="shrink-0 text-emerald-400" aria-hidden="true" />}
                  </button>
                ))}
              </>
            )}
            {shownGh.length > 0 && (
              <>
                <p className="px-2 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wide text-inkdim">Your GitHub repos</p>
                {shownGh.map((r) => (
                  <button key={r.full_name} type="button" role="option" aria-selected="false" onClick={() => pick(`gh:${r.full_name}`)} className={rowCls}>
                    <FolderGit2 size={14} strokeWidth={1.75} className="shrink-0 text-inkdim" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-xs text-inksoft">{r.full_name}</span>
                      {r.private && <span className="block text-[10px] text-inkdim">private</span>}
                    </span>
                  </button>
                ))}
              </>
            )}
            {shownProjects.length === 0 && shownGh.length === 0 && (
              <p className="px-2 py-3 text-xs leading-relaxed text-inkdim">
                {q ? `No repos match “${query.trim()}”.` : 'No repositories yet — connect one from the sidebar, or pick a GitHub repo in Coding Studio.'}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
