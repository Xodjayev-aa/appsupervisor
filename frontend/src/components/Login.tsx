import { useState } from 'react'
import { api, clearToken, setToken } from '../api'
import AppSupervisorLogo from './AppSupervisorLogo'

type Mode = 'code' | 'owner'
type Step = 'email' | 'code'

export default function Login({ onDone, onDemo }: { onDone: () => void; onDemo?: () => void }) {
  // Invited people arrive from the email button link: ?email=...&step=code
  const [params] = useState(() => new URLSearchParams(window.location.search))
  const prefilledEmail = params.get('email') || ''
  const fromLink = prefilledEmail !== '' && params.get('step') === 'code'

  const [mode, setMode] = useState<Mode>('code')
  const [email, setEmail] = useState(prefilledEmail)
  const [code, setCode] = useState('')
  const [step, setStep] = useState<Step>(fromLink ? 'code' : 'email')
  const [token, setLocalToken] = useState('')
  const [err, setErr] = useState('')
  const [note, setNote] = useState(fromLink
    ? 'Your email was filled in from the email link. Enter the 6-digit code from that email — or resend a fresh code below.'
    : '')
  const [busy, setBusy] = useState(false)

  const fail = (e: any) => { clearToken(); setErr(e?.message || 'Something went wrong') }
  const finish = async () => {
    window.history.replaceState({}, '', window.location.pathname)
    await api.state(); onDone()
  }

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

  const switchMode = (m: Mode) => { setMode(m); setErr(''); setNote('') }

  return (
    <div className="grid min-h-full place-items-center p-4">
      <main className="animate-pop w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6 shadow-2xl shadow-black/50 backdrop-blur">
        <div className="flex flex-col items-center text-center">
          <AppSupervisorLogo size={56} className="mb-3" />
          <h1 className="text-lg font-semibold tracking-tight">Sign in to AppSupervisor</h1>
          <p className="mt-1 text-xs leading-relaxed text-zinc-500">
            {mode === 'owner'
              ? 'Developer access token (APP_ACCESS_TOKEN).'
              : step === 'email'
                ? "Enter your email and we'll send you a 6-digit login code."
                : 'Enter the 6-digit code we emailed you to finish signing in.'}
          </p>
        </div>

        {mode === 'code' ? (
          <>
            <p className="mt-4 text-[11px] font-medium uppercase tracking-wide text-emerald-400/80" aria-live="polite">
              Step {step === 'email' ? 1 : 2} of 2 · {step === 'email' ? 'Your email' : 'The code'}
            </p>
            <form className="mt-2 space-y-3" onSubmit={(e) => { e.preventDefault(); step === 'email' ? requestCode() : verifyCode() }}>
              <div>
                <label htmlFor="login-email" className="mb-1 block text-xs text-zinc-400">Email address</label>
                <input id="login-email" className="input" type="email" autoComplete="email" inputMode="email"
                  placeholder="you@example.com" value={email} disabled={step === 'code'} autoFocus={step === 'email'}
                  onChange={(e) => setEmail(e.target.value)} />
              </div>
              {step === 'code' && (
                <div>
                  <label htmlFor="login-code" className="mb-1 block text-xs text-zinc-400">6-digit code from your email</label>
                  <input id="login-code" className="input text-center font-mono text-lg tracking-[0.4em]" type="text"
                    autoComplete="one-time-code" inputMode="numeric" maxLength={6} placeholder="······" value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
                  <div className="mt-1.5 flex items-center justify-between text-xs">
                    <button type="button" className="text-zinc-500 underline hover:text-zinc-300"
                      onClick={() => { setStep('email'); setCode(''); setNote('') }}>
                      Use a different email
                    </button>
                    <button type="button" className="text-emerald-400 underline hover:text-emerald-300 disabled:opacity-50"
                      disabled={busy} onClick={requestCode}>
                      Resend a new code
                    </button>
                  </div>
                </div>
              )}
              <button type="submit" className="btn-primary w-full" disabled={busy || (step === 'email' ? !email.trim() : code.length < 6)}>
                {busy ? 'Working…' : step === 'email' ? 'Email me a login code' : 'Verify & sign in'}
              </button>
              <p className="text-center text-[11px] leading-relaxed text-zinc-600">
                {step === 'email'
                  ? 'Any email works — we’ll send a 6-digit code to the address you enter. No invite needed.'
                  : "Didn't get it? Check spam / promotions, correct the email above, or resend a new code."}
              </p>
            </form>
            <div className="mt-5 border-t border-zinc-800 pt-4 text-center">
              <button type="button" className="text-xs text-zinc-500 underline hover:text-zinc-300" onClick={() => switchMode('owner')}>
                I'm the developer — sign in with access token
              </button>
            </div>
          </>
        ) : (
          <>
            <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); ownerLogin() }}>
              <div>
                <label htmlFor="owner-token" className="mb-1 block text-xs text-zinc-400">Developer access token</label>
                <input id="owner-token" className="input font-mono" type="password" autoComplete="current-password"
                  placeholder="APP_ACCESS_TOKEN" value={token} onChange={(e) => setLocalToken(e.target.value)} />
              </div>
              <button type="submit" className="btn-primary w-full" disabled={busy || !token.trim()}>
                {busy ? 'Checking…' : 'Unlock as developer'}
              </button>
            </form>
            <div className="mt-5 border-t border-zinc-800 pt-4 text-center">
              <button type="button" className="text-xs text-zinc-500 underline hover:text-zinc-300" onClick={() => switchMode('code')}>
                ← Back to email code sign-in
              </button>
            </div>
          </>
        )}

        {onDemo && (
          <div className="mt-5 border-t border-zinc-800 pt-4">
            <button
              type="button"
              className="btn-ghost w-full !border-cyan-800 !text-cyan-200 hover:!border-cyan-500"
              onClick={onDemo}
            >
              🎮 Launch Interactive Demo — no API keys needed
            </button>
            <p className="mt-1.5 text-center text-[11px] leading-relaxed text-zinc-600">
              Simulated repos, a failed Vercel build, and the crash → Telegram fix flow, entirely in your browser.
            </p>
          </div>
        )}

        {note && <div aria-live="polite" className="mt-3 rounded-md border border-emerald-800 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200">{note}</div>}
        {err && <div role="alert" className="mt-3 rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-xs text-red-200">{err}</div>}
      </main>
    </div>
  )
}
