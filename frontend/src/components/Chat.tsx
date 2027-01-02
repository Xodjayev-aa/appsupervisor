import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, ArrowUp, Check, Copy } from 'lucide-react'
import { api } from '../api'
import type { ChatMsg, WorkspaceMode } from '../types'
import DiffViewer from './DiffViewer'
import { recordTokenUsage } from '../lib/stats'
import ModelPicker from './ModelPicker'
import AppSupervisorLogo from './AppSupervisorLogo'

interface OptimisticMsg { id: string; content: string }

const QUICK_ACTIONS: Record<WorkspaceMode, string[]> = {
  studio: ['Audit my repository health', 'Fix my latest failed Vercel build', 'Generate a new full-stack feature'],
  general: ['Generate a new full-stack feature', 'Brainstorm a pitch for my hackathon project', 'How would you design a 24-hour status digest?'],
}

/* ---------------- lightweight markdown (safe: React nodes only, no innerHTML) ---------------- */

const KEYWORDS = /\b(const|let|var|function|return|import|from|export|default|if|else|for|while|class|interface|type|async|await|new|try|catch|throw|switch|case|break|continue|def|print|True|False|None|public|private|static|void|int|string|bool)\b/
const CODE_TOKEN = /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(const|let|var|function|return|import|from|export|default|if|else|for|while|class|interface|type|async|await|new|try|catch|throw|switch|case|break|continue|def|print|True|False|None|public|private|static|void|int|string|bool)\b|\b(\d+(?:\.\d+)?)\b/g

function highlightCode(code: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  let m: RegExpExecArray | null
  let k = 0
  CODE_TOKEN.lastIndex = 0
  while ((m = CODE_TOKEN.exec(code))) {
    if (m.index > last) out.push(code.slice(last, m.index))
    const cls = m[1] ? 'italic text-inkdim' : m[2] ? 'text-emerald-300/90' : m[3] ? 'text-cyan-300' : 'text-amber-200/90'
    if (!m[1] && KEYWORDS.test(m[0]) && !m[2]) out.push(<span key={k++} className="text-cyan-300">{m[0]}</span>)
    else out.push(<span key={k++} className={cls}>{m[0]}</span>)
    last = m.index + m[0].length
  }
  if (last < code.length) out.push(code.slice(last))
  return out
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard unavailable */ }
  }
  return (
    <div className="group/code my-2.5 overflow-hidden rounded-xl border border-line/[0.07] bg-black/50">
      <div className="flex items-center justify-between border-b border-line/[0.07] px-3 py-1.5">
        <span className="font-mono text-[10px] uppercase tracking-wide text-inkdim">{lang || 'code'}</span>
        <button
          type="button"
          onClick={copy}
          aria-label="Copy code"
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-inkfaint transition duration-150 hover:bg-line/[0.06] hover:text-ink"
        >
          {copied ? <Check size={13} strokeWidth={1.75} className="text-emerald-400" aria-hidden="true" /> : <Copy size={13} strokeWidth={1.75} aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-inksoft">{highlightCode(code)}</pre>
    </div>
  )
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g)
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={`${keyPrefix}-${i}`} className="font-semibold text-ink">{part.slice(2, -2)}</strong>
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 1) {
      return (
        <code key={`${keyPrefix}-${i}`} className="rounded-md border border-line/[0.07] bg-line/[0.05] px-1.5 py-0.5 font-mono text-[0.85em] text-emerald-200">
          {part.slice(1, -1)}
        </code>
      )
    }
    return <span key={`${keyPrefix}-${i}`}>{part}</span>
  })
}

