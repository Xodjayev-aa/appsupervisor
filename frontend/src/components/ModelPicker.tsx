import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Sparkles } from 'lucide-react'

export const MODELS = [
  { id: 'auto', label: 'Auto', sub: 'Planner + Coder (your Vault preset)' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', sub: 'Google AI Studio free tier' },
  { id: 'qwen/qwen-2.5-coder-32b-instruct:free', label: 'Qwen 2.5 Coder 32B', sub: 'OpenRouter free tier' },
  { id: 'meta-llama/llama-3.3-70b-instruct:free', label: 'Llama 3.3 70B', sub: 'OpenRouter free tier' },
]

/**
 * Composer Model ▾ pill (Arena-style): 'auto' uses the Vault preset pair;
 * any other choice is sent as a per-message model override on /api/chat.
 * Opens upward so it never collides with the composer at the bottom of the screen.
 */
export default function ModelPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const current = MODELS.find((m) => m.id === value) || MODELS[0]

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Choose model for new messages"
        title="Model for new messages (Auto = your Vault preset)"
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 rounded-full border border-line/[0.07] bg-line/[0.02] px-2.5 py-1.5 text-xs font-medium text-inksoft transition duration-150 hover:bg-line/[0.04] hover:text-ink focus:border-emerald-500/40 focus:outline-none"
      >
        <Sparkles size={14} strokeWidth={1.75} className="text-emerald-400" aria-hidden="true" />
        <span className="max-w-[110px] truncate sm:max-w-none">{current.label}</span>
        <ChevronDown size={13} strokeWidth={1.75} className={`text-inkdim transition duration-150 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Model"
          className="animate-pop absolute bottom-[calc(100%+8px)] left-0 z-50 w-64 rounded-xl border border-line/[0.08] bg-panel p-1.5 shadow-pop"
        >
          <p className="px-2 pb-1 pt-1.5 text-[10px] font-medium uppercase tracking-wide text-inkdim">Model for new messages</p>
          {MODELS.map((m) => (
            <button
              key={m.id}
              type="button"
              role="option"
              aria-selected={m.id === value}
              onClick={() => { onChange(m.id); setOpen(false) }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition duration-150 hover:bg-line/[0.05]"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium text-ink">{m.label}</span>
                <span className="block truncate text-[11px] text-inkdim">{m.sub}</span>
              </span>
              {m.id === value && <Check size={14} strokeWidth={1.75} className="shrink-0 text-emerald-400" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
