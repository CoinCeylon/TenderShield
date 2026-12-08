import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from './generated/prisma/client.ts'

export { Prisma } from './generated/prisma/client.ts'
export type { Tender, ContractAction, AuditEvent, CardanoAnchor, VerificationRun, EventVerification, AnchorCoordination, IndexerCursor, WorkerLock, EvidenceClass, ObservationKind } from './generated/prisma/client.ts'

/**
 * `schema` qualifies generated queries (Prisma names tables schema-qualified; search_path alone is not
 * enough). When omitted, a `search_path` given in the URL's `options` parameter is used, so one URL
 * selects the same schema for raw SQL and generated queries (used by isolated test schemas).
 */
export function createDatabase(databaseUrl: string, options: { schema?: string } = {}) {
  const schema = options.schema ?? searchPathOf(databaseUrl)
  const adapter = new PrismaPg({ connectionString: databaseUrl, max: 5, connectionTimeoutMillis: 3000, idleTimeoutMillis: 10000, query_timeout: 3000, statement_timeout: 3000 }, schema ? { schema } : undefined)
  return new PrismaClient({ adapter, log: [] })
}
export type Database = ReturnType<typeof createDatabase>
export async function checkDatabase(database: Database): Promise<void> {
  const rows = await database.$queryRaw<Array<{ value: number }>>`SELECT 1::int AS value`
  if (rows[0]?.value !== 1) throw new Error('Database readiness check failed')
}
function searchPathOf(databaseUrl: string): string | undefined {
  if (!URL.canParse(databaseUrl)) return undefined
  const match = /(?:^|\s)-c\s*search_path=([a-z_][a-z0-9_]*)(?:\s|$)/.exec(new URL(databaseUrl).searchParams.get('options') ?? '')
  return match?.[1]
}
