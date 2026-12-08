import { existsSync } from 'node:fs'
import { loadEnvFile } from 'node:process'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Database tests use an isolated, temporary PostgreSQL schema (never the application schema).
const env = fileURLToPath(new URL('../../../.env', import.meta.url))
if (!process.env.DATABASE_URL && existsSync(env)) loadEnvFile(env)
export default defineConfig({ test: { include: ['src/**/*.test.ts'], testTimeout: 30000, hookTimeout: 60000, fileParallelism: false } })
