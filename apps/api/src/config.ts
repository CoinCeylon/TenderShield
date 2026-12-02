import { z } from 'zod'

const originSchema = z.string().url().refine(value => {
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  return ['http:', 'https:'].includes(url.protocol) && url.origin === value && !url.username && !url.password
})
const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.enum(['127.0.0.1', '0.0.0.0', 'localhost']).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().url().refine(value => URL.canParse(value) && ['postgres:', 'postgresql:'].includes(new URL(value).protocol)),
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
