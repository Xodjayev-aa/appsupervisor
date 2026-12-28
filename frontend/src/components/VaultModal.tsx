import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import type { SettingField } from '../types'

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
]

type SettingsResp = Record<string, SettingField | { supabase: boolean }>

export default function VaultModal({ onClose }: { onClose: () => void }) {
  const [settings, setSettings] = useState<SettingsResp>({})
  const [values, setValues] = useState<Record<string, string>>({})
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    try { setSettings(await api.settings()); setErr('') }
    catch (e: any) { setErr(e?.message || 'Failed to load settings') }
  }, [])

  useEffect(() => { load() }, [load])

  const field = (key: string): SettingField | undefined => {
    const v = settings[key]
    return v && 'set' in v ? (v as SettingField) : undefined
  }
  const supabaseOk = ((settings._env as { supabase?: boolean } | undefined)?.supabase) ?? false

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
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 p-4" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold">Vault — BYOK settings</h2>
          <button className="text-sm text-zinc-400 hover:text-zinc-100" onClick={onClose}>Close</button>
        </div>
        <div className={`mb-3 rounded-md border px-3 py-2 text-xs ${supabaseOk ? 'border-emerald-800 bg-emerald-950/40 text-emerald-200' : 'border-red-900 bg-red-950/40 text-red-200'}`}>
          Supabase env: {supabaseOk ? 'configured' : 'NOT configured — set SUPABASE_URL + SUPABASE_SERVICE_KEY in Vercel (see README)'}
          <button className="ml-2 underline" disabled={!!busy} onClick={() => test('supabase')}>Test</button>
        </div>
        {err && <div role="alert" className="mb-3 rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-xs text-red-200">{err}</div>}
        {note && <div className="mb-3 rounded-md border border-emerald-800 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200">{note}</div>}
        <div className="space-y-3">
          {FIELDS.map((f) => {
            const cur = field(f.key)
            return (
              <div key={f.key}>
                <label className="mb-1 flex items-center justify-between text-xs text-zinc-400">
                  <span>{f.label}</span>
                  <span className="font-mono">{cur?.set ? `set ${cur.hint || ''}` : 'not set'}</span>
                </label>
                <div className="flex gap-2">
                  <input className="input font-mono" type={f.secret ? 'password' : 'text'} autoComplete="off"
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
        <p className="mt-3 text-[11px] leading-relaxed text-zinc-500">
          Secrets are write-only here: the server never returns them, only a hint (last 4 chars). Blank = unchanged, Clear = delete.
          After saving the Telegram bot token + your user ID, use “Set up Telegram webhook” in Health (or the README setWebhook URL).
        </p>
      </div>
    </div>
  )
}
