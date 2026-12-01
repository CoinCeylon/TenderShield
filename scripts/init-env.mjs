import { randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'

const password = randomBytes(32).toString('hex')
const contents = `# Local development only; never commit this file.\nNODE_ENV=development\nHOST=127.0.0.1\nPORT=4000\nCORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173\nPOSTGRES_DB=tendershield\nPOSTGRES_USER=tendershield\nPOSTGRES_PASSWORD=${password}\nPOSTGRES_PORT=5432\nDATABASE_URL=postgresql://tendershield:${password}@127.0.0.1:5432/tendershield\n`
try {
  writeFileSync(new URL('../.env', import.meta.url), contents, { flag: 'wx', mode: 0o600 })
  console.info('Created ignored .env with random local credentials (mode 0600).')
} catch (error) {
  if (error.code === 'EEXIST') console.info('Existing .env preserved; no credentials changed.')
  else throw error
}
