// Isolated PostgreSQL schemas for tests: each run creates a uniquely named temporary schema
// (ts_test_<hex>), applies the committed migrations inside it, and drops only that schema.
// The application schema and its data are never touched.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createDatabase, type Database } from '@tendershield/database'

const migrations = fileURLToPath(new URL('../../../database/prisma/migrations/', import.meta.url))
const SCHEMA = /^ts_test_[0-9a-f]{12}$/

export interface IsolatedDatabase { db: Database; url: string; schema: string; drop(): Promise<void> }
// Guard used by tests: generated queries must not reach the application schema.
export async function assertIsolated(iso: IsolatedDatabase) {
  const rows = await iso.db.$queryRawUnsafe<{ s: string }[]>('SELECT current_schema() AS s')
  assert.equal(rows[0]?.s, iso.schema)
}

/** Statements of the committed migration files, in order (comments removed). */
export function migrationStatements(): string[] {
  return readdirSync(migrations, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort()
    .flatMap(name => readFileSync(`${migrations}${name}/migration.sql`, 'utf8').split('\n').filter(l => !l.trimStart().startsWith('--')).join('\n').split(/;\s*\n/))
    .map(s => s.trim().replace(/;$/, '')).filter(Boolean)
}

export async function createIsolatedDatabase(baseUrl = process.env.DATABASE_URL): Promise<IsolatedDatabase> {
  assert.ok(baseUrl, 'DATABASE_URL is required for database tests')
  const schema = `ts_test_${randomBytes(6).toString('hex')}`
  const admin = createDatabase(baseUrl)
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`)
  const url = new URL(baseUrl)
  url.searchParams.set('options', `-c search_path=${schema}`)
  // Both: schema-qualified generated queries AND search_path for raw SQL (migrations, constraints).
  const db = createDatabase(url.href, { schema })
  try { for (const statement of migrationStatements()) await db.$executeRawUnsafe(statement) }
  catch (error) { await db.$disconnect(); await dropSchema(admin, schema); await admin.$disconnect(); throw error }
  return {
    db, url: url.href, schema,
    async drop() { await db.$disconnect(); await dropSchema(admin, schema); await admin.$disconnect() },
  }
}
async function dropSchema(admin: Database, schema: string) {
  assert.match(schema, SCHEMA, 'refusing to drop a schema that is not a temporary test schema')
  await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`)
}
