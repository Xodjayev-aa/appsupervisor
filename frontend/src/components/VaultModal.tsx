import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import type { AccessUser, InviteResult, ProviderPreset, SettingField } from '../types'

interface FieldDef { key: string; label: string; secret?: boolean; placeholder?: string; testService?: string }

const FIELDS: FieldDef[] = [
  { key: 'ai_api_key', label: 'AI API key (Groq / OpenAI-compatible)', secret: true, testService: 'ai' },
  { key: 'ai_base_url', label: 'AI base URL', placeholder: 'https://api.groq.com/openai/v1' },
  { key: 'planner_model', label: 'Planner model', placeholder: 'openai/gpt-oss-120b' },
  { key: 'coder_model', label: 'Coder model', placeholder: 'openai/gpt-oss-120b' },
  { key: 'github_token', label: 'GitHub token (PAT)', secret: true, testService: 'github' },
  { key: 'vercel_token', label: 'Vercel token', secret: true, testService: 'vercel' },
  { key: 'vercel_team_id', label: 'Vercel team ID (optional)' },
  { key: 'uptime_api_key', label: 'UptimeRobot API key', secret: true, testService: 'uptime' },
  { key: 'telegram_bot_token', label: 'Telegram bot token', secret: true, testService: 'telegram' },
  { key: 'telegram_user_id', label: 'Telegram user ID (owner)' },
  { key: 'resend_api_key', label: 'Resend API key (sends login codes by email)', secret: true, testService: 'resend' },
  { key: 'mail_from', label: 'Email “from” address (legacy fallback for Resend)', placeholder: 'AppSupervisor Login <login@yourdomain.com>' },
  { key: 'resend_from_email', label: 'Resend “from” email (agent mail + alerts)', placeholder: 'AppSupervisor <alerts@yourdomain.com>' },
  { key: 'owner_email', label: 'Owner email (critical downtime alerts)', placeholder: 'you@example.com' },
]

// Mirror of api/_lib/connections.py PRESETS (server sends the canonical list as _presets).
const FALLBACK_PRESETS: ProviderPreset[] = [
  { id: 'groq', name: 'Groq (Fast Free)', base_url: 'https://api.groq.com/openai/v1', planner_model: 'openai/gpt-oss-120b', coder_model: 'openai/gpt-oss-120b' },
  { id: 'gemini', name: 'Google AI Studio / Gemini (Free)', base_url: 'https://generativelanguage.googleapis.com/v1beta/openai', planner_model: 'gemini-2.5-flash', coder_model: 'gemini-2.5-pro' },
  { id: 'openrouter', name: 'OpenRouter (Free Coding Models)', base_url: 'https://openrouter.ai/api/v1', planner_model: 'meta-llama/llama-3.3-70b-instruct:free', coder_model: 'qwen/qwen-2.5-coder-32b-instruct:free' },
]

type SettingsResp = Record<string, SettingField | { supabase: boolean }>

