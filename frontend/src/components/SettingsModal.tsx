import { useEffect, useState } from 'react'
import { Check, Download, Gauge, Moon, Palette, RotateCcw, Share, Smartphone, Sun, Trophy, X } from 'lucide-react'
import {
  STATS_EVENT, dayKey, loadArenaStats, loadBudget, loadSessionUsage, loadUsage, providerTotals,
  resetArenaStats, resetUsageAll, resetUsageToday, saveBudget, sumDays,
  type ArenaModelStats, type TokenBudget, type UsageStore, type UsageTotals,
} from '../lib/stats'

type Tab = 'usage' | 'appearance' | 'app' | 'models'
export type ThemeName = 'dark' | 'light'

const fmt = (n: number) => n.toLocaleString('en-US')

const isIOS = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

function StatCard({ label, totals }: { label: string; totals: UsageTotals }) {
  return (
    <div className="rounded-xl border border-line/[0.07] bg-line/[0.02] p-3">
      <p className="text-[11px] font-medium uppercase tracking-wide text-inkdim">{label}</p>
      <p className="mt-1 text-lg font-semibold tracking-[-0.01em] text-ink">{fmt(totals.total)}</p>
      <p className="mt-0.5 text-[11px] text-inkfaint">prompt {fmt(totals.prompt)} · completion {fmt(totals.completion)}</p>
    </div>
  )
}

