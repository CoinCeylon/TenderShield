import { randomUUID } from 'node:crypto'
import express, { type ErrorRequestHandler, type Express } from 'express'
import cors from 'cors'
import { APP_VERSION, FORBIDDEN_INPUT_NAMES, auditSummarySchema, contractParamSchema, paginationQuerySchema, tenderDetailSchema, tenderEventsSchema, tenderListSchema, tenderVerificationSchema, type ApiResponse, type HealthData, type VersionData } from '@tendershield/shared'
import { ZodError, type ZodType } from 'zod'
import type { Logger } from './logger.js'
import type { Page, PublicIndex } from './public-index.js'

export interface AppDependencies {
  checkDatabase: () => Promise<void>
  corsOrigins: string[]
  logger: Logger
  /** Read-only public index (PostgreSQL, non-authoritative). Optional: absent means 503 for index routes. */
  publicIndex?: PublicIndex
}
export function createApp({ checkDatabase, corsOrigins, logger, publicIndex }: AppDependencies): Express {
  const app = express()
  app.disable('x-powered-by')
  app.use((_req, res, next) => {
    const requestId = randomUUID()
    const start = performance.now()
    res.locals.requestId = requestId
    res.setHeader('X-Request-Id', requestId)
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.on('finish', () => logger({ event: 'request', requestId, status: res.statusCode, durationMs: Math.round(performance.now() - start) }))
    next()
  })
  app.use(cors({
    origin: (origin, callback) => callback(null, origin === undefined || corsOrigins.includes(origin)),
    methods: ['GET', 'HEAD', 'OPTIONS'],
    credentials: false,
  }))
  app.use(express.json({ limit: '16kb' }))
  app.get('/api/health', async (_req, res, next) => {
    try {
      await checkDatabase()
      res.json({ ok: true, data: { status: 'ok', service: 'tendershield-api', database: 'connected' } } satisfies ApiResponse<HealthData>)
    } catch {
      next(new HttpError(503, 'SERVICE_UNAVAILABLE', 'Service temporarily unavailable'))
    }
  })
  app.get('/api/version', (_req, res) => {
    res.json({ ok: true, data: { service: 'tendershield-api', version: APP_VERSION } } satisfies ApiResponse<VersionData>)
  })
  registerPublicIndexRoutes(app, publicIndex)
  app.use((_req, _res, next) => next(new HttpError(404, 'NOT_FOUND', 'Resource not found')))
  app.use(errorHandler)
  return app
}
const PUBLIC_PREFIXES = ['/api/tenders', '/api/audit']
/** Names anywhere in a query or JSON body that look like private bid or witness material. */
function hasForbiddenName(value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || typeof value !== 'object') return false
  return Object.entries(value).some(([name, inner]) => FORBIDDEN_INPUT_NAMES.test(name) || hasForbiddenName(inner, depth + 1))
}
function registerPublicIndexRoutes(app: Express, index: PublicIndex | undefined) {
  // Public index routes are read-only: GET/HEAD only, no body, no private-looking input. Rejected values are never echoed.
  app.use(PUBLIC_PREFIXES, (req, _res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') { next(new HttpError(405, 'METHOD_NOT_ALLOWED', 'Public index is read-only')); return }
    if (hasForbiddenName(req.query) || hasForbiddenName(req.body)) { next(new HttpError(400, 'FORBIDDEN_INPUT', 'Private bid material is never accepted')); return }
    if (req.body !== undefined && Object.keys(req.body as object).length > 0) { next(new HttpError(400, 'UNEXPECTED_BODY', 'Request body is not accepted')); return }
    if (!index) { next(new HttpError(503, 'INDEX_UNAVAILABLE', 'Public index is not configured')); return }
    next()
  })
  const page = (query: unknown): Page => {
    const parsed = paginationQuerySchema.safeParse(query)
    if (!parsed.success) throw new HttpError(400, 'INVALID_QUERY', 'Invalid pagination parameters')
    return parsed.data
  }
  const contract = (value: unknown): string => {
    const parsed = contractParamSchema.safeParse(value)
    if (!parsed.success) throw new HttpError(400, 'INVALID_CONTRACT', 'Contract must be a lowercase 64-character hex address')
    return parsed.data
  }
  const noQuery = (query: unknown) => { if (query && Object.keys(query).length > 0) throw new HttpError(400, 'INVALID_QUERY', 'Query parameters are not accepted') }
  const send = (schema: ZodType, handler: (req: express.Request) => Promise<unknown>) => async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    try {
      const data = await handler(req)
      if (data === null) throw new HttpError(404, 'NOT_FOUND', 'Tender not found in the public index')
      res.json({ ok: true, data: schema.parse(data) })
    } catch (error) {
      if (error instanceof HttpError) next(error)
      // Responses are schema-validated; a mismatch fails closed instead of emitting unvalidated data.
      else if (error instanceof ZodError) next(new HttpError(500, 'INTERNAL_ERROR', 'An unexpected error occurred'))
      else next(new HttpError(503, 'INDEX_UNAVAILABLE', 'Public index temporarily unavailable'))
    }
  }
  app.get('/api/tenders', send(tenderListSchema, req => index!.listTenders(page(req.query))))
  app.get('/api/tenders/:contract', send(tenderDetailSchema, req => { noQuery(req.query); return index!.getTender(contract(req.params.contract)) }))
  app.get('/api/tenders/:contract/events', send(tenderEventsSchema, req => index!.getEvents(contract(req.params.contract), page(req.query))))
  app.get('/api/tenders/:contract/verification', send(tenderVerificationSchema, req => index!.getVerification(contract(req.params.contract), page(req.query))))
  app.get('/api/audit/summary', send(auditSummarySchema, req => { noQuery(req.query); return index!.getSummary() }))
}
class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message) }
}
export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) { next(error); return }
  let status = 500
  let code = 'INTERNAL_ERROR'
  let message = 'An unexpected error occurred'
  if (error instanceof HttpError) { status = error.status; code = error.code; message = error.message }
  else if (typeof error === 'object' && error !== null && 'type' in error) {
    if (error.type === 'entity.parse.failed') { status = 400; code = 'INVALID_JSON'; message = 'Invalid JSON body' }
    if (error.type === 'entity.too.large') { status = 413; code = 'PAYLOAD_TOO_LARGE'; message = 'Request body is too large' }
  }
  res.status(status).json({ ok: false, error: { code, message }, requestId: res.locals.requestId } satisfies ApiResponse<never>)
}
