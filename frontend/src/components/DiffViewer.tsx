import type { DiffFile } from '../types'

export default function DiffViewer({ files }: { files: DiffFile[] }) {
  return (
    <div className="mt-2 space-y-2">
      {files.map((f, i) => (
        <details key={i} className="rounded border border-zinc-700/60 bg-zinc-950/60 p-2">
          <summary className="cursor-pointer font-mono text-xs text-zinc-300">
            {f.path}{f.branch ? ` (${f.branch})` : ''}
          </summary>
          <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-zinc-300">{f.diff}</pre>
        </details>
      ))}
    </div>
  )
}
