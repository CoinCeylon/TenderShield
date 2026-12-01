import { randomUUID } from 'node:crypto'
import express, { type ErrorRequestHandler, type Express } from 'express'
import cors from 'cors'
import { APP_VERSION, type ApiResponse, type HealthData, type VersionData } from '@tendershield/shared'
import type { Logger } from './logger.js'

export interface AppDependencies {
  checkDatabase: () => Promise<void>
  corsOrigins: string[]
  logger: Logger
}
export function createApp({ checkDatabase, corsOrigins, logger }: AppDependencies): Express {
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
  app.use((_req, _res, next) => next(new HttpError(404, 'NOT_FOUND', 'Resource not found')))
  app.use(errorHandler)
  return app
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
