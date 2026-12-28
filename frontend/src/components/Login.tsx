import { useState } from 'react'
import { api, clearToken, setToken } from '../api'

type Mode = 'code' | 'owner'

export default function Login({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<Mode>('code')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [token, setLocalToken] = useState('')
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const fail = (e: any) => { clearToken(); setErr(e?.message || 'Something went wrong') }
  const finish = async () => { await api.state(); onDone() }

  const requestCode = async () => {
    if (!email.trim() || busy) return
    setErr(''); setNote(''); setBusy(true)
    try {
      const r = await api.requestCode(email.trim())
      setNote(r.message + ' The code expires in 15 minutes.')
      setStep('code')
    } catch (e: any) { setErr(e?.message || 'Could not send a code') }
    setBusy(false)
  }

  const verifyCode = async () => {
    if (code.trim().length < 6 || busy) return
    setErr(''); setBusy(true)
    try {
      const r = await api.verifyCode(email.trim(), code.trim())
      setToken(r.token)
      await finish()
    } catch (e: any) { fail(e) }
    setBusy(false)
  }

  const ownerLogin = async () => {
    const t = token.trim()
    if (!t || busy) return
    setErr(''); setBusy(true)
    setToken(t)
    try { await finish() } catch (e: any) { fail(e) }
    setBusy(false)
  }

  const switchMode = (m: Mode) => { setMode(m); setErr(''); setNote(''); setStep('email'); setCode('') }

  return (
    <div className="grid min-h-full place-items-center p-4">
      <main className="animate-pop w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 shadow-2xl shadow-black/40">
        <div className="flex flex-col items-center text-center">
          <svg width="44" height="44" viewBox="0 0 512 512" aria-hidden="true" className="mb-3">
            <circle cx="256" cy="256" r="190" fill="none" stroke="#10b981" strokeWidth="42" />
            <path d="M168 260 l64 64 l116 -140" fill="none" stroke="#10b981" strokeWidth="52" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <h1 className="text-lg font-semibold tracking-tight">AppSupervisor</h1>
          <p className="mt-1 text-xs text-zinc-500">Sign in to continue</p>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-1 rounded-lg border border-zinc-800 bg-zinc-950/60 p-1" role="group" aria-label="Sign-in method">
          <button type="button" aria-pressed={mode === 'code'} onClick={() => switchMode('code')}
            className={`rounded-md px-3 py-1.5 text-sm transition ${mode === 'code' ? 'bg-emerald-600 font-medium text-white' : 'text-zinc-400 hover:text-zinc-100'}`}>
            Email code
          </button>
          <button type="button" aria-pressed={mode === 'owner'} onClick={() => switchMode('owner')}
            className={`rounded-md px-3 py-1.5 text-sm transition ${mode === 'owner' ? 'bg-emerald-600 font-medium text-white' : 'text-zinc-400 hover:text-zinc-100'}`}>
            Owner token
          </button>
        </div>

        {mode === 'code' ? (
          <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); step === 'email' ? requestCode() : verifyCode() }}>
            <div>
              <label htmlFor="login-email" className="mb-1 block text-xs text-zinc-400">Email address</label>
              <input id="login-email" className="input" type="email" autoComplete="email" inputMode="email"
                placeholder="you@example.com" value={email} disabled={step === 'code'}
                onChange={(e) => setEmail(e.target.value)} />
            </div>
            {step === 'code' && (
              <div>
                <label htmlFor="login-code" className="mb-1 block text-xs text-zinc-400">6-digit code from your email</label>
                <input id="login-code" className="input text-center font-mono text-lg tracking-[0.4em]" type="text"
                  autoComplete="one-time-code" inputMode="numeric" maxLength={6} placeholder="······" value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
                <button type="button" className="mt-1 text-xs text-zinc-500 underline hover:text-zinc-300"
                  onClick={() => { setStep('email'); setCode('') }}>
                  Use a different email
                </button>
              </div>
            )}
            <button type="submit" className="btn-primary w-full" disabled={busy || (step === 'email' ? !email.trim() : code.length < 6)}>
              {busy ? 'Working…' : step === 'email' ? 'Send me a code' : 'Verify & sign in'}
            </button>
            <p className="text-center text-[11px] leading-relaxed text-zinc-600">
              Only emails the owner has allowed can sign in. No account yet? Ask the owner to invite you.
            </p>
          </form>
        ) : (
          <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); ownerLogin() }}>
            <div>
              <label htmlFor="owner-token" className="mb-1 block text-xs text-zinc-400">Owner access token</label>
              <input id="owner-token" className="input font-mono" type="password" autoComplete="current-password"
                placeholder="APP_ACCESS_TOKEN" value={token} onChange={(e) => setLocalToken(e.target.value)} />
            </div>
            <button type="submit" className="btn-primary w-full" disabled={busy || !token.trim()}>
              {busy ? 'Checking…' : 'Unlock as owner'}
            </button>
          </form>
        )}

        {note && <div aria-live="polite" className="mt-3 rounded-md border border-emerald-800 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200">{note}</div>}
        {err && <div role="alert" className="mt-3 rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-xs text-red-200">{err}</div>}
      </main>
    </div>
  )
}
