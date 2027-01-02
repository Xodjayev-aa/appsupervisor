import { useState } from 'react'
import { api, isOwnerSession } from '../api'
import type { Audit, Deployment, Monitor, Project, WorkspaceMode } from '../types'
import VercelPanel from './VercelPanel'

export default function Inspector({ project, onAudited, mode = 'studio' }: { project?: Project; onAudited: () => void; mode?: WorkspaceMode }) {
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

  const scoreTone = project.last_score == null ? 'text-zinc-500' : project.last_score >= 80 ? 'text-emerald-400' : project.last_score >= 50 ? 'text-amber-400' : 'text-red-400'
  const sevClasses = (sev: string) =>
    sev === 'critical' ? 'bg-red-600/15 text-red-300 ring-red-700/50'
    : sev === 'high' ? 'bg-amber-600/15 text-amber-300 ring-amber-700/50'
    : sev === 'medium' ? 'bg-sky-600/15 text-sky-300 ring-sky-700/50'
    : 'bg-zinc-600/20 text-zinc-300 ring-zinc-600/50'

  return (
    <div className="h-full space-y-3 overflow-y-auto p-3 text-sm">
      {mode === 'studio' && <VercelPanel project={project} />}
      <section className="card" aria-label="Active app">
        <h2 className="truncate font-semibold">{project.name}</h2>
        {project.github_repo && <div className="break-words font-mono text-xs text-zinc-500">{project.github_repo}</div>}
        {project.live_url && <a className="break-words font-mono text-xs text-emerald-400 underline" href={project.live_url} target="_blank" rel="noreferrer">{project.live_url}</a>}
        <div className="mt-2 flex items-baseline gap-2">
          {project.last_score != null ? (
            <>
              <span className={`text-2xl font-bold ${scoreTone}`}>{project.last_score}<span className="text-sm font-medium text-zinc-500">/100</span></span>
              <span className="text-xs capitalize text-zinc-400">{project.last_status || ''}</span>
            </>
          ) : (
            <span className="text-xs text-zinc-500">Not audited yet</span>
          )}
        </div>
      </section>

      <section className="card" aria-label="Actions">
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
          <div className="mt-2 flex flex-wrap gap-2 border-t border-zinc-800 pt-3">
            <button className="btn-ghost" disabled={!!busy} onClick={() => run('tg', async () => { await api.tgSetup(); setNote('Telegram webhook + command menu registered. Open the bot and press / for commands.') })}>
              Set up Telegram webhook
            </button>
            <button className="btn-ghost" disabled={!!busy} onClick={() => run('uphook', async () => { await api.uptimeWebhook(); setNote('UptimeRobot alert webhook registered.') })}>
              Register Uptime webhook
            </button>
            <button className="btn-ghost" disabled={!!busy} onClick={() => run('vhook', async () => { await api.vercelWebhookSetup(); setNote('Vercel deployment.error webhook registered — failed builds now trigger instant crash triage on Telegram.') })}>
              Register Vercel crash webhook
            </button>
          </div>
        )}
      </section>

      {err && <div role="alert" className="rounded-xl border border-red-900 bg-red-950/40 px-3 py-2 text-xs text-red-200">{err}</div>}
      {note && <div className="rounded-xl border border-emerald-800 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200">{note}</div>}

      {audit && (
        <section className="card" aria-label="Audit results">
          <div className="font-semibold">{audit.score}/100 ({audit.status})</div>
          {audit.findings.length === 0
            ? <div className="mt-1 text-xs text-zinc-400">No issues found.</div>
            : (
              <ul className="mt-2 space-y-1.5">
                {audit.findings.map((f, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs text-zinc-300">
                    <span className={`mt-px shrink-0 rounded-full px-1.5 py-px text-[10px] font-semibold uppercase ring-1 ${sevClasses(f.severity)}`}>{f.severity}</span>
                    <span className="min-w-0 flex-1">{f.message} <span className="text-zinc-500">(-{f.penalty})</span></span>
                  </li>
                ))}
              </ul>
            )}
        </section>
      )}

      {deployments && (
        <section className="card" aria-label="Deployments">
          <div className="font-semibold">Deployments</div>
          {deployments.length === 0 ? <div className="mt-1 text-xs text-zinc-400">None found.</div> : (
            <ul className="mt-2 space-y-1.5 font-mono text-[11px] text-zinc-300">
              {deployments.map((d) => <li key={d.id} className="break-words">{d.state || ''} {d.url || ''} {d.commit ? `- ${d.commit}` : ''}</li>)}
            </ul>
          )}
        </section>
      )}

      {monitors && (
        <section className="card" aria-label="Uptime monitors">
          <div className="font-semibold">Uptime monitors</div>
          {monitors.length === 0 ? <div className="mt-1 text-xs text-zinc-400">None found.</div> : (
            <ul className="mt-2 space-y-1.5 text-xs text-zinc-300">
              {monitors.map((m) => (
                <li key={m.id} className="flex items-center gap-2">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${m.status === 'up' ? 'bg-emerald-400' : m.status === 'down' ? 'bg-red-400' : 'bg-zinc-500'}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{m.name}: {m.status}{m.uptime_24h ? ` (24h ${m.uptime_24h}%)` : ''}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}
