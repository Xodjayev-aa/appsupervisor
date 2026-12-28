import { useState } from 'react'
import { api, clearToken, setToken } from '../api'

export default function Login({ onDone }: { onDone: () => void }) {
  const [token, setLocalToken] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    const t = token.trim()
    if (!t || busy) return
    setErr(''); setBusy(true)
    setToken(t)
    try {
      await api.state()
      onDone()
    } catch (e: any) {
      clearToken()
      setErr(e?.message || 'Invalid access token')
    }
    setBusy(false)
  }

  return (
    <div className="grid min-h-full place-items-center p-4">
      <div className="w-full max-w-sm rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
        <h1 className="text-center text-lg font-semibold">AppSupervisor</h1>
        <p className="mt-1 text-center text-xs text-zinc-500">Enter your APP_ACCESS_TOKEN</p>
        <input className="input mt-4" type="password" autoComplete="current-password"
          placeholder="Access token" value={token}
          onChange={(e) => setLocalToken(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') submit() }} />
        {err && <div role="alert" className="mt-3 rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-xs text-red-200">{err}</div>}
        <button className="btn-primary mt-4 w-full" disabled={busy || !token.trim()} onClick={submit}>
          {busy ? 'Checking...' : 'Unlock'}
        </button>
      </div>
    </div>
  )
}
