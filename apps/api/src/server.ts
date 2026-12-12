import { createDatabase, checkDatabase } from '@tendershield/database'
import { createApp } from './app.js'
import { readConfig } from './config.js'
import { createPrismaPublicIndex } from './public-index.js'
import { safeLog } from './logger.js'

async function start() {
  const config = readConfig(process.env)
  const database = createDatabase(config.DATABASE_URL)
  const publicIndex = createPrismaPublicIndex(database, { staleAfterSeconds: config.PUBLIC_INDEX_STALE_AFTER_SECONDS, anchoringAddress: config.AUDIT_ANCHORING_ADDRESS || null })
  const app = createApp({ checkDatabase: () => checkDatabase(database), corsOrigins: config.CORS_ORIGINS, logger: safeLog, publicIndex })
  const server = app.listen(config.PORT, config.HOST, () => safeLog({ event: 'server_started' }))
  server.requestTimeout = 10000
  server.headersTimeout = 10000
  let closing = false
  const shutdown = (exitCode: number) => {
    if (closing) return
    closing = true
    safeLog({ event: 'shutdown' })
    const timeout = setTimeout(() => {
      safeLog({ event: 'shutdown_timeout' })
      server.closeAllConnections()
      process.exit(1)
    }, 10000)
    timeout.unref()
    server.close(() => {
      void database.$disconnect().then(() => {
        clearTimeout(timeout)
        process.exitCode = exitCode
      }).catch(() => { process.exitCode = 1 })
    })
  }
  server.on('error', () => { safeLog({ event: 'server_error' }); shutdown(1) })
  process.once('SIGINT', () => shutdown(0))
  process.once('SIGTERM', () => shutdown(0))
}
void start().catch(() => { safeLog({ event: 'startup_failed' }); process.exitCode = 1 })
