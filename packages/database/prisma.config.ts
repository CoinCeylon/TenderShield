import { existsSync } from 'node:fs'
import { loadEnvFile } from 'node:process'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'prisma/config'

const localEnv = fileURLToPath(new URL('../../.env', import.meta.url))
if (existsSync(localEnv)) loadEnvFile(localEnv)
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Generation does not need credentials; migrations fail without a real URL.
  datasource: { url: process.env.DATABASE_URL ?? '' },
})
