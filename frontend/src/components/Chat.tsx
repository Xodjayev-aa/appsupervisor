import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import type { ChatMsg } from '../types'
import DiffViewer from './DiffViewer'

interface OptimisticMsg { id: string; content: string }

const EXAMPLES = [
  'Audit the active app and tell me what to fix',
  'List the files in the active repo',
  'Create a new GitHub repo called my-app with a Tailwind + Python starter',
]

export default function Chat({ messages, pendingFix, refresh }: { messages: ChatMsg[]; pendingFix: boolean; refresh: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [fixing, setFixing] = useState(false)
  const [err, setErr] = useState('')
  const [optimistic, setOptimistic] = useState<OptimisticMsg | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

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
  const pickExample = (prompt: string) => { setText(prompt); inputRef.current?.focus() }
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant')
  const shown: ChatMsg[] = optimistic && !serverHasOptimistic
    ? [...messages, { id: optimistic.id, content: optimistic.content, role: 'user', source: 'web', meta: null }]
    : messages

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto" role="log" aria-label="Conversation">
        <div className="mx-auto w-full max-w-3xl space-y-4 p-4">
          {shown.length === 0 && (
            <div className="mx-auto mt-14 max-w-md text-center">
              <p className="text-sm font-medium text-zinc-300">What should the agent do?</p>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                Ask in plain words — it can inspect repos, run audits, propose fixes, and create new apps.
                Or tap an example:
              </p>
              <div className="mt-4 flex flex-col gap-2">
                {EXAMPLES.map((ex) => (
                  <button key={ex} type="button" onClick={() => pickExample(ex)}
                    className="rounded-xl border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-left text-sm text-zinc-300 transition hover:border-emerald-700 hover:text-zinc-100">
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          )}
          {shown.map((m) => m.role === 'alert' ? (
            <div key={m.id} role="alert" className="animate-msg rounded-xl border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-200">{m.content}</div>
          ) : (
            <div key={m.id} className={`animate-msg flex ${m.role === 'user' ? 'justify-end' : ''}`}>
              <div className={`max-w-[92%] px-3.5 py-2.5 text-sm shadow-sm sm:max-w-[80%] ${
                m.role === 'user'
                  ? 'rounded-2xl rounded-br-md bg-emerald-600 text-white shadow-emerald-950/40'
                  : 'rounded-2xl rounded-bl-md bg-zinc-900 text-zinc-100 ring-1 ring-zinc-800'}`}>
                <div className="whitespace-pre-wrap break-words">{m.content}</div>
                {m.meta?.diffs && m.meta.diffs.length > 0 && <DiffViewer files={m.meta.diffs} />}
                <div className={`mt-1.5 text-[10px] font-medium uppercase tracking-wide ${m.role === 'user' ? 'text-emerald-100/70' : 'text-zinc-500'}`}>
                  {m.role === 'user' ? 'You' : 'Agent'} · {m.source}
                </div>
              </div>
            </div>
          ))}
          {pendingFix && lastAssistant && (
            <div className="animate-msg rounded-xl border border-amber-800 bg-amber-950/30 p-3 text-sm">
              A proposed fix is waiting.
              <button className="btn-primary ml-3" disabled={fixing} onClick={applyFix}>{fixing ? 'Committing...' : 'Apply fix (1-click commit)'}</button>
            </div>
          )}
          {err && <div role="alert" className="rounded-xl border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-200">{err} <button className="ml-2 underline" onClick={() => setErr('')}>dismiss</button></div>}
          {busy && (
            <div className="animate-msg inline-flex items-center gap-2 rounded-2xl rounded-bl-md bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-400 ring-1 ring-zinc-800" aria-live="polite">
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
      </div>
      <div className="border-t border-zinc-800 bg-zinc-950/70 backdrop-blur">
        <div className="mx-auto flex w-full max-w-3xl items-end gap-2 p-3">
          <label htmlFor="chat-input" className="sr-only">Message the agent</label>
          <textarea id="chat-input" ref={inputRef} className="input resize-none" rows={2} placeholder="Tell the agent what to do…  (Enter to send, Shift+Enter for a new line)" value={text}
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
          <button className="btn-primary shrink-0" disabled={busy || !text.trim()} onClick={send} aria-label="Send message">Send</button>
        </div>
      </div>
    </div>
  )
}
