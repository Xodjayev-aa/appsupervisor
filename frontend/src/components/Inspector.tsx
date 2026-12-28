import { useState } from 'react'
import { api, isOwnerSession } from '../api'
import type { Audit, Deployment, Monitor, Project } from '../types'

export default function Inspector({ project, onAudited }: { project?: Project; onAudited: () => void }) {
  const [audit, setAudit] = useState<Audit | null>(null)
  const [deployments, setDeployments] = useState<Deployment[] | null>(null)
  const [monitors, setMonitors] = useState<Monitor[] | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')
  const owner = isOwnerSession()

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label); setErr(''); setNote('')
    try { await fn() } catch (e: any) { setErr(e?.message || 'Request failed') }
    setBusy('')
  }

  if (!project) {
    return (
      <div className="h-full overflow-y-auto p-4 text-sm text-zinc-500">
        <h2 className="mb-2 text-sm font-semibold text-zinc-300">Health</h2>
        No active app. Pick or add one in Apps.
      </div>
    )
  }

  return (
    <div className="h-full space-y-4 overflow-y-auto p-4 text-sm">
      <div>
        <h2 className="font-semibold">{project.name}</h2>
        {project.github_repo && <div className="break-words font-mono text-xs text-zinc-500">{project.github_repo}</div>}
        {project.live_url && <a className="break-words font-mono text-xs text-emerald-400 underline" href={project.live_url} target="_blank" rel="noreferrer">{project.live_url}</a>}
        <div className="mt-1 text-xs text-zinc-500">
          {project.last_score != null ? `${project.last_score}/100 ${project.last_status || ''}` : 'Not audited yet'}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={!!busy} onClick={() => run('audit', async () => { setAudit(await api.audit()); onAudited() })}>
          {busy === 'audit' ? 'Auditing...' : 'Run audit'}
        </button>
        <button className="btn-ghost" disabled={!!busy} onClick={() => run('deps', async () => setDeployments(await api.deployments()))}>
          {busy === 'deps' ? 'Loading...' : 'Deployments'}
        </button>
        <button className="btn-ghost" disabled={!!busy} onClick={() => run('uptime', async () => setMonitors(await api.uptime()))}>
          {busy === 'uptime' ? 'Loading...' : 'Uptime'}
        </button>
      </div>

      {owner && (
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost" disabled={!!busy} onClick={() => run('tg', async () => { await api.tgSetup(); setNote('Telegram webhook registered.') })}>
            Set up Telegram webhook
          </button>
          <button className="btn-ghost" disabled={!!busy} onClick={() => run('uphook', async () => { await api.uptimeWebhook(); setNote('UptimeRobot alert webhook registered.') })}>
            Register Uptime webhook
          </button>
        </div>
      )}

      {err && <div role="alert" className="rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-xs text-red-200">{err}</div>}
      {note && <div className="rounded-md border border-emerald-800 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200">{note}</div>}

      {audit && (
        <div>
          <div className="font-semibold">{audit.score}/100 ({audit.status})</div>
          {audit.findings.length === 0
            ? <div className="text-xs text-zinc-400">No issues found.</div>
            : <ul className="mt-1 space-y-1 text-xs text-zinc-300">{audit.findings.map((f, i) => <li key={i}>- {f.severity.toUpperCase()}: {f.message} (-{f.penalty})</li>)}</ul>}
        </div>
      )}

      {deployments && (
        <div>
          <div className="font-semibold">Deployments</div>
          {deployments.length === 0 ? <div className="text-xs text-zinc-400">None found.</div> : (
            <ul className="mt-1 space-y-1 font-mono text-[11px] text-zinc-300">
              {deployments.map((d) => <li key={d.id}>{d.state || ''} {d.url || ''} {d.commit ? `- ${d.commit}` : ''}</li>)}
            </ul>
          )}
        </div>
      )}

      {monitors && (
        <div>
          <div className="font-semibold">Uptime monitors</div>
          {monitors.length === 0 ? <div className="text-xs text-zinc-400">None found.</div> : (
            <ul className="mt-1 space-y-1 text-xs text-zinc-300">
              {monitors.map((m) => <li key={m.id}>{m.name}: {m.status}{m.uptime_24h ? ` (24h ${m.uptime_24h}%)` : ''}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
