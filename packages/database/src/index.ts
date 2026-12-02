import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from './generated/prisma/client.ts'

export function createDatabase(databaseUrl: string) {
  const adapter = new PrismaPg({ connectionString: databaseUrl, max: 5, connectionTimeoutMillis: 3000, idleTimeoutMillis: 10000, query_timeout: 3000, statement_timeout: 3000 })
  return new PrismaClient({ adapter, log: [] })
}
export async function checkDatabase(database: ReturnType<typeof createDatabase>): Promise<void> {
  const rows = await database.$queryRaw<Array<{ value: number }>>`SELECT 1::int AS value`
  if (rows[0]?.value !== 1) throw new Error('Database readiness check failed')
}
