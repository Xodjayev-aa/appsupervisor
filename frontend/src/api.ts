import type { AccessUser, ArenaResult, Audit, AutomationMode, ChatMsg, ChatResult, DemoChatResult, Deployment, GithubRepo, InviteResult, Monitor, Project, SettingField, VercelActionResult, VercelLogs, WorkspaceMode } from './types'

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
  state: () => req<{ projects: Project[]; active_project_id: string | null; pending_fix: boolean; automation_modes?: Record<string, AutomationMode> }>('GET', '/api/state'),
  addProject: (p: Partial<Project>) => req<Project>('POST', '/api/projects', p),
  delProject: (id: string) => req('DELETE', `/api/projects/${id}`),
  setActive: (id: string) => req('PUT', `/api/active/${id}`),
  history: () => req<ChatMsg[]>('GET', '/api/history'),
  chat: (message: string, mode: WorkspaceMode = 'studio', model?: string) => req<ChatResult>('POST', '/api/chat', model ? { message, mode, model } : { message, mode }),
  // Public Judge Demo chat: deliberately NOT routed through req() — no Authorization
  // header (so an empty/expired token can never 401 or trigger the logout flow),
  // no token clearing, and a shorter 35s timeout (server caps each AI attempt at 25s
  // and falls back to fallback=true, so a slow free-tier model degrades gracefully).
  demoChat: async (body: { message: string; history: { role: string; content: string }[]; mode: WorkspaceMode; model?: string; demo_repo?: string | null; automation_mode?: string }): Promise<DemoChatResult> => {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 35_000)
    let r: Response
    try {
      r = await fetch('/api/demo/chat', {
        method: 'POST',
        signal: ctl.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    } catch (e: any) {
      const err = new Error(e?.name === 'AbortError' ? 'Demo AI took too long to respond.' : 'Network error reaching the demo AI.') as Error & { status?: number }
      err.status = 0
      throw err
    } finally { clearTimeout(timer) }
    const j = await r.json().catch(() => ({}))
    if (!r.ok) {
      const err = new Error((j as { detail?: string }).detail || `HTTP ${r.status}`) as Error & { status?: number }
      err.status = r.status
      throw err
    }
    return j as DemoChatResult
  },
  arena: (message: string) => req<ArenaResult>('POST', '/api/arena', { message }),
  commitFix: () => req<{ ok: boolean; message: string }>('POST', '/api/commit-fix'),
  audit: () => req<Audit>('POST', '/api/audit'),
  deployments: (pid?: string) => req<Deployment[]>('GET', `/api/deployments${pid ? `?pid=${encodeURIComponent(pid)}` : ''}`),
  githubRepos: () => req<GithubRepo[]>('GET', '/api/github/repos'),
  vercelLogs: (pid?: string, deploymentId?: string) => req<VercelLogs>('GET', `/api/vercel/logs${pid || deploymentId ? `?pid=${encodeURIComponent(pid || '')}${deploymentId ? `&deployment_id=${encodeURIComponent(deploymentId)}` : ''}` : ''}`),
  vercelRedeploy: (pid?: string, deploymentId?: string) => req<VercelActionResult>('POST', '/api/vercel/redeploy', { pid: pid || null, deployment_id: deploymentId || null }),
  vercelPromote: (deploymentId: string) => req<VercelActionResult>('POST', '/api/vercel/promote', { deployment_id: deploymentId }),
  vercelRollback: (pid?: string, deploymentId?: string) => req<VercelActionResult>('POST', '/api/vercel/rollback', { pid: pid || null, deployment_id: deploymentId || null }),
  vercelWebhookSetup: () => req<{ id?: string; url?: string }>('POST', '/api/vercel/register-webhook', {}),
  setAutomationMode: (pid: string, mode: AutomationMode) => req('PUT', `/api/projects/${encodeURIComponent(pid)}/automation-mode`, { mode }),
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
