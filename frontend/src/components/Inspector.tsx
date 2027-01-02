import { useEffect, useState } from 'react'
import { Activity, BellRing, RefreshCw, Rocket, Send, Webhook, Zap } from 'lucide-react'
import { api, isOwnerSession } from '../api'
import type { Audit, Monitor, Project, WorkspaceMode } from '../types'
import VercelPanel from './VercelPanel'

type InspectorTab = 'vercel' | 'health'

export default function Inspector({ project, onAudited, mode = 'studio' }: { project?: Project; onAudited: () => void; mode?: WorkspaceMode }) {
  const [tab, setTab] = useState<InspectorTab>(mode === 'studio' ? 'vercel' : 'health')
  const [audit, setAudit] = useState<Audit | null>(null)
  const [monitors, setMonitors] = useState<Monitor[] | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')
  const owner = isOwnerSession()

  useEffect(() => { setTab(mode === 'studio' ? 'vercel' : 'health') }, [mode])

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label); setErr(''); setNote('')
    try { await fn() } catch (e: any) { setErr(e?.message || 'Request failed') }
    setBusy('')
  }

  const tabBar = (
    <div className="flex items-center justify-between gap-2">
      <div className="segmented" role="tablist" aria-label="Inspector tabs">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'vercel'}
          onClick={() => setTab('vercel')}
          className={`segmented-btn ${tab === 'vercel' ? 'segmented-btn-active' : ''}`}
        >
          <Rocket size={14} strokeWidth={1.75} aria-hidden="true" />
          Vercel
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'health'}
          onClick={() => setTab('health')}
          className={`segmented-btn ${tab === 'health' ? 'segmented-btn-active' : ''}`}
        >
          <Activity size={14} strokeWidth={1.75} aria-hidden="true" />
          Health &amp; Webhooks
        </button>
      </div>
    </div>
  )

  if (!project) {
    return (
      <div className="h-full space-y-3 overflow-y-auto p-3 text-sm">
        {tabBar}
        <p className="text-xs leading-relaxed text-zinc-500">No active app. Pick or add one in Apps.</p>
      </div>
    )
  }

  const scoreTone = project.last_score == null ? 'text-zinc-500' : project.last_score >= 80 ? 'text-emerald-400' : project.last_score >= 50 ? 'text-amber-400' : 'text-red-400'
  const sevClasses = (sev: string) =>
    sev === 'critical' ? 'bg-red-500/10 text-red-300 ring-red-500/25'
    : sev === 'high' ? 'bg-amber-500/10 text-amber-300 ring-amber-500/25'
    : sev === 'medium' ? 'bg-sky-500/10 text-sky-300 ring-sky-500/25'
    : 'bg-white/[0.04] text-zinc-400 ring-white/[0.08]'

  return (
    <div className="h-full space-y-3 overflow-y-auto p-3 text-sm">
      {tabBar}

      {err && <div role="alert" className="rounded-xl border border-red-500/25 bg-red-500/[0.08] px-3 py-2 text-xs text-red-200">{err}</div>}
      {note && <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.08] px-3 py-2 text-xs text-emerald-200">{note}</div>}

      {tab === 'vercel' ? (
        <VercelPanel project={project} />
      ) : (
        <>
          <section className="card" aria-label="Active app health">
            <h2 className="truncate font-semibold tracking-[-0.01em]">{project.name}</h2>
            {project.github_repo && <div className="break-words font-mono text-[11px] text-zinc-500">{project.github_repo}</div>}
            {project.live_url && (
              <a className="break-words font-mono text-[11px] text-emerald-300 underline decoration-emerald-500/30 underline-offset-2" href={project.live_url} target="_blank" rel="noreferrer">
                {project.live_url}
              </a>
            )}
            <div className="mt-2 flex items-baseline gap-2">
              {project.last_score != null ? (
                <>
                  <span className={`text-2xl font-bold tracking-tight ${scoreTone}`}>{project.last_score}<span className="text-sm font-medium text-zinc-500">/100</span></span>
                  <span className="text-xs capitalize text-zinc-400">{project.last_status || ''}</span>
                </>
              ) : (
                <span className="text-xs text-zinc-500">Not audited yet</span>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn-primary !px-3 !py-1.5 text-xs" disabled={!!busy} onClick={() => run('audit', async () => { setAudit(await api.audit()); onAudited() })}>
                <Activity size={14} strokeWidth={1.75} aria-hidden="true" />
                {busy === 'audit' ? 'Auditing…' : 'Run audit'}
              </button>
              <button className="btn-ghost !px-3 !py-1.5 text-xs" disabled={!!busy} onClick={() => run('uptime', async () => setMonitors(await api.uptime()))}>
                <RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />
                {busy === 'uptime' ? 'Loading…' : 'Uptime'}
              </button>
            </div>
          </section>

          {audit && (
            <section className="card" aria-label="Audit results">
              <div className="font-semibold">{audit.score}/100 <span className="text-xs font-normal capitalize text-zinc-400">({audit.status})</span></div>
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

          {owner && (
            <section className="card space-y-1.5" aria-label="Webhooks and alerts">
              <h3 className="mb-1 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-zinc-500">
                <Webhook size={13} strokeWidth={1.75} aria-hidden="true" /> Webhooks &amp; alerts
              </h3>
              <button className="btn-ghost w-full !justify-start !px-2.5 !py-2 text-[13px]" disabled={!!busy}
                onClick={() => run('tgtest', async () => {
                  const r = await api.test('telegram')
                  setNote(r.ok ? `Telegram bot reachable (@${r.detail}). Crash alerts will land in your chat.` : `Telegram test failed: ${r.detail}`)
                })}>
                <Send size={14} strokeWidth={1.75} aria-hidden="true" />
                {busy === 'tgtest' ? 'Testing…' : 'Test Telegram alert'}
              </button>
              <button className="btn-ghost w-full !justify-start !px-2.5 !py-2 text-[13px]" disabled={!!busy}
                onClick={() => run('tg', async () => { await api.tgSetup(); setNote('Telegram webhook + command menu registered. Open the bot and press / for commands.') })}>
                <Send size={14} strokeWidth={1.75} aria-hidden="true" />
                Set up Telegram webhook
              </button>
              <button className="btn-ghost w-full !justify-start !px-2.5 !py-2 text-[13px]" disabled={!!busy}
                onClick={() => run('uphook', async () => { await api.uptimeWebhook(); setNote('UptimeRobot alert webhook registered.') })}>
                <BellRing size={14} strokeWidth={1.75} aria-hidden="true" />
                Register Uptime webhook
              </button>
              <button className="btn-ghost w-full !justify-start !px-2.5 !py-2 text-[13px]" disabled={!!busy}
                onClick={() => run('vhook', async () => { await api.vercelWebhookSetup(); setNote('Vercel deployment.error webhook registered — failed builds now trigger instant crash triage on Telegram.') })}>
                <Zap size={14} strokeWidth={1.75} aria-hidden="true" />
                Register Vercel crash webhook
              </button>
              <p className="pt-1 text-[11px] leading-relaxed text-zinc-600">
                Failed builds and downtime alerts arrive on Telegram instantly; the daily digest is sent by Vercel Cron at 09:00.
              </p>
            </section>
          )}
        </>
      )}
    </div>
  )
}