function BudgetBar({ label, used, budget }: { label: string; used: number; budget: number }) {
  const pct = budget > 0 ? Math.min(100, Math.round((used / budget) * 100)) : 0
  const over = budget > 0 && used > budget
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-inksoft">{label}</span>
        {budget > 0 ? (
          <span className={`text-[11px] ${over ? 'font-medium text-red-400' : 'text-inkfaint'}`}>
            {fmt(used)} / {fmt(budget)} ({pct}%) · {over ? `${fmt(used - budget)} over` : `${fmt(budget - used)} remaining`}
          </span>
        ) : (
          <span className="text-[11px] text-inkdim">no budget set</span>
        )}
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-line/[0.08]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${label} token usage`}>
        <div className={`h-full rounded-full transition-all duration-300 ${over ? 'bg-red-500' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

export default function SettingsModal({ onClose, theme, onThemeChange, installEvt, onInstall, installed }: {
  onClose: () => void
  theme: ThemeName
  onThemeChange: (t: ThemeName) => void
  installEvt: unknown
  onInstall: () => void
  installed: boolean
}) {
  const [tab, setTab] = useState<Tab>('usage')
  const [usage, setUsage] = useState<UsageStore>(() => loadUsage())
  const [session, setSession] = useState<UsageTotals>(() => loadSessionUsage())
  const [budget, setBudget] = useState<TokenBudget>(() => loadBudget())
  const [arena, setArena] = useState<Record<string, ArenaModelStats>>(() => loadArenaStats())
  const [confirmReset, setConfirmReset] = useState<string | null>(null)

  const reload = () => {
    setUsage(loadUsage())
    setSession(loadSessionUsage())
    setBudget(loadBudget())
    setArena(loadArenaStats())
  }
  useEffect(reload, [])
  useEffect(() => {
    window.addEventListener(STATS_EVENT, reload)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener(STATS_EVENT, reload)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const today = usage.days[dayKey()] || { prompt: 0, completion: 0, total: 0, byProvider: {} }
  const month = sumDays(usage, (k) => k.startsWith(dayKey().slice(0, 7)))
  const allTime = sumDays(usage, () => true)
  const providers = Object.entries(providerTotals(usage)).sort((a, b) => b[1].total - a[1].total)
  const arenaRows = Object.entries(arena).sort((a, b) => b[1].wins - a[1].wins || b[1].shown - a[1].shown)
  const totalVotes = arenaRows.reduce((s, [, v]) => s + v.wins, 0)

  const setDaily = (v: string) => {
    const next = { daily: Math.max(0, Math.floor(Number(v) || 0)), monthly: budget.monthly }
    setBudget(next); saveBudget(next)
  }
  const setMonthly = (v: string) => {
    const next = { daily: budget.daily, monthly: Math.max(0, Math.floor(Number(v) || 0)) }
    setBudget(next); saveBudget(next)
  }

  const tabs: { id: Tab; label: string; Icon: typeof Gauge }[] = [
    { id: 'usage', label: 'Token Usage', Icon: Gauge },
    { id: 'appearance', label: 'Appearance', Icon: Palette },
    { id: 'app', label: 'App & Offline', Icon: Smartphone },
    { id: 'models', label: 'Model Stats', Icon: Trophy },
  ]

  return (
    <div className="animate-fade fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className="animate-pop flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-line/[0.08] bg-panel shadow-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line/[0.07] px-4 py-3">
          <h2 className="text-sm font-semibold tracking-[-0.01em] text-ink">Settings</h2>
          <button type="button" onClick={onClose} aria-label="Close settings" className="rounded-md p-1 text-inkfaint transition duration-150 hover:bg-line/[0.05] hover:text-ink">
            <X size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1 px-4 pt-3" role="tablist" aria-label="Settings sections">
          {tabs.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition duration-150 ${
                tab === id ? 'bg-line/[0.08] text-ink' : 'text-inkfaint hover:bg-line/[0.04] hover:text-ink'
              }`}
            >
              <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {tab === 'usage' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <StatCard label="Today" totals={today} />
                <StatCard label="This month" totals={month} />
                <StatCard label="This session" totals={session} />
                <StatCard label="All time" totals={allTime} />
              </div>

              <div className="space-y-3 rounded-xl border border-line/[0.07] bg-line/[0.02] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium uppercase tracking-wide text-inkdim">Free-tier quota budget</p>
                  <span className="text-[11px] text-inkdim">tokens · 0 = unset</span>
                </div>
                <BudgetBar label="Daily" used={today.total} budget={budget.daily} />
                <BudgetBar label="Monthly" used={month.total} budget={budget.monthly} />
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <label htmlFor="budget-daily" className="mb-1 block text-[11px] text-inkfaint">Daily budget</label>
                    <input id="budget-daily" type="number" min="0" step="1000" className="input" placeholder="e.g. 50000"
                      value={budget.daily || ''} onChange={(e) => setDaily(e.target.value)} />
                  </div>
                  <div>
                    <label htmlFor="budget-monthly" className="mb-1 block text-[11px] text-inkfaint">Monthly budget</label>
                    <input id="budget-monthly" type="number" min="0" step="10000" className="input" placeholder="e.g. 1000000"
                      value={budget.monthly || ''} onChange={(e) => setMonthly(e.target.value)} />
                  </div>
                </div>
                <p className="text-[11px] leading-relaxed text-inkdim">
                  Usage comes from the provider metadata on each chat response and is stored on this device only.
                </p>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-inkdim">By provider (all time)</p>
                {providers.length === 0 ? (
                  <p className="text-xs leading-relaxed text-inkfaint">No usage recorded yet — send a chat message and token counts will appear here.</p>
                ) : (
                  <ul className="divide-y divide-line/[0.06]">
                    {providers.map(([label, t]) => (
                      <li key={label} className="flex items-baseline justify-between gap-2 py-1.5">
                        <span className="min-w-0 truncate text-sm text-inksoft">{label}</span>
                        <span className="shrink-0 text-xs text-inkfaint">
                          <span className="font-mono font-medium text-ink">{fmt(t.total)}</span> · prompt {fmt(t.prompt)} · completion {fmt(t.completion)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  className="btn-ghost !px-3 !py-1.5 text-xs"
                  onClick={() => { if (confirmReset === 'today') { resetUsageToday(); setConfirmReset(null) } else setConfirmReset('today') }}
                >
                  <RotateCcw size={13} strokeWidth={1.75} aria-hidden="true" />
                  {confirmReset === 'today' ? 'Click again to reset today' : 'Reset today'}
                </button>
                <button
                  type="button"
                  className="btn-ghost !px-3 !py-1.5 text-xs"
                  onClick={() => { if (confirmReset === 'all') { resetUsageAll(); setConfirmReset(null) } else setConfirmReset('all') }}
                >
                  <RotateCcw size={13} strokeWidth={1.75} aria-hidden="true" />
                  {confirmReset === 'all' ? 'Click again to reset everything' : 'Reset all usage'}
                </button>
              </div>
            </div>
          )}

          {tab === 'appearance' && (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-inkfaint">Theme is saved on this device and applies instantly to the whole workspace.</p>
              <div className="grid grid-cols-2 gap-2">
                {([
                  { id: 'dark' as ThemeName, label: 'Dark', sub: 'Obsidian + emerald (default)', Icon: Moon, swatch: 'bg-[#09090b]' },
                  { id: 'light' as ThemeName, label: 'Light', sub: 'Crisp slate + white', Icon: Sun, swatch: 'bg-white' },
                ]).map(({ id, label, sub, Icon, swatch }) => {
                  const selected = theme === id
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onThemeChange(id)}
                      className={`relative rounded-xl border p-3 text-left transition duration-150 ${
                        selected ? 'border-emerald-500/50 bg-line/[0.03]' : 'border-line/[0.07] bg-line/[0.02] hover:bg-line/[0.04]'
                      }`}
                    >
                      <span className={`mb-2 block h-10 rounded-lg border border-line/[0.08] ${swatch}`} aria-hidden="true">
                        <span className="m-2 block h-1.5 w-8 rounded-full bg-emerald-500/70" />
                      </span>
                      <span className="flex items-center gap-1.5 text-sm font-medium text-ink">
                        <Icon size={14} strokeWidth={1.75} aria-hidden="true" /> {label}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-inkfaint">{sub}</span>
                      {selected && <Check size={15} strokeWidth={1.75} className="absolute right-2.5 top-2.5 text-emerald-400" aria-label="Selected" />}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {tab === 'app' && (
            <div className="space-y-3">
              {installed ? (
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3.5">
                  <p className="flex items-center gap-2 text-sm font-medium text-ink">
                    <Check size={16} strokeWidth={1.75} className="text-emerald-400" aria-hidden="true" />
                    AppSupervisor is installed on this device
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-inkfaint">You launched the home-screen app. Updates arrive automatically with new deployments.</p>
                </div>
              ) : installEvt ? (
                <div className="rounded-xl border border-line/[0.07] bg-line/[0.02] p-3.5">
                  <p className="text-sm font-medium text-ink">Install AppSupervisor on this device</p>
                  <p className="mt-1 text-xs leading-relaxed text-inkfaint">One-tap access from your home screen, full-screen, with the app shell cached for faster loads.</p>
                  <button type="button" className="btn-primary mt-3 w-full sm:w-auto" onClick={onInstall}>
                    <Download size={15} strokeWidth={1.75} aria-hidden="true" />
                    Install AppSupervisor on Device
                  </button>
                </div>
              ) : isIOS() ? (
                <div className="rounded-xl border border-line/[0.07] bg-line/[0.02] p-3.5">
                  <p className="flex items-center gap-2 text-sm font-medium text-ink">
                    <Share size={15} strokeWidth={1.75} aria-hidden="true" />
                    Add to your Home Screen (iOS)
                  </p>
                  <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs leading-relaxed text-inkfaint">
                    <li>Tap the Share button in Safari's toolbar.</li>
                    <li>Choose <span className="text-inksoft">Add to Home Screen</span>.</li>
                    <li>Tap <span className="text-inksoft">Add</span> — AppSupervisor will open full-screen like a native app.</li>
                  </ol>
                </div>
              ) : (
                <div className="rounded-xl border border-line/[0.07] bg-line/[0.02] p-3.5">
                  <p className="text-sm font-medium text-ink">Install prompt not available here yet</p>
                  <p className="mt-1 text-xs leading-relaxed text-inkfaint">
                    On Android Chrome: menu → <span className="text-inksoft">Install app</span>. On desktop Chrome/Edge: the install icon at the right end of the address bar.
                  </p>
                </div>
              )}
              <div className="rounded-xl border border-line/[0.07] bg-line/[0.02] p-3.5">
                <p className="text-sm font-medium text-ink">Offline behavior</p>
                <p className="mt-1 text-xs leading-relaxed text-inkfaint">
                  The app shell is cached by the service worker, so AppSupervisor reopens instantly without a connection.
                  Chat, audits, and deploys still need the network.
                </p>
              </div>
            </div>
          )}

          {tab === 'models' && (
            <div className="space-y-3">
              {arenaRows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-line/[0.09] px-4 py-6 text-center">
                  <Trophy size={20} strokeWidth={1.75} className="mx-auto text-inkdim" aria-hidden="true" />
                  <p className="mt-2 text-sm text-inksoft">No Arena votes yet</p>
                  <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-inkfaint">
                    In General Chat turn on Arena Compare and pick a winner — your personal win record for each model will show up here.
                  </p>
                </div>
              ) : (
                <>
                  <p className="text-xs text-inkfaint">{totalVotes} Arena vote{totalVotes === 1 ? '' : 's'} on this device · personal record, not a leaderboard.</p>
                  <ul className="space-y-2">
                    {arenaRows.map(([model, v]) => {
                      const rate = v.shown > 0 ? Math.round((v.wins / v.shown) * 100) : 0
                      return (
                        <li key={model} className="rounded-xl border border-line/[0.07] bg-line/[0.02] p-3">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="min-w-0 truncate font-mono text-xs text-inksoft" title={model}>{model}</span>
                            <span className="shrink-0 text-[11px] text-inkfaint">
                              <span className="font-medium text-ink">{v.wins}</span> win{v.wins === 1 ? '' : 's'} / {v.shown} shown · {rate}%
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line/[0.08]" role="progressbar" aria-valuenow={rate} aria-valuemin={0} aria-valuemax={100} aria-label={`${model} win rate`}>
                            <div className="h-full rounded-full bg-emerald-500 transition-all duration-300" style={{ width: `${rate}%` }} />
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                  <button
                    type="button"
                    className="btn-ghost !px-3 !py-1.5 text-xs"
                    onClick={() => { if (confirmReset === 'arena') { resetArenaStats(); setConfirmReset(null) } else setConfirmReset('arena') }}
                  >
                    <RotateCcw size={13} strokeWidth={1.75} aria-hidden="true" />
                    {confirmReset === 'arena' ? 'Click again to reset model stats' : 'Reset model stats'}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
