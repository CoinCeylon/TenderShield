// Typed, read-only client for the M04 public API. Every response is parsed against the shared
// strict zod schemas before it reaches a component. Requests carry no bid material: only fixed
// paths, a validated contract address and numeric pagination are ever sent.
import {
  auditSummarySchema, contractParamSchema, healthResponseSchema, tenderDetailSchema, tenderEventsSchema,
  tenderListSchema, tenderVerificationSchema,
} from '@tendershield/shared'
import { z } from 'zod'

export type ApiErrorKind = 'network' | 'invalid-response' | 'http' | 'aborted'
export class ApiError extends Error {
  readonly kind: ApiErrorKind
  readonly status: number | null
  readonly code: string | null
  readonly requestId: string | null
  constructor(kind: ApiErrorKind, message: string, opts: { status?: number; code?: string | null; requestId?: string | null } = {}) {
    super(message)
    this.name = 'ApiError'
    this.kind = kind
    this.status = opts.status ?? null
    this.code = opts.code ?? null
    this.requestId = opts.requestId ?? null
  }
}

const errorEnvelope = z.object({ ok: z.literal(false), error: z.object({ code: z.string().max(64), message: z.string().max(300) }), requestId: z.string().max(100).optional() })
const envelope = <T extends z.ZodType>(data: T) => z.strictObject({ ok: z.literal(true), data })

/** Human description of an HTTP failure from the documented M04 error table. */
export function describeHttpStatus(status: number): string {
  switch (status) {
    case 400: return 'The request was rejected as invalid.'
    case 404: return 'This record is not in the public index.'
    case 405: return 'This method is not allowed. The public API is read-only.'
    case 500: return 'The index produced data that failed the public schema, so nothing was shown (fail closed).'
    case 503: return 'The public index is unavailable (database offline or not configured).'
    default: return `The API responded with HTTP ${status}.`
  }
}

function apiOrigin(): string {
  // The only VITE_ variable is the public API origin; it is empty in development (Vite proxy).
  return (import.meta.env?.VITE_API_URL ?? '').replace(/\/$/, '')
}

export interface PageQuery { limit?: number; offset?: number }
function pageQuery(q?: PageQuery): string {
  if (!q) return ''
  const params = new URLSearchParams()
  if (q.limit !== undefined) {
    if (!Number.isInteger(q.limit) || q.limit < 1 || q.limit > 100) throw new ApiError('invalid-response', 'limit must be an integer 1-100')
    params.set('limit', String(q.limit))
  }
  if (q.offset !== undefined) {
    if (!Number.isInteger(q.offset) || q.offset < 0 || q.offset > 10_000) throw new ApiError('invalid-response', 'offset must be an integer 0-10000')
    params.set('offset', String(q.offset))
  }
  const s = params.toString()
  return s ? `?${s}` : ''
}

function contractPath(contract: string): string {
  const parsed = contractParamSchema.safeParse(contract)
  if (!parsed.success) throw new ApiError('http', 'Contract addresses are 64 lowercase hexadecimal characters.', { status: 400, code: 'INVALID_CONTRACT' })
  return parsed.data
}

export async function getJson<T extends z.ZodType>(path: string, schema: T, signal?: AbortSignal): Promise<z.infer<T>> {
  let response: Response
  try {
    response = await fetch(`${apiOrigin()}${path}`, { signal, headers: { Accept: 'application/json' } })
  } catch (error) {
    if (signal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) throw new ApiError('aborted', 'Request cancelled')
    throw new ApiError('network', 'The API could not be reached. Check that the local API is running.')
  }
  const requestId = response.headers.get('X-Request-Id')
  let body: unknown
  try { body = await response.json() } catch {
    if (signal?.aborted) throw new ApiError('aborted', 'Request cancelled')
    throw new ApiError(response.ok ? 'invalid-response' : 'http', response.ok ? 'The API returned a response that is not JSON.' : describeHttpStatus(response.status), { status: response.status, requestId })
  }
  if (!response.ok) {
    const parsed = errorEnvelope.safeParse(body)
    return Promise.reject(new ApiError('http', describeHttpStatus(response.status), {
      status: response.status, code: parsed.success ? parsed.data.error.code : null, requestId: parsed.success ? (parsed.data.requestId ?? requestId) : requestId,
    }))
  }
  const parsed = envelope(schema).safeParse(body)
  if (!parsed.success) throw new ApiError('invalid-response', 'The API response did not match the public schema, so it was not displayed.', { status: response.status, requestId })
  return (parsed.data as { data: z.infer<T> }).data
}

export const api = {
  health: (signal?: AbortSignal) => fetchHealth(signal),
  tenders: async (q?: PageQuery, signal?: AbortSignal) => getJson(`/api/tenders${pageQuery(q)}`, tenderListSchema, signal),
  tender: async (contract: string, signal?: AbortSignal) => getJson(`/api/tenders/${contractPath(contract)}`, tenderDetailSchema, signal),
  events: async (contract: string, q?: PageQuery, signal?: AbortSignal) => getJson(`/api/tenders/${contractPath(contract)}/events${pageQuery(q)}`, tenderEventsSchema, signal),
  verification: async (contract: string, q?: PageQuery, signal?: AbortSignal) => getJson(`/api/tenders/${contractPath(contract)}/verification${pageQuery(q)}`, tenderVerificationSchema, signal),
  auditSummary: (signal?: AbortSignal) => getJson('/api/audit/summary', auditSummarySchema, signal),
}

export async function fetchHealth(signal?: AbortSignal) {
  const response = await fetch(`${apiOrigin()}/api/health`, { signal })
  if (!response.ok) throw new Error('Service unavailable')
  return healthResponseSchema.parse(await response.json()).data
}
