import { useId } from 'react'

/**
 * AppSupervisor brand mark: a geometric shield (guardian/supervisor) wrapped around a
 * terminal pulse — the heartbeat line a DevOps supervisor watches — with node dots at
 * the brackets. Emerald → cyan gradient on obsidian. Used in the header, the lock/login
 * screen, and (as frontend/public/favicon.svg) the browser tab.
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
          <stop offset="0" stopColor="#10b981" />
          <stop offset="1" stopColor="#22d3ee" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="14" fill="#09090b" stroke="#27272a" strokeWidth="1.5" />
      {/* shield outline */}
      <path
        d="M32 7 L49 13 V29 C49 42 42 51.5 32 57 C22 51.5 15 42 15 29 V13 Z"
        fill="rgba(16,185,129,0.08)"
        stroke={`url(#${gid})`}
        strokeWidth="3.5"
        strokeLinejoin="round"
      />
      {/* terminal pulse */}
      <polyline
        points="21,31 26,31 29.5,22.5 34.5,39.5 37.5,31 43,31"
        fill="none"
        stroke={`url(#${gid})`}
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* pulse nodes */}
      <circle cx="21" cy="31" r="2.6" fill="#10b981" />
      <circle cx="34.5" cy="39.5" r="2.2" fill="#22d3ee" />
      <circle cx="43" cy="31" r="2.6" fill="#22d3ee" />
    </svg>
  )
}