export default function VaultModal({ onClose }: { onClose: () => void }) {
  const [settings, setSettings] = useState<SettingsResp>({})
  const [values, setValues] = useState<Record<string, string>>({})
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')
  const [invites, setInvites] = useState<AccessUser[]>([])
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteResult, setInviteResult] = useState<InviteResult | null>(null)

  const load = useCallback(async () => {
    try { setSettings(await api.settings()); setErr('') }
    catch (e: any) { setErr(e?.message || 'Failed to load settings') }
    try { setInvites(await api.invites()) } catch { /* owner-only; ignore in non-owner contexts */ }
  }, [])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const invite = async () => {
    const email = inviteEmail.trim()
    if (!email || busy) return
    setBusy('invite'); setErr(''); setNote(''); setInviteResult(null)
    try {
      const r = await api.createInvite(email)
      setInviteResult(r)
      setInviteEmail('')
      if (r.email_sent) setNote(`Access code emailed to ${r.email}.`)
      await load()
    } catch (e: any) { setErr(e?.message || 'Invite failed') }
    setBusy('')
  }

  const revoke = async (email: string) => {
    setBusy(`revoke:${email}`); setErr('')
    try { await api.revokeInvite(email); await load() }
    catch (e: any) { setErr(e?.message || 'Revoke failed') }
    setBusy('')
  }

  const field = (key: string): SettingField | undefined => {
    const v = settings[key]
    return v && 'set' in v ? (v as SettingField) : undefined
  }
  const supabaseOk = ((settings._env as { supabase?: boolean } | undefined)?.supabase) ?? false
  const presets = ((settings as Record<string, unknown>)['_presets'] as ProviderPreset[] | undefined)?.length
    ? ((settings as Record<string, unknown>)['_presets'] as ProviderPreset[])
    : FALLBACK_PRESETS

  const applyPreset = (p: ProviderPreset) => {
    setValues((v) => ({ ...v, ai_base_url: p.base_url, planner_model: p.planner_model, coder_model: p.coder_model }))
    setErr(''); setNote(`${p.name} preset filled in below — paste that provider's API key into “AI API key”, then Save all.${p.note ? ` ${p.note}` : ''}`)
  }

  const save = async (body: Record<string, string | null>, label: string) => {
    setBusy(label); setErr(''); setNote('')
    try { await api.saveSettings(body); setValues({}); setNote(`Saved (${label}).`); await load() }
    catch (e: any) { setErr(e?.message || 'Save failed') }
    setBusy('')
  }

  const saveAll = () => {
    const body: Record<string, string> = {}
    for (const f of FIELDS) { const v = values[f.key]?.trim(); if (v) body[f.key] = v }
    if (Object.keys(body).length) save(body, 'save-all')
  }

  const test = async (svc: string) => {
    setBusy(`test:${svc}`); setErr(''); setNote('')
    try {
      const r = await api.test(svc)
      if (r.ok) setNote(`${svc}: OK — ${r.detail}`); else setErr(`${svc}: ${r.detail}`)
    } catch (e: any) { setErr(e?.message || 'Test failed') }
    setBusy('')
  }

  return (
    <div className="animate-fade fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Vault settings" className="animate-pop max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 p-4" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold">Vault — BYOK settings</h2>
          <button className="rounded-md px-2 py-1 text-sm text-zinc-400 transition hover:text-zinc-100" onClick={onClose} aria-label="Close vault">Close</button>
        </div>
        <div className={`mb-3 rounded-md border px-3 py-2 text-xs ${supabaseOk ? 'border-emerald-800 bg-emerald-950/40 text-emerald-200' : 'border-red-900 bg-red-950/40 text-red-200'}`}>
          Supabase env: {supabaseOk ? 'configured' : 'NOT configured — set SUPABASE_URL + SUPABASE_SERVICE_KEY in Vercel (see README)'}
          <button className="ml-2 underline" disabled={!!busy} onClick={() => test('supabase')}>Test</button>
        </div>
        <section aria-label="AI provider presets" className="mb-3 rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
          <div className="text-xs font-medium text-zinc-300">AI provider presets — 1 click fills base URL + models</div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {presets.map((p) => (
              <button key={p.id} type="button" className="btn-ghost !px-2.5 !py-1 text-xs" onClick={() => applyPreset(p)} title={`${p.planner_model} / ${p.coder_model}`}>
                {p.name}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-600">Then paste that provider's API key above and press “Save all”. Arena Compare in chat lets you A/B two models.</p>
        </section>
        {err && <div role="alert" className="mb-3 rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-xs text-red-200">{err}</div>}
        {note && <div className="mb-3 rounded-md border border-emerald-800 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200">{note}</div>}
        <div className="space-y-3">
          {FIELDS.map((f) => {
            const cur = field(f.key)
            return (
              <div key={f.key}>
                <label htmlFor={`setting-${f.key}`} className="mb-1 flex items-center justify-between text-xs text-zinc-400">
                  <span>{f.label}</span>
                  <span className="font-mono">{cur?.set ? `set ${cur.hint || ''}` : 'not set'}</span>
                </label>
                <div className="flex gap-2">
                  <input id={`setting-${f.key}`} className="input font-mono" type={f.secret ? 'password' : 'text'} autoComplete="off"
                    placeholder={cur?.set && f.secret ? '•••••••• (leave blank = unchanged)' : (f.placeholder || (!f.secret && cur?.value) || '')}
                    value={values[f.key] || ''}
                    onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
                  <button className="btn-ghost shrink-0" disabled={!!busy} onClick={() => save({ [f.key]: values[f.key]?.trim() || '' }, f.key)}>Save</button>
                  {cur?.set && <button className="btn-ghost shrink-0 text-red-300" disabled={!!busy} onClick={() => save({ [f.key]: null }, `clear:${f.key}`)}>Clear</button>}
                  {f.testService && <button className="btn-ghost shrink-0" disabled={!!busy} onClick={() => test(f.testService!)}>{busy === `test:${f.testService}` ? '...' : 'Test'}</button>}
                </div>
              </div>
            )
          })}
        </div>
        <button className="btn-primary mt-4 w-full" disabled={!!busy} onClick={saveAll}>Save all filled fields</button>

        <section aria-labelledby="allowed-people-heading" className="mt-6 rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
          <h3 id="allowed-people-heading" className="text-sm font-semibold">Allowed people</h3>
          <p className="mt-1 text-xs leading-relaxed text-zinc-500">
            Invite an email and they get a 6-digit login code (15 minutes, 5 tries) in a professional-looking email
            from the “from” address above. No new account needed — just set that address to your own verified domain
            (e.g. AppSupervisor Login &lt;login@your-domain.com&gt;). Until a domain is verified, Resend's default sender only
            delivers to your own inbox, so the code is shown to you here to forward yourself. Invited users can use the
            app/chat, but cannot open this Vault or change keys.
          </p>
          <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); invite() }}>
            <label htmlFor="invite-email" className="sr-only">Email to allow</label>
            <input id="invite-email" className="input" type="email" autoComplete="off" placeholder="person@example.com"
              value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} />
            <button type="submit" className="btn-primary shrink-0" disabled={!!busy || !inviteEmail.trim()}>
              {busy === 'invite' ? 'Sending…' : 'Invite'}
            </button>
          </form>
          {inviteResult && !inviteResult.email_sent && inviteResult.code && (
            <div role="alert" className="mt-3 rounded-md border border-amber-800 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
              No email was sent ({inviteResult.detail || 'no email provider configured'}). Give this code to{' '}
              <strong>{inviteResult.email}</strong> yourself — it expires in {inviteResult.expires_minutes} minutes:
              <div className="mt-1 select-all text-center font-mono text-xl font-bold tracking-[0.3em] text-amber-100">{inviteResult.code}</div>
            </div>
          )}
          {invites.length > 0 && (
            <ul className="mt-3 space-y-1">
              {invites.map((u) => (
                <li key={u.email} className="flex items-center justify-between rounded-md bg-zinc-950/60 px-2 py-1.5 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate">{u.email}</span>
                    <span className="block text-[11px] text-zinc-500">
                      {u.revoked ? 'revoked' : 'allowed'}{u.last_login_at ? ` · last login ${new Date(u.last_login_at).toLocaleDateString()}` : ' · never logged in'}
                    </span>
                  </span>
                  {!u.revoked && (
                    <button className="btn-ghost ml-2 shrink-0 text-xs text-red-300" disabled={!!busy}
                      aria-label={`Revoke access for ${u.email}`} onClick={() => revoke(u.email)}>
                      {busy === `revoke:${u.email}` ? '…' : 'Revoke'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <p className="mt-3 text-[11px] leading-relaxed text-zinc-500">
          Secrets are write-only here and encrypted at rest in Supabase (key derived from APP_ACCESS_TOKEN): the server never returns them, only a hint (last 4 chars). Blank = unchanged, Clear = delete.
          After saving the Telegram bot token + your user ID, use “Set up Telegram webhook” in Health (or the README setWebhook URL).
        </p>
      </div>
    </div>
  )
}
