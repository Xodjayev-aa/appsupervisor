import { useEffect, useRef, useState } from 'react'
import { api, isOwnerSession } from '../api'
import type { ArenaResult, ChatMsg, WorkspaceMode } from '../types'
import DiffViewer from './DiffViewer'

interface OptimisticMsg { id: string; content: string }

const STUDIO_EXAMPLES = [
  'Why did my latest Vercel build fail? Propose a fix',
  'Audit the active app and tell me what to fix',
  'Add a dark-mode paragraph to the active repo',
  'List the files in the active repo',
]

const GENERAL_EXAMPLES = [
  'Brainstorm a pitch for my hackathon project',
  'How would you design a 24-hour status digest for my apps?',
  'Explain database indexes like I am a junior dev',
]

export default function Chat({ messages, pendingFix, refresh, mode = 'studio' }: {
  messages: ChatMsg[]; pendingFix: boolean; refresh: () => void; mode?: WorkspaceMode
}) {
  const examples = mode === 'general' ? GENERAL_EXAMPLES : STUDIO_EXAMPLES
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [fixing, setFixing] = useState(false)
  const [err, setErr] = useState('')
  const [optimistic, setOptimistic] = useState<OptimisticMsg | null>(null)
  const [arenaMode, setArenaMode] = useState(false)
  const [arena, setArena] = useState<ArenaResult | null>(null)
  const [winner, setWinner] = useState<'a' | 'b' | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  // Show the user's message instantly; drop the optimistic copy once the server history contains it.
  const serverHasOptimistic = !!optimistic && messages.some((m) => m.role === 'user' && m.content === optimistic.content)
  useEffect(() => { if (serverHasOptimistic) setOptimistic(null) }, [serverHasOptimistic])

  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [messages.length, busy, optimistic, arena])
  useEffect(() => { if (mode === 'studio') setArenaMode(false) }, [mode])

  const send = async () => {
    const m = text.trim()
    if (!m || busy) return
    setText(''); setErr(''); setBusy(true)
    setOptimistic({ id: `local-${Date.now()}`, content: m })
    if (arenaMode && mode === 'general') {
      try {
        setArena(await api.arena(m)); setWinner(null)
      } catch (e: any) {
        setErr(e.message); setText(m); setOptimistic(null)
      }
      setBusy(false)
      return
    }
    try {
      await api.chat(m, mode)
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
  const pickWinner = async (side: 'a' | 'b') => {
    setWinner(side)
    const model = arena?.[side]?.model
    if (model && isOwnerSession()) {
      try { await api.saveSettings({ coder_model: model }) } catch { /* non-owner: highlight only */ }
    }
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
              <p className="text-sm font-medium text-zinc-300">{mode === 'general' ? 'What is on your mind?' : 'What should the agent do?'}</p>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                {mode === 'general'
                  ? <>General Chat needs no repo — brainstorm, plan architecture, or ask anything. Turn on <span className="text-zinc-300">Arena</span> to run the same prompt on two models side by side.</>
                  : 'Ask in plain words — it can inspect repos, run audits, explain failed builds, and open fix PRs. Or tap an example.'}
              </p>
              <div className="mt-4 flex flex-col gap-2">
                {examples.map((ex) => (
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
          {arena && (
            <section aria-label="Arena compare results" className="animate-msg space-y-2">
              <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">Arena compare — {arena.prompt.length > 60 ? arena.prompt.slice(0, 60) + '…' : arena.prompt}</p>
              <div className="grid gap-3 md:grid-cols-2">
                {(['a', 'b'] as const).map((side) => {
                  const r = arena[side]
                  const isWin = winner === side
                  return (
                    <div key={side} className={`rounded-2xl border p-3 text-sm shadow-sm ${
                      isWin ? 'border-emerald-600 bg-emerald-950/30 ring-1 ring-emerald-600' : 'border-zinc-800 bg-zinc-900 text-zinc-100'}`}>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate font-mono text-xs text-zinc-400">{r.label} · {r.model}</span>
                        <span className="shrink-0 text-[11px] text-zinc-500">{r.ms}ms</span>
                      </div>
                      {r.error
                        ? <p className="text-xs leading-relaxed text-red-300">{r.error}</p>
                        : <div className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words">{r.reply || '(empty response)'}</div>}
                      <button type="button" disabled={!!r.error || isWin} onClick={() => pickWinner(side)}
                        className="mt-2.5 rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-200 transition hover:border-emerald-600 hover:text-emerald-300 disabled:cursor-default disabled:opacity-60">
                        {isWin ? '🏆 Winner (saved as coder model)' : 'Pick winner'}
                      </button>
                    </div>
                  )
                })}
              </div>
            </section>
          )}
          {mode === 'studio' && pendingFix && lastAssistant && (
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
              <span>{arenaMode && mode === 'general' ? 'Running both models…' : mode === 'general' ? 'Thinking…' : 'Agent working…'}</span>
            </div>
          )}
          <div ref={end} />
        </div>
      </div>
      <div className="border-t border-zinc-800 bg-zinc-950/70 backdrop-blur">
        <div className="mx-auto flex w-full max-w-3xl items-end gap-2 p-3">
          <label htmlFor="chat-input" className="sr-only">Message the agent</label>
          <textarea id="chat-input" ref={inputRef} className="input min-w-0 resize-none" rows={2} placeholder={mode === 'general' ? 'Ask anything…  (Enter to send, Shift+Enter for a new line)' : 'Tell the agent what to build or fix in this repo…  (Enter to send, Shift+Enter for a new line)'} value={text}
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
          {mode === 'general' && (
            <label className={`flex shrink-0 cursor-pointer items-center gap-1.5 self-center rounded-lg border px-2 py-1.5 text-xs transition ${arenaMode ? 'border-emerald-600 text-emerald-300' : 'border-zinc-800 text-zinc-400 hover:text-zinc-200'}`}
              title="Arena Compare: run this prompt on two models side by side">
              <input type="checkbox" className="accent-emerald-500" checked={arenaMode} onChange={(e) => setArenaMode(e.target.checked)} aria-label="Arena compare mode" />
              Arena
            </label>
          )}
          <button className="btn-primary shrink-0" disabled={busy || !text.trim()} onClick={send} aria-label="Send message">{arenaMode && mode === 'general' ? 'Compare' : 'Send'}</button>
        </div>
      </div>
    </div>
  )
}
