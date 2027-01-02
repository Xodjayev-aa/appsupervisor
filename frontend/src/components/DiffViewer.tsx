import { useState } from 'react'
import { Check, ChevronDown, Copy, GitBranch } from 'lucide-react'
import type { DiffFile } from '../types'

function lineClasses(line: string) {
  if (line.startsWith('+++') || line.startsWith('---')) return 'text-zinc-500'
  if (line.startsWith('+')) return 'bg-emerald-500/[0.07] text-emerald-200/90'
  if (line.startsWith('-')) return 'bg-red-500/[0.07] text-red-200/90'
  if (line.startsWith('@@')) return 'text-cyan-300/70'
  return 'text-zinc-400'
}

/** Collapsible diff card (tool-call trace) with per-line tinting and 1-click copy. */
export default function DiffViewer({ files }: { files: DiffFile[] }) {
  const [copied, setCopied] = useState<number | null>(null)

  const copy = async (i: number, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(i)
      window.setTimeout(() => setCopied((c) => (c === i ? null : c)), 1500)
    } catch {
      /* clipboard unavailable (insecure context) — diff remains selectable */
    }
  }

  return (
    <div className="mt-2.5 space-y-2">
      {files.map((f, i) => (
        <details
          key={i}
          open={i === 0}
          className="group overflow-hidden rounded-xl border border-white/[0.07] bg-black/40"
        >
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-xs transition duration-150 hover:bg-white/[0.04] [&::-webkit-details-marker]:hidden">
            <ChevronDown size={14} strokeWidth={1.75} className="shrink-0 text-zinc-500 transition-transform duration-150 group-open:rotate-180" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate font-mono text-zinc-200">{f.path}</span>
            {f.branch && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/[0.07] bg-white/[0.03] px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                <GitBranch size={11} strokeWidth={1.75} aria-hidden="true" />
                {f.branch}
              </span>
            )}
            <button
              type="button"
              aria-label={`Copy diff for ${f.path}`}
              title="Copy diff"
              onClick={(e) => { e.preventDefault(); copy(i, f.diff) }}
              className="shrink-0 rounded-md p-1 text-zinc-500 transition duration-150 hover:bg-white/[0.06] hover:text-zinc-100"
            >
              {copied === i ? <Check size={13} strokeWidth={1.75} className="text-emerald-400" aria-hidden="true" /> : <Copy size={13} strokeWidth={1.75} aria-hidden="true" />}
            </button>
          </summary>
          <pre className="max-h-96 overflow-auto border-t border-white/[0.07] py-1.5 font-mono text-[11px] leading-relaxed">
            {f.diff.split('\n').map((line, li) => (
              <div key={li} className={`whitespace-pre-wrap break-words px-3 ${lineClasses(line)}`}>
                {line || ' '}
              </div>
            ))}
          </pre>
        </details>
      ))}
    </div>
  )
}
