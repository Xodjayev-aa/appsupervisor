import { useId } from 'react'

/**
 * AppSupervisor mark — an isometric hexagonal prism with an interlocking geometric "A"
 * aperture cut through it: razor-sharp emerald (#10B981) → mint (#34D399) bevel facets on
 * deep obsidian (#09090B) — superseding the earlier shield-and-pulse glyph.
 * Bold enough to stay crisp at 16×16 (see public/favicon.svg,
 * which carries the identical geometry). Pair with `LogoLockup` for the wordmark.
 */
export default function AppSupervisorLogo({ size = 32, className = '' }: { size?: number; className?: string }) {
  const gid = `asg-${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label="AppSupervisor logo"
      className={className}
      style={{ flexShrink: 0 }}
    >
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#10B981" />
          <stop offset="1" stopColor="#34D399" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="14" fill="#09090B" />
      <rect width="64" height="64" rx="14" fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="1.5" />
      {/* hexagonal prism body */}
      <polygon points="32,7 53.7,19.5 53.7,44.5 32,57 10.3,44.5 10.3,19.5" fill={`url(#${gid})`} />
      {/* bevel facets: left face shaded, top faces lit */}
      <polygon points="32,7 10.3,19.5 10.3,44.5 32,57 32,32" fill="rgba(9,9,11,0.16)" />
      <polygon points="32,7 53.7,19.5 32,32" fill="rgba(255,255,255,0.16)" />
      <polygon points="32,7 10.3,19.5 32,32" fill="rgba(255,255,255,0.26)" />
      {/* interlocking "A" aperture */}
      <path d="M32 19 L45 45 H38 L35.6 39.5 H28.4 L26 45 H19 Z" fill="#09090B" />
      <polygon points="32,27.5 36.2,38 27.8,38" fill="#09090B" />
    </svg>
  )
}

/** Logo + Inter wordmark (tracking −0.03em) + sleek "v2" pill. */
export function LogoLockup({
  size = 28,
  wordmarkClassName = 'text-[15px] font-semibold tracking-[-0.03em] text-zinc-50',
  showPill = true,
}: {
  size?: number
  wordmarkClassName?: string
  showPill?: boolean
}) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <AppSupervisorLogo size={size} />
      <span className={wordmarkClassName}>AppSupervisor</span>
      {showPill && (
        <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-px text-[10px] font-semibold leading-4 text-emerald-300">
          v2
        </span>
      )}
    </span>
  )
}
