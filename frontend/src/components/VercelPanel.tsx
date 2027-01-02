import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import type { Deployment, Project } from '../types'

function stateClasses(state?: string | null) {
  if (state === 'READY') return 'bg-emerald-600/15 text-emerald-300 ring-emerald-700/50'
  if (state === 'ERROR') return 'bg-red-600/15 text-red-300 ring-red-700/50'
  if (state === 'BUILDING' || state === 'QUEUED') return 'bg-amber-600/15 text-amber-300 ring-amber-700/50'
  return 'bg-zinc-600/20 text-zinc-300 ring-zinc-600/50'
}

/**
 * Coding Studio's right-hand Vercel Control Panel: live deployment status for the
 * selected repo, build/error logs on demand, and 1-click Redeploy / Promote /
 * Rollback — all against the saved Vercel token, right beside the chat.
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
      <section className="card" aria-label="Vercel control panel">
        <div className="font-semibold">Vercel control panel</div>
        <p className="mt-1 text-xs text-zinc-500">Pick a repo in Coding Studio to see its deployments here.</p>
      </section>
    )
  }

  const latest = deployments?.[0]
  const prevReady = deployments?.find((d) => d.state === 'READY' && d.id !== latest?.id)

  return (
    <section className="card space-y-2" aria-label="Vercel control panel">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Vercel control panel</h3>
        <button type="button" className="text-xs text-zinc-400 underline hover:text-zinc-200" disabled={!!busy} onClick={load}>
          Refresh
        </button>
      </div>
      <p className="break-words font-mono text-[11px] text-zinc-500">
        {project.vercel_project || (project.github_repo || '').split('/').pop() || project.name}
        {project.live_url ? <> · <a className="text-emerald-400 underline" href={project.live_url} target="_blank" rel="noreferrer">live preview</a></> : null}
      </p>

      {deployments === null && <p className="text-xs text-zinc-500">Loading deployments…</p>}
      {deployments !== null && deployments.length === 0 && (
        <p className="text-xs text-zinc-500">No deployments found. Add a Vercel token in the Vault, or deploy this repo from Vercel first.</p>
      )}

      {latest && (
        <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ring-1 ${stateClasses(latest.state)}`}>
              {latest.state || 'unknown'}
            </span>
            <span className="min-w-0 truncate font-mono text-[11px] text-zinc-300">{latest.id}</span>
          </div>
          {latest.url && (
            <a className="mt-1 block break-words font-mono text-[11px] text-emerald-400 underline" href={`https://${latest.url}`} target="_blank" rel="noreferrer">
              {latest.url}
            </a>
          )}
          {latest.commit && <div className="mt-0.5 truncate text-[11px] text-zinc-500">{latest.commit}</div>}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button type="button" className="btn-primary !px-2.5 !py-1 text-xs" disabled={!!busy}
              onClick={() => act('redeploy', () => api.vercelRedeploy(project.id, latest.id), 'Redeployed as Production')}>
              {busy === 'redeploy' ? 'Redeploying…' : '↻ Redeploy'}
            </button>
            <button type="button" className="btn-ghost !px-2.5 !py-1 text-xs" disabled={!!busy}
              onClick={() => act('promote', () => api.vercelPromote(latest.id), 'Promoted to Production')}>
              {busy === 'promote' ? 'Promoting…' : 'Promote'}
            </button>
            <button type="button" className="btn-ghost !px-2.5 !py-1 text-xs" disabled={!!busy || !prevReady}
              title={prevReady ? `Redeploy ${prevReady.id} as Production` : 'No previous READY deployment'}
              onClick={() => prevReady && act('rollback', () => api.vercelRollback(project.id, prevReady.id), `Rolled back to ${prevReady.id}`)}>
              {busy === 'rollback' ? 'Rolling back…' : 'Rollback'}
            </button>
            <button type="button" className="btn-ghost !px-2.5 !py-1 text-xs" disabled={!!busy} onClick={() => showLogs(latest.state === 'ERROR' ? latest.id : undefined)}>
              {busy === 'logs' ? 'Loading…' : 'Build / error logs'}
            </button>
          </div>
        </div>
      )}

      {deployments && deployments.length > 1 && (
        <ul className="space-y-1 font-mono text-[11px] text-zinc-400">
          {deployments.slice(1, 6).map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-2 rounded-md bg-zinc-950/40 px-2 py-1">
              <span className="min-w-0 truncate">
                <span className={d.state === 'ERROR' ? 'text-red-300' : d.state === 'READY' ? 'text-emerald-300' : ''}>{d.state || ''}</span> {d.url || d.id}
              </span>
              <span className="flex shrink-0 gap-2">
                <button type="button" className="underline hover:text-zinc-100" disabled={!!busy} onClick={() => showLogs(d.id)}>logs</button>
                <button type="button" className="underline hover:text-zinc-100" disabled={!!busy}
                  onClick={() => act(`promote:${d.id}`, () => api.vercelPromote(d.id), `Promoted ${d.id}`)}>promote</button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {err && <div role="alert" className="rounded-lg border border-red-900 bg-red-950/40 px-2 py-1 text-xs text-red-200">{err}</div>}
      {note && <div className="rounded-lg border border-emerald-800 bg-emerald-950/40 px-2 py-1 text-xs text-emerald-200">{note}</div>}
      {logs && (
        <div>
          <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-400">
            <span className="font-mono">Logs — {logs.id}</span>
            <button type="button" className="underline hover:text-zinc-200" onClick={() => setLogs(null)}>hide</button>
          </div>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-zinc-800 bg-black/60 p-2.5 font-mono text-[11px] leading-relaxed text-zinc-300">
            {logs.text}
          </pre>
        </div>
      )}
    </section>
  )
}
