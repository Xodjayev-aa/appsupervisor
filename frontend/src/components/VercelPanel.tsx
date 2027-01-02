import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, ExternalLink, RefreshCw, Rocket, RotateCcw, ScrollText, Undo2 } from 'lucide-react'
import { api } from '../api'
import type { Deployment, Project } from '../types'

function stateClasses(state?: string | null) {
  if (state === 'READY') return 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/25'
  if (state === 'ERROR') return 'bg-red-500/10 text-red-300 ring-red-500/25'
  if (state === 'BUILDING' || state === 'QUEUED') return 'bg-amber-500/10 text-amber-300 ring-amber-500/25'
  return 'bg-white/[0.04] text-zinc-400 ring-white/[0.08]'
}

function stateDot(state?: string | null) {
  if (state === 'READY') return 'bg-emerald-400'
  if (state === 'ERROR') return 'bg-red-400'
  if (state === 'BUILDING' || state === 'QUEUED') return 'bg-amber-400'
  return 'bg-zinc-600'
}

/**
 * Coding Studio's Vercel control panel: live deployment status for the selected repo,
 * build/error logs on demand, and 1-click Redeploy / Promote / Rollback — all against
 * the saved Vercel token, right beside the chat.
 */
export default function VercelPanel({ project }: { project?: Project }) {
  const [deployments, setDeployments] = useState<Deployment[] | null>(null)
  const [logs, setLogs] = useState<{ id: string; text: string } | null>(null)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    if (!project) return
    setErr('')
    try {
      setDeployments(await api.deployments(project.id))
    } catch (e: any) {
      setErr(e?.message || 'Could not load deployments')
      setDeployments([])
    }
  }, [project])

  useEffect(() => { load() }, [load])

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label); setErr(''); setNote('')
    try { await fn() } catch (e: any) { setErr(e?.message || 'Action failed') }
    setBusy('')
  }

  const showLogs = (deploymentId?: string) => run('logs', async () => {
    const r = await api.vercelLogs(project?.id, deploymentId)
    setLogs({ id: r.deployment_id || deploymentId || '(latest)', text: r.logs || '(no log lines returned)' })
  })

  const act = (label: string, fn: () => Promise<{ id?: string | null; url?: string | null; state?: string | null }>, verb: string) =>
    run(label, async () => {
      const r = await fn()
      setNote(`${verb} — ${r.id || ''}${r.url ? ` (${r.url})` : ''}${r.state ? ` · ${r.state}` : ''}`)
      await load()
    })

  if (!project) {
    return (
      <div className="text-xs leading-relaxed text-zinc-500">
        Pick a repo in Coding Studio to see its deployments here.
      </div>
    )
  }

  const latest = deployments?.[0]
  const prevReady = deployments?.find((d) => d.state === 'READY' && d.id !== latest?.id)

  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate font-mono text-[11px] text-zinc-500">
          {project.vercel_project || (project.github_repo || '').split('/').pop() || project.name}
        </p>
        <span className="flex shrink-0 items-center gap-2">
          {project.live_url && (
            <a className="inline-flex items-center gap-1 text-[11px] text-emerald-300 transition duration-150 hover:text-emerald-200" href={project.live_url} target="_blank" rel="noreferrer">
              Preview <ExternalLink size={11} strokeWidth={1.75} aria-hidden="true" />
            </a>
          )}
          <button type="button" className="inline-flex items-center gap-1 text-[11px] text-zinc-400 transition duration-150 hover:text-zinc-100" disabled={!!busy} onClick={load}>
            <RefreshCw size={12} strokeWidth={1.75} aria-hidden="true" /> Refresh
          </button>
        </span>
      </div>

      {deployments === null && <p className="text-xs text-zinc-500">Loading deployments…</p>}
      {deployments !== null && deployments.length === 0 && (
        <p className="text-xs leading-relaxed text-zinc-500">No deployments found. Add a Vercel token in the Vault, or deploy this repo from Vercel first.</p>
      )}

      {latest && (
        <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ring-1 ${stateClasses(latest.state)}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${stateDot(latest.state)}`} aria-hidden="true" />
              {latest.state || 'unknown'}
            </span>
            <span className="min-w-0 truncate font-mono text-[11px] text-zinc-300">{latest.id}</span>
          </div>
          {latest.url && (
            <a className="mt-1.5 block break-words font-mono text-[11px] text-emerald-300 underline decoration-emerald-500/30 underline-offset-2 transition duration-150 hover:text-emerald-200" href={`https://${latest.url}`} target="_blank" rel="noreferrer">
              {latest.url}
            </a>
          )}
          {latest.commit && <div className="mt-0.5 truncate text-[11px] text-zinc-500">{latest.commit}</div>}
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <button type="button" className="btn-primary !px-2.5 !py-1.5 text-xs" disabled={!!busy}
              onClick={() => act('redeploy', () => api.vercelRedeploy(project.id, latest.id), 'Redeployed as Production')}>
              <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />
              {busy === 'redeploy' ? 'Redeploying…' : 'Redeploy'}
            </button>
            <button type="button" className="btn-ghost !px-2.5 !py-1.5 text-xs" disabled={!!busy}
              onClick={() => act('promote', () => api.vercelPromote(latest.id), 'Promoted to Production')}>
              <Rocket size={14} strokeWidth={1.75} aria-hidden="true" />
              {busy === 'promote' ? 'Promoting…' : 'Promote'}
            </button>
            <button type="button" className="btn-ghost !px-2.5 !py-1.5 text-xs" disabled={!!busy || !prevReady}
              title={prevReady ? `Redeploy ${prevReady.id} as Production` : 'No previous READY deployment'}
              onClick={() => prevReady && act('rollback', () => api.vercelRollback(project.id, prevReady.id), `Rolled back to ${prevReady.id}`)}>
              <Undo2 size={14} strokeWidth={1.75} aria-hidden="true" />
              {busy === 'rollback' ? 'Rolling back…' : 'Rollback'}
            </button>
            <button type="button" className="btn-ghost !px-2.5 !py-1.5 text-xs" disabled={!!busy} onClick={() => showLogs(latest.state === 'ERROR' ? latest.id : undefined)}>
              <ScrollText size={14} strokeWidth={1.75} aria-hidden="true" />
              {busy === 'logs' ? 'Loading…' : 'Build / error logs'}
            </button>
          </div>
        </div>
      )}

      {deployments && deployments.length > 1 && (
        <div>
          <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-zinc-500">Timeline</p>
          <ul className="space-y-1 font-mono text-[11px]">
            {deployments.slice(1, 6).map((d) => (
              <li key={d.id} className="flex items-center gap-2 rounded-lg border border-white/[0.05] bg-white/[0.015] px-2.5 py-1.5 transition duration-150 hover:bg-white/[0.04]">
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${stateDot(d.state)}`} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-zinc-400">
                  <span className={d.state === 'ERROR' ? 'text-red-300' : d.state === 'READY' ? 'text-emerald-300' : ''}>{d.state || ''}</span> {d.url || d.id}
                </span>
                <span className="flex shrink-0 items-center gap-2.5 text-zinc-500">
                  <button type="button" className="transition duration-150 hover:text-zinc-100" disabled={!!busy} onClick={() => showLogs(d.id)}>logs</button>
                  <button type="button" className="transition duration-150 hover:text-zinc-100" disabled={!!busy}
                    onClick={() => act(`promote:${d.id}`, () => api.vercelPromote(d.id), `Promoted ${d.id}`)}>promote</button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {err && <div role="alert" className="rounded-lg border border-red-500/25 bg-red-500/[0.08] px-2.5 py-1.5 text-xs text-red-200">{err}</div>}
      {note && <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.08] px-2.5 py-1.5 text-xs text-emerald-200">{note}</div>}
      {logs && (
        <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-black/50">
          <button
            type="button"
            onClick={() => setLogs(null)}
            aria-expanded="true"
            className="flex w-full items-center gap-2 px-3 py-2 text-left font-mono text-[11px] text-zinc-400 transition duration-150 hover:bg-white/[0.04]"
          >
            <ChevronDown size={13} strokeWidth={1.75} aria-hidden="true" />
            <span className="flex-1 truncate">Logs — {logs.id}</span>
            <span className="text-zinc-600">hide</span>
          </button>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words border-t border-white/[0.07] p-3 font-mono text-[11px] leading-relaxed text-zinc-300">
            {logs.text}
          </pre>
        </div>
      )}
    </div>
  )
}
