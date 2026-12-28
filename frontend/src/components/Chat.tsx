import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import type { ChatMsg } from '../types'
import DiffViewer from './DiffViewer'

interface OptimisticMsg { id: string; content: string }

export default function Chat({ messages, pendingFix, refresh }: { messages: ChatMsg[]; pendingFix: boolean; refresh: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [fixing, setFixing] = useState(false)
  const [err, setErr] = useState('')
  const [optimistic, setOptimistic] = useState<OptimisticMsg | null>(null)
  const end = useRef<HTMLDivElement>(null)

  // Show the user's message instantly; drop the optimistic copy once the server history contains it.
  const serverHasOptimistic = !!optimistic && messages.some((m) => m.role === 'user' && m.content === optimistic.content)
  useEffect(() => { if (serverHasOptimistic) setOptimistic(null) }, [serverHasOptimistic])

  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [messages.length, busy, optimistic])

  const send = async () => {
    const m = text.trim()
    if (!m || busy) return
    setText(''); setErr(''); setBusy(true)
    setOptimistic({ id: `local-${Date.now()}`, content: m })
    try {
      await api.chat(m)
    } catch (e: any) {
      setErr(e.message); setText(m); setOptimistic(null)
    }
    setBusy(false); refresh()
  }
  const applyFix = async () => {
    setFixing(true); setErr('')
    try { await api.commitFix() } catch (e: any) { setErr(e.message) }
    setFixing(false); refresh()
  }
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant')
  const shown: ChatMsg[] = optimistic && !serverHasOptimistic
    ? [...messages, { id: optimistic.id, content: optimistic.content, role: 'user', source: 'web', meta: null }]
    : messages

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 space-y-4 overflow-y-auto p-4" role="log" aria-label="Conversation">
        {shown.length === 0 && (
          <div className="mx-auto mt-16 max-w-md text-center text-sm text-zinc-500">
            Try: <span className="font-mono text-zinc-300">Create a new GitHub repo called my-app with a Tailwind + Python starter</span>
          </div>
        )}
        {shown.map((m) => m.role === 'alert' ? (
          <div key={m.id} role="alert" className="animate-msg rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-200">{m.content}</div>
        ) : (
          <div key={m.id} className={`animate-msg flex ${m.role === 'user' ? 'justify-end' : ''}`}>
            <div className={`max-w-[92%] rounded-lg px-3 py-2 text-sm ${m.role === 'user' ? 'bg-emerald-700/30 ring-1 ring-emerald-700/50' : 'bg-zinc-900 ring-1 ring-zinc-800'}`}>
              <div className="whitespace-pre-wrap break-words">{m.content}</div>
              {m.meta?.diffs && m.meta.diffs.length > 0 && <DiffViewer files={m.meta.diffs} />}
              <div className="mt-1 text-[10px] uppercase tracking-wide text-zinc-500">{m.source}</div>
            </div>
          </div>
        ))}
        {pendingFix && lastAssistant && (
          <div className="animate-msg rounded-md border border-amber-800 bg-amber-950/30 p-3 text-sm">
            A proposed fix is waiting.
            <button className="btn-primary ml-3" disabled={fixing} onClick={applyFix}>{fixing ? 'Committing...' : 'Apply fix (1-click commit)'}</button>
          </div>
        )}
        {err && <div role="alert" className="rounded-md border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-200">{err} <button className="ml-2 underline" onClick={() => setErr('')}>dismiss</button></div>}
        {busy && (
          <div className="flex items-center gap-2 text-sm text-zinc-400" aria-live="polite">
            <span className="flex gap-1" aria-hidden="true">
              <span className="typing-dot h-1.5 w-1.5 rounded-full bg-emerald-400" />
              <span className="typing-dot h-1.5 w-1.5 rounded-full bg-emerald-400" style={{ animationDelay: '0.15s' }} />
              <span className="typing-dot h-1.5 w-1.5 rounded-full bg-emerald-400" style={{ animationDelay: '0.3s' }} />
            </span>
            <span>Agent working…</span>
          </div>
        )}
        <div ref={end} />
      </div>
      <div className="flex gap-2 border-t border-zinc-800 p-3">
        <label htmlFor="chat-input" className="sr-only">Message the agent</label>
        <textarea id="chat-input" className="input resize-none font-mono" rows={2} placeholder="Tell the agent what to do…" value={text}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
        <button className="btn-primary self-end" disabled={busy || !text.trim()} onClick={send} aria-label="Send message">Send</button>
      </div>
    </div>
  )
}
