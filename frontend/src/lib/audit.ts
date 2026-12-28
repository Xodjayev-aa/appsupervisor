// TypeScript mirror of api/_lib/supervisor_audit.py. Keep WEIGHTS in sync with Python.
// Parity is enforced by api/tests/test_all.py::test_audit_python_ts_parity.

export interface AuditFindingLike {
  penalty: number
}

export const WEIGHTS = {
  env_committed: 30,
  secret_found: 25,
  secret_cap: 40,
  no_gitignore: 5,
  no_readme: 3,
  vercel_json_invalid: 10,
  no_vercel_json: 3,
  no_manifest: 4,
  manifest_invalid: 6,
  unreachable: 50,
  http_5xx: 40,
  http_4xx: 25,
  no_https: 15,
  latency_slow: 15,
  latency_mid: 7,
  missing_header: 2,
  header_cap: 6,
} as const

export function scoreFindings(findings: AuditFindingLike[]): number {
  return Math.max(0, 100 - findings.reduce((sum, f) => sum + f.penalty, 0))
}

export function classify(score: number): string {
  return score >= 80 ? 'healthy' : score >= 50 ? 'degraded' : 'critical'
}

export function latencyPenalty(ms: number): number {
  if (ms > 2000) return WEIGHTS.latency_slow
  if (ms > 800) return WEIGHTS.latency_mid
  return 0
}
