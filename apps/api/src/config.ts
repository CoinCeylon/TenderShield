import { z } from 'zod'

const originSchema = z.string().url().refine(value => {
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  return ['http:', 'https:'].includes(url.protocol) && url.origin === value && !url.username && !url.password
})
export const M03_ANCHORING_ADDRESS = 'addr_test1qqzlthf4lw3vj8ayp7ve5u4vz7njpe58gh4k4cvynv4jgp5akax8r3dsrad265ccxy6242u0u0fhukvk8ucs7z0vauqq7n0fjp'
const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.enum(['127.0.0.1', '0.0.0.0', 'localhost']).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().url().refine(value => URL.canParse(value) && ['postgres:', 'postgresql:'].includes(new URL(value).protocol)),
  /** Freshness threshold for the last completed verification run shown by the public index. */
  PUBLIC_INDEX_STALE_AFTER_SECONDS: z.coerce.number().int().min(60).max(30 * 86400).default(86400),
  /** Public Cardano Preprod anchoring address reported by /api/audit/summary (M03 evidence; empty = not reported). */
  AUDIT_ANCHORING_ADDRESS: z.union([z.literal(''), z.string().regex(/^addr_test1[0-9a-z]{50,120}$/)]).default(M03_ANCHORING_ADDRESS),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://127.0.0.1:5173').transform(value => value.split(',').map(origin => origin.trim())).pipe(z.array(originSchema).min(1)),
})
export type Config = z.infer<typeof configSchema>
export function readConfig(env: NodeJS.ProcessEnv): Config {
  const result = configSchema.safeParse(env)
  if (!result.success) {
    // Only field names: never echo environment values or database credentials.
    const fields = [...new Set(result.error.issues.map(issue => issue.path.join('.')))]
    throw new Error(`Invalid configuration fields: ${fields.join(', ')}`)
  }
  return result.data
}
