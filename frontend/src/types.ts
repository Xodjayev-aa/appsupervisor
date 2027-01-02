export interface DiffFile {
  path: string
  diff: string
  branch?: string
}

export interface Project {
  id: string
  name: string
  github_repo?: string | null
  vercel_project?: string | null
  live_url?: string | null
  uptime_monitor_id?: string | null
  last_score?: number | null
  last_status?: string | null
  last_audit?: Audit | null
  created_at?: string
}

export interface ChatMsg {
  id: number | string
  role: string
  content: string
  source: string
  project_id?: string | null
  meta?: { diffs?: DiffFile[]; [k: string]: unknown } | null
  created_at?: string
}

export interface AuditFinding {
  id: string
  severity: string
  message: string
  penalty: number
}

export interface Audit {
  score: number
  status: string
  findings: AuditFinding[]
  info?: unknown
  checked_at?: number
}

export interface Deployment {
  id: string
  url?: string | null
  state?: string | null
  target?: string | null
  created?: number
  commit?: string | null
}

export interface Monitor {
  id: string
  name?: string | null
  url?: string | null
  status: string
  uptime_24h?: string | null
  uptime_7d?: string | null
  uptime_30d?: string | null
}

export interface SettingField {
  set: boolean
  value: string | null
  hint: string | null
}

export interface AccessUser {
  email: string
  revoked: boolean
  created_at?: string | null
  last_login_at?: string | null
}

export interface InviteResult {
  email: string
  email_sent: boolean
  code: string | null
  expires_minutes: number
  detail?: string
}

export interface ProviderPreset {
  id: string
  name: string
  base_url: string
  planner_model: string
  coder_model: string
  note?: string
}

export interface TokenUsage {
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
}

export interface ChatResult {
  reply: string
  pending_fix: boolean
  usage?: TokenUsage
  model?: string
  provider?: string
}

export interface DemoChatResult {
  reply: string
  fallback: boolean
  /** 'ai' = answered by the server's real Vault model; 'sandbox' = server asked the client to use its built-in demo brain. */
  source?: 'ai' | 'sandbox'
  mode?: string
  usage?: TokenUsage
  model?: string
  provider?: string
  error?: string | null
}

export interface ArenaSide {
  label: string
  model: string
  reply: string
  ms: number
  error: string | null
  usage?: TokenUsage
}

export type WorkspaceMode = 'general' | 'studio'
export type AutomationMode = 'pr' | 'auto'

export interface GithubRepo {
  full_name: string
  name: string
  private: boolean
  default_branch: string
  pushed_at?: string | null
  html_url?: string | null
  language?: string | null
  description?: string | null
}

export interface VercelLogs {
  deployment_id: string | null
  state?: string | null
  url?: string | null
  logs: string
}

export interface VercelActionResult {
  id?: string | null
  url?: string | null
  state?: string | null
}

export interface ArenaResult {
  prompt: string
  a: ArenaSide
  b: ArenaSide
}