export function Markdown({ text }: { text: string }) {
  const lines = text.split('\n')
  const blocks: ReactNode[] = []
  let i = 0
  let key = 0
  while (i < lines.length) {
    const line = lines[i]
    const fence = line.match(/^```([\w+-]*)\s*$/)
    if (fence) {
      const buf: string[] = []
      i++
      while (i < lines.length && !/^```\s*$/.test(lines[i])) { buf.push(lines[i]); i++ }
      i++ // closing fence (or EOF)
      blocks.push(<CodeBlock key={key++} lang={fence[1] || ''} code={buf.join('\n')} />)
      continue
    }
    if (/^\s*$/.test(line)) { i++; continue }
    const heading = line.match(/^(#{1,4})\s+(.*)$/)
    if (heading) {
      blocks.push(
        <div key={key++} className="mt-3 mb-1 text-[15px] font-semibold tracking-[-0.01em] text-ink">
          {renderInline(heading[2], `h${key}`)}
        </div>,
      )
      i++
      continue
    }
    if (/^\s*([-*••])\s+/.test(line) || /^\s*\d+[.)]\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line)
      const items: string[] = []
      while (i < lines.length && (/^\s*([-*•])\s+/.test(lines[i]) || /^\s*\d+[.)]\s+/.test(lines[i]))) {
        items.push(lines[i].replace(/^\s*([-*•]|\d+[.)])\s+/, ''))
        i++
      }
      const ListTag = ordered ? 'ol' : 'ul'
      blocks.push(
        <ListTag key={key++} className={`space-y-1 pl-5 text-sm leading-6 text-inksoft ${ordered ? 'list-decimal' : 'list-disc'} marker:text-inkdim`}>
          {items.map((item, li) => <li key={li}>{renderInline(item, `li${key}-${li}`)}</li>)}
        </ListTag>,
      )
      continue
    }
    // paragraph: gather until blank line / heading / list / fence
    const buf: string[] = [line]
    i++
    while (
      i < lines.length && !/^\s*$/.test(lines[i]) && !/^```/.test(lines[i]) &&
      !/^#{1,4}\s+/.test(lines[i]) && !/^\s*([-*•])\s+/.test(lines[i]) && !/^\s*\d+[.)]\s+/.test(lines[i])
    ) {
      buf.push(lines[i]); i++
    }
    blocks.push(
      <p key={key++} className="whitespace-pre-wrap break-words text-sm leading-6 text-inksoft">
        {renderInline(buf.join('\n'), `p${key}`)}
      </p>,
    )
  }
  return <div className="space-y-2">{blocks}</div>
}

/* ---------------- chat ---------------- */

export default function Chat({ messages, pendingFix, refresh, mode = 'studio' }: {
  messages: ChatMsg[]
  pendingFix: boolean
  refresh: () => void
  mode?: WorkspaceMode
}) {
  const quickActions = QUICK_ACTIONS[mode]
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [fixing, setFixing] = useState(false)
  const [err, setErr] = useState('')
  const [optimistic, setOptimistic] = useState<OptimisticMsg | null>(null)
  // Composer Model picker: 'auto' = Vault preset (planner + coder); anything else is a per-message override.
  const [model, setModel] = useState(() => localStorage.getItem('appsupervisor.model') || 'auto')
  const pickModel = (id: string) => {
    setModel(id)
    try { localStorage.setItem('appsupervisor.model', id) } catch { /* ignore */ }
  }
  const end = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  // Show the user's message instantly; drop the optimistic copy once the server history contains it.
  const serverHasOptimistic = !!optimistic && messages.some((m) => m.role === 'user' && m.content === optimistic.content)
  useEffect(() => { if (serverHasOptimistic) setOptimistic(null) }, [serverHasOptimistic])

  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [messages.length, busy, optimistic])

  const send = async (raw?: string) => {
    const m = (raw ?? text).trim()
    if (!m || busy) return
    setText(''); setErr(''); setBusy(true)
    setOptimistic({ id: `local-${Date.now()}`, content: m })
    try {
      const res = await api.chat(m, mode, model !== 'auto' ? model : undefined)
      recordTokenUsage(res.usage, res.provider || res.model)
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

  const isEmpty = shown.length === 0

  // Floating composer: full-width textarea on top, Model picker + Send in the bottom row.
  const composerBox = (
    <div className="rounded-2xl border border-line/[0.08] bg-panel p-2 shadow-pop transition duration-150 focus-within:border-emerald-500/30">
      <label htmlFor="chat-input" className="sr-only">Message the agent</label>
      <textarea
        id="chat-input"
        ref={inputRef}
        className="w-full resize-none bg-transparent px-2 py-1.5 text-sm text-ink outline-none placeholder:text-inkdim"
        rows={2}
        placeholder={mode === 'general' ? 'Ask anything…' : 'Tell the agent what to build or fix in this repo…'}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send() } }}
      />
      <div className="flex items-center gap-2 px-1 pb-0.5 pt-1">
        <ModelPicker value={model} onChange={pickModel} />
        <span className="flex-1" />
        <span className="hidden text-[11px] text-inkdim md:block">Enter to send · Shift+Enter for a new line</span>
        <button className="btn-primary h-9 shrink-0 !rounded-xl !px-3.5" disabled={busy || !text.trim()} onClick={() => void send()} aria-label="Send message">
          <ArrowUp size={16} strokeWidth={1.75} aria-hidden="true" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </div>
    </div>
  )

  return (
    <div className="flex h-full flex-col bg-canvas">
      {isEmpty ? (
        /* Arena-style home: hero greeting, composer directly underneath, quick-action pills below. */
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-4 py-8">
          <div className="w-full max-w-2xl">
            <h1 className="text-center text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink">What would you like to build or supervise?</h1>
            <p className="mt-2 text-center text-sm text-inkfaint">{mode === 'general' ? 'General Chat — no repo needed, just ask.' : 'Coding Studio — the agent works in the selected repo.'}</p>
            <div className="mt-5">{composerBox}</div>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {quickActions.map((action) => (
                <button
                  key={action}
                  type="button"
                  disabled={busy}
                  onClick={() => void send(action)}
                  className="rounded-full border border-line/[0.07] bg-line/[0.02] px-3.5 py-1.5 text-[13px] text-inkfaint transition duration-150 hover:bg-line/[0.04] hover:text-ink disabled:opacity-50"
                >
                  {action}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <>
      <div className="min-h-0 flex-1 overflow-y-auto" role="log" aria-label="Conversation">
        <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6">
          {shown.map((m) => m.role === 'alert' ? (
            <div key={m.id} role="alert" className="animate-msg flex items-start gap-2.5 rounded-xl border border-red-500/20 bg-red-500/[0.06] px-3.5 py-2.5 text-sm text-red-200">
              <AlertTriangle size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span className="whitespace-pre-wrap break-words">{m.content}</span>
            </div>
          ) : m.role === 'user' ? (
            <div key={m.id} className="animate-msg flex justify-end">
              <div className="max-w-[85%] rounded-[22px] bg-line/[0.06] px-4 py-2.5 ring-1 ring-line/[0.07]">
                <div className="whitespace-pre-wrap break-words text-sm leading-6 text-ink">{m.content}</div>
              </div>
            </div>
          ) : (
            <div key={m.id} className="animate-msg flex gap-3">
              <AppSupervisorLogo size={26} className="mt-0.5" />
              <div className="min-w-0 flex-1">
                <Markdown text={m.content} />
                {m.meta?.diffs && m.meta.diffs.length > 0 && <DiffViewer files={m.meta.diffs} />}
                <div className="mt-2 text-[11px] font-medium uppercase tracking-wide text-inkdim">
                  Agent · {m.source}
                </div>
              </div>
            </div>
          ))}
          {mode === 'studio' && pendingFix && lastAssistant && (
            <div className="animate-msg flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3.5 py-2.5 text-sm text-amber-100">
              <span>A proposed fix is waiting.</span>
              <button className="btn-primary !px-3 !py-1.5 text-xs" disabled={fixing} onClick={applyFix}>{fixing ? 'Committing…' : 'Apply fix (1-click commit)'}</button>
            </div>
          )}
          {err && <div role="alert" className="animate-msg rounded-xl border border-red-500/20 bg-red-500/[0.06] px-3.5 py-2.5 text-sm text-red-200">{err} <button className="ml-2 underline" onClick={() => setErr('')}>dismiss</button></div>}
          {busy && (
            <div className="animate-msg flex items-center gap-3" aria-live="polite">
              <AppSupervisorLogo size={26} />
              <span className="flex gap-1" aria-hidden="true">
                <span className="typing-dot h-1.5 w-1.5 rounded-full bg-emerald-400" />
                <span className="typing-dot h-1.5 w-1.5 rounded-full bg-emerald-400" style={{ animationDelay: '0.15s' }} />
                <span className="typing-dot h-1.5 w-1.5 rounded-full bg-emerald-400" style={{ animationDelay: '0.3s' }} />
              </span>
              <span className="text-sm text-inkdim">{mode === 'general' ? 'Thinking…' : 'Agent working…'}</span>
            </div>
          )}
          <div ref={end} />
        </div>
      </div>
      <div className="px-3 pb-3 pt-1 sm:px-4 sm:pb-4">
        <div className="mx-auto w-full max-w-3xl">{composerBox}</div>
      </div>
        </>
      )}
    </div>
  )
}
