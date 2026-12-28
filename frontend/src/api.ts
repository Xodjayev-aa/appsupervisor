import type { AccessUser, ArenaResult, Audit, ChatMsg, Deployment, InviteResult, Monitor, Project, SettingField } from './types'

const TIMEOUT_MS = 60_000
const KEY = 'appsupervisor.token'
export const getToken = () => localStorage.getItem(KEY) || ''
export const setToken = (t: string) => localStorage.setItem(KEY, t)
export const clearToken = () => localStorage.removeItem(KEY)

/** 'user' for email-code sessions (v1.<payload>.<sig>), 'owner' for the master APP_ACCESS_TOKEN. */
export function tokenRole(): 'owner' | 'user' | null {
  const t = getToken()
  if (!t) return null
  const parts = t.split('.')
  if (parts.length !== 3 || parts[0] !== 'v1') return 'owner'
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))) as { role?: string }
    return payload.role === 'user' ? 'user' : 'owner'
  } catch { return 'owner' }
}
export const isOwnerSession = () => tokenRole() === 'owner'

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS)
  let r: Response
  try {
    r = await fetch(path, {
      method,
      signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (e: any) {
    throw new Error(e?.name === 'AbortError'
      ? 'Timed out after 60s. The server function may still be running; check the repo/Vercel before retrying.'
      : 'Network error: cannot reach the server. Check your connection.')
  } finally { clearTimeout(timer) }
  if (r.status === 401) { clearToken(); window.dispatchEvent(new Event('unauthorized')) }
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.detail || `HTTP ${r.status}`)
  return j as T
}

export const api = {
  state: () => req<{ projects: Project[]; active_project_id: string | null; pending_fix: boolean }>('GET', '/api/state'),
  addProject: (p: Partial<Project>) => req<Project>('POST', '/api/projects', p),
  delProject: (id: string) => req('DELETE', `/api/projects/${id}`),
  setActive: (id: string) => req('PUT', `/api/active/${id}`),
  history: () => req<ChatMsg[]>('GET', '/api/history'),
  chat: (message: string) => req<{ reply: string; pending_fix: boolean }>('POST', '/api/chat', { message }),
  arena: (message: string) => req<ArenaResult>('POST', '/api/arena', { message }),
  commitFix: () => req<{ ok: boolean; message: string }>('POST', '/api/commit-fix'),
  audit: () => req<Audit>('POST', '/api/audit'),
  deployments: () => req<Deployment[]>('GET', '/api/deployments'),
  uptime: () => req<Monitor[]>('GET', '/api/uptime'),
  settings: () => req<Record<string, SettingField | { supabase: boolean }>>('GET', '/api/settings'),
  saveSettings: (b: Record<string, string | null>) => req('PUT', '/api/settings', b),
  test: (svc: string) => req<{ ok: boolean; detail: string }>('POST', `/api/settings/test/${svc}`),
  tgSetup: () => req<{ ok: boolean; description?: string }>('POST', '/api/telegram/setup'),
  uptimeWebhook: () => req('POST', '/api/uptime/register-webhook'),
  requestCode: (email: string) => req<{ ok: boolean; message: string }>('POST', '/api/auth/request-code', { email }),
  verifyCode: (email: string, code: string) => req<{ token: string; email: string; role: string }>('POST', '/api/auth/verify', { email, code }),
  invites: () => req<AccessUser[]>('GET', '/api/access/invites'),
  createInvite: (email: string) => req<InviteResult>('POST', '/api/access/invites', { email }),
  revokeInvite: (email: string) => req('DELETE', `/api/access/invites/${encodeURIComponent(email)}`),
}
