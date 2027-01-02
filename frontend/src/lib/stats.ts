import type { TokenUsage } from '../types'

/*
 * Personal stats kept on-device (Settings → Token Usage / Model Stats):
 * - Token usage per day + per provider, fed by the `usage` block the backend
 *   attaches to /api/chat and /api/arena responses (prompt/completion/total).
 * - Optional daily/monthly token budgets for the quota bars.
 * - Arena Compare win record: which models YOU picked as winner (personal only).
 * Everything lives in localStorage; a same-window event keeps open views fresh.
 */

export const STATS_EVENT = 'as-stats-updated'

const USAGE_KEY = 'appsupervisor.usage'
const SESSION_KEY = 'appsupervisor.usage.session'
const BUDGET_KEY = 'appsupervisor.budget'
const ARENA_KEY = 'appsupervisor.arenaWins'

export interface UsageTotals {
  prompt: number
  completion: number
  total: number
}

export interface UsageDay extends UsageTotals {
  byProvider: Record<string, UsageTotals>
}

export interface UsageStore {
  days: Record<string, UsageDay>
}

export interface TokenBudget {
  daily: number
  monthly: number
}

export interface ArenaModelStats {
  wins: number
  shown: number
}

const emptyTotals = (): UsageTotals => ({ prompt: 0, completion: 0, total: 0 })

function addUsage(into: UsageTotals, u: TokenUsage) {
  into.prompt += u.prompt_tokens || 0
  into.completion += u.completion_tokens || 0
  into.total += u.total_tokens || (u.prompt_tokens || 0) + (u.completion_tokens || 0)
}

function notify() {
  window.dispatchEvent(new Event(STATS_EVENT))
}

/* ---------------- token usage ---------------- */

export function dayKey(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function loadUsage(): UsageStore {
  try {
    const raw = JSON.parse(localStorage.getItem(USAGE_KEY) || '') as UsageStore
    if (raw && typeof raw === 'object' && raw.days && typeof raw.days === 'object') return raw
  } catch { /* first run / corrupted: start empty */ }
  return { days: {} }
}

export function recordTokenUsage(u: TokenUsage | undefined | null, providerLabel?: string) {
  if (!u || !(u.total_tokens || u.prompt_tokens || u.completion_tokens)) return
  const store = loadUsage()
  const key = dayKey()
  const day: UsageDay = store.days[key] || { ...emptyTotals(), byProvider: {} }
  addUsage(day, u)
  const label = providerLabel?.trim() || 'Model'
  const bucket = day.byProvider[label] || emptyTotals()
  addUsage(bucket, u)
  day.byProvider[label] = bucket
  store.days[key] = day
  try { localStorage.setItem(USAGE_KEY, JSON.stringify(store)) } catch { /* storage full/blocked */ }

  try {
    const session = { ...emptyTotals(), ...(JSON.parse(sessionStorage.getItem(SESSION_KEY) || '{}') as Partial<UsageTotals>) }
    addUsage(session, u)
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
  } catch { /* session storage unavailable */ }
  notify()
}

export function loadSessionUsage(): UsageTotals {
  try {
    return { ...emptyTotals(), ...(JSON.parse(sessionStorage.getItem(SESSION_KEY) || '{}') as Partial<UsageTotals>) }
  } catch {
    return emptyTotals()
  }
}

export function sumDays(store: UsageStore, predicate: (key: string) => boolean): UsageTotals {
  const out = emptyTotals()
  for (const [key, day] of Object.entries(store.days)) {
    if (!predicate(key)) continue
    out.prompt += day.prompt || 0
    out.completion += day.completion || 0
    out.total += day.total || 0
  }
  return out
}

export function providerTotals(store: UsageStore): Record<string, UsageTotals> {
  const out: Record<string, UsageTotals> = {}
  for (const day of Object.values(store.days)) {
    for (const [label, t] of Object.entries(day.byProvider || {})) {
      const cur = out[label] || emptyTotals()
      cur.prompt += t.prompt || 0
      cur.completion += t.completion || 0
      cur.total += t.total || 0
      out[label] = cur
    }
  }
  return out
}

export function resetUsageToday() {
  const store = loadUsage()
  delete store.days[dayKey()]
  try { localStorage.setItem(USAGE_KEY, JSON.stringify(store)) } catch { /* ignore */ }
  notify()
}

export function resetUsageAll() {
  try {
    localStorage.removeItem(USAGE_KEY)
    sessionStorage.removeItem(SESSION_KEY)
  } catch { /* ignore */ }
  notify()
}

/* ---------------- budgets ---------------- */

export function loadBudget(): TokenBudget {
  try {
    const raw = JSON.parse(localStorage.getItem(BUDGET_KEY) || '') as Partial<TokenBudget>
    return { daily: Number(raw.daily) || 0, monthly: Number(raw.monthly) || 0 }
  } catch {
    return { daily: 0, monthly: 0 }
  }
}

export function saveBudget(b: TokenBudget) {
  try { localStorage.setItem(BUDGET_KEY, JSON.stringify(b)) } catch { /* ignore */ }
  notify()
}

/* ---------------- Arena personal win record ---------------- */

export function loadArenaStats(): Record<string, ArenaModelStats> {
  try {
    const raw = JSON.parse(localStorage.getItem(ARENA_KEY) || '') as Record<string, ArenaModelStats>
    if (raw && typeof raw === 'object') return raw
  } catch { /* first run */ }
  return {}
}

export function recordArenaVote(winnerModel: string, loserModel?: string | null) {
  const winner = winnerModel.trim()
  if (!winner) return
  const stats = loadArenaStats()
  const w = stats[winner] || { wins: 0, shown: 0 }
  w.wins += 1
  w.shown += 1
  stats[winner] = w
  const loser = loserModel?.trim()
  if (loser && loser !== winner) {
    const l = stats[loser] || { wins: 0, shown: 0 }
    l.shown += 1
    stats[loser] = l
  }
  try { localStorage.setItem(ARENA_KEY, JSON.stringify(stats)) } catch { /* ignore */ }
  notify()
}

export function resetArenaStats() {
  try { localStorage.removeItem(ARENA_KEY) } catch { /* ignore */ }
  notify()
}
