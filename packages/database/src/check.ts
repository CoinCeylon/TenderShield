import { createDatabase, checkDatabase } from './index.js'

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is required; run pnpm env:init.')
  process.exit(1)
}
const database = createDatabase(url)
try {
  await checkDatabase(database)
  await database.appMetadata.count()
  console.info('PostgreSQL connectivity and migrated Prisma schema verified.')
} catch {
  console.error('Database verification failed. Check local database readiness and migrations.')
  process.exitCode = 1
} finally {
  await database.$disconnect()
}
