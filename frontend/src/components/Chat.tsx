import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import type { ChatMsg } from '../types'
import DiffViewer from './DiffViewer'

export default function Chat({ messages, pendingFix, refresh }: { messages: ChatMsg[]; pendingFix: boolean; refresh: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [fixing, setFixing] = useState(false)
  const [err, setErr] = useState('')
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages.length, busy])

  const send = async () => {
    const m = text.trim()
    if (!m || busy) return
    setText(''); setErr(''); setBusy(true)
    try { await api.chat(m) } catch (e: any) { setErr(e.message); setText(m) }
    setBusy(false); refresh()
  }
  const applyFix = async () => {
    setFixing(true); setErr('')
    try { await api.commitFix() } catch (e: any) { setErr(e.message) }
    setFixing(false); refresh()
  }
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant')

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {messages.length === 0 && (
          <div className="mx-auto mt-16 max-w-md text-center text-sm text-zinc-500">
            Try: <span className="font-mono text-zinc-300">Create a new GitHub repo called my-app with a Tailwind + Python starter</span>
          </div>
        )}
        {messages.map((m) => m.role === 'alert' ? (
          <div key={m.id} className="rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-200">{m.content}</div>
        ) : (
          <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : ''}`}>
            <div className={`max-w-[92%] rounded-lg px-3 py-2 text-sm ${m.role === 'user' ? 'bg-emerald-700/30 ring-1 ring-emerald-700/50' : 'bg-zinc-900 ring-1 ring-zinc-800'}`}>
              <div className="whitespace-pre-wrap break-words">{m.content}</div>
              {m.meta?.diffs && m.meta.diffs.length > 0 && <DiffViewer files={m.meta.diffs} />}
              <div className="mt-1 text-[10px] uppercase tracking-wide text-zinc-600">{m.source}</div>
            </div>
          </div>
        ))}
        {pendingFix && lastAssistant && (
          <div className="rounded-md border border-amber-800 bg-amber-950/30 p-3 text-sm">
            A proposed fix is waiting.
            <button className="btn-primary ml-3" disabled={fixing} onClick={applyFix}>{fixing ? 'Committing...' : 'Apply fix (1-click commit)'}</button>
          </div>
        )}
        {err && <div role="alert" className="rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-200">{err} <button className="ml-2 underline" onClick={() => setErr('')}>dismiss</button></div>}
        {busy && <div className="animate-pulse text-sm text-zinc-500">Agent working...</div>}
        <div ref={end} />
      </div>
      <div className="flex gap-2 border-t border-zinc-800 p-3">
        <textarea className="input resize-none font-mono" rows={2} placeholder="Tell the agent what to do..." value={text}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
        <button className="btn-primary" disabled={busy} onClick={send}>Send</button>
      </div>
    </div>
  )
}
