import { useState } from 'react'
import { api, clearToken, setToken } from '../api'
import { KeyRound, Mail, Play } from 'lucide-react'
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
    <div className="dot-grid relative grid min-h-full place-items-center overflow-hidden bg-[#09090b] p-4">
      <div className="pointer-events-none absolute -top-40 left-1/2 h-80 w-[560px] -translate-x-1/2 rounded-full bg-emerald-500/10 blur-[100px]" aria-hidden="true" />
      <main className="animate-pop relative w-full max-w-md overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.03] p-7 shadow-pop backdrop-blur-xl">
        <div className="pointer-events-none absolute -top-24 left-1/2 h-48 w-72 -translate-x-1/2 rounded-full bg-emerald-400/10 blur-3xl" aria-hidden="true" />
        <div className="relative flex flex-col items-center text-center">
          <AppSupervisorLogo size={54} className="mb-3" />
          <h1 className="inline-flex items-center gap-2 text-xl font-semibold tracking-[-0.03em] text-zinc-50">
            AppSupervisor
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-px text-[10px] font-semibold leading-4 text-emerald-300">v2</span>
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">
            Autonomous AI DevOps &amp; Uptime Copilot for Student Builders
          </p>
          <p className="mt-1 text-xs text-zinc-600" aria-live="polite">
            {mode === 'owner'
              ? 'Developer access token (APP_ACCESS_TOKEN).'
              : step === 'email'
                ? "Enter your email and we'll send you a 6-digit login code."
                : 'Enter the 6-digit code we emailed you to finish signing in.'}
          </p>
        </div>

        <div className="relative mt-6 flex justify-center">
          <div className="segmented" role="tablist" aria-label="Sign-in method">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'code'}
              onClick={() => switchMode('code')}
              className={`segmented-btn ${mode === 'code' ? 'segmented-btn-active' : ''}`}
            >
              <Mail size={14} strokeWidth={1.75} aria-hidden="true" /> Email code
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'owner'}
              onClick={() => switchMode('owner')}
              className={`segmented-btn ${mode === 'owner' ? 'segmented-btn-active' : ''}`}
            >
              <KeyRound size={14} strokeWidth={1.75} aria-hidden="true" /> Access token
            </button>
          </div>
        </div>

        <div className="relative">
          {mode === 'code' ? (
            <>
              <p className="mt-5 text-[11px] font-medium uppercase tracking-wide text-emerald-400/80" aria-live="polite">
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
                      <button type="button" className="text-zinc-500 underline transition duration-150 hover:text-zinc-300"
                        onClick={() => { setStep('email'); setCode(''); setNote('') }}>
                        Use a different email
                      </button>
                      <button type="button" className="text-emerald-400 underline transition duration-150 hover:text-emerald-300 disabled:opacity-50"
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
            </>
          ) : (
            <form className="mt-5 space-y-3" onSubmit={(e) => { e.preventDefault(); ownerLogin() }}>
              <div>
                <label htmlFor="owner-token" className="mb-1 block text-xs text-zinc-400">Developer access token</label>
                <input id="owner-token" className="input font-mono" type="password" autoComplete="current-password"
                  placeholder="APP_ACCESS_TOKEN" value={token} onChange={(e) => setLocalToken(e.target.value)} autoFocus />
              </div>
              <button type="submit" className="btn-primary w-full" disabled={busy || !token.trim()}>
                {busy ? 'Checking…' : 'Unlock Workspace'}
              </button>
            </form>
          )}

          {onDemo && (
            <div className="mt-6 border-t border-white/[0.07] pt-5">
              <button
                type="button"
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-zinc-100 backdrop-blur transition duration-150 hover:bg-white/[0.08] active:scale-[0.99]"
                onClick={onDemo}
              >
                <Play size={16} strokeWidth={1.75} aria-hidden="true" />
                Try Interactive Demo
              </button>
              <p className="mt-2 text-center text-[11px] leading-relaxed text-zinc-600">
                No API keys needed — simulated repos, a failed Vercel build, and the crash → Telegram fix flow.
              </p>
            </div>
          )}

          {note && <div aria-live="polite" className="mt-3 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.08] px-3 py-2 text-xs text-emerald-200">{note}</div>}
          {err && <div role="alert" className="mt-3 rounded-lg border border-red-500/25 bg-red-500/[0.08] px-3 py-2 text-xs text-red-200">{err}</div>}
        </div>
      </main>
    </div>
  )
}
