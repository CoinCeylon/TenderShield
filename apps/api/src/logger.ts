// An allowlist deliberately excludes URLs, query strings, headers, bodies and errors.
export interface LogEntry {
  event: 'request' | 'server_started' | 'server_error' | 'shutdown' | 'shutdown_timeout' | 'startup_failed'
  requestId?: string
  status?: number
  durationMs?: number
}
export type Logger = (entry: LogEntry) => void
export const safeLog: Logger = entry => {
  const { event, requestId, status, durationMs } = entry
  console.info(JSON.stringify({ time: new Date().toISOString(), event, requestId, status, durationMs }))
}
