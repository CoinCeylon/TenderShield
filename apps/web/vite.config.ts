import { defineConfig, type Connect, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import wasm from 'vite-plugin-wasm'
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { BASE_HEADERS, PREVIEW_HEADERS } from './security-headers'

// Serves the public M02 proving artifacts (keys and binary ZKIR) from the local, ignored compile
// output in development and preview. Only paths listed in the tracked artifact manifest are served;
// the browser still verifies every byte against that manifest (src/lib/midnight/artifacts.ts), so
// this middleware is a convenience, not a trust boundary. Production hosting stages the same files
// with `node scripts/m06-artifacts.mjs stage apps/web/dist`.
function zkArtifacts(): Plugin {
  const generated = fileURLToPath(new URL('../../packages/contracts/midnight/generated/procurement/', import.meta.url))
  const manifest = JSON.parse(readFileSync(new URL('./src/contract/artifact-manifest.json', import.meta.url), 'utf8')) as { circuits: Record<string, Record<string, { path: string; bytes: number }>> }
  const allowed = new Map(Object.values(manifest.circuits).flatMap(c => Object.values(c)).map(e => [e.path, e.bytes]))
  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const path = decodeURIComponent((req.url ?? '').split('?')[0] ?? '').replace(/^\//, '')
    const bytes = allowed.get(path)
    const file = resolve(generated, path)
    if (bytes === undefined || !file.startsWith(generated) || !existsSync(file) || statSync(file).size !== bytes) { next(); return }
    res.setHeader('Content-Type', 'application/octet-stream')
    res.setHeader('Content-Length', String(bytes))
    res.setHeader('Cache-Control', 'no-cache')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    createReadStream(file).pipe(res)
  }
  return {
    name: 'tendershield-zk-artifacts',
    configureServer(server) { server.middlewares.use('/zk/procurement', middleware) },
    configurePreviewServer(server) { server.middlewares.use('/zk/procurement', middleware) },
  }
}

// Local proof server (midnightntwrk/proof-server:9.0.2, infrastructure/compose.midnight.yaml) is
// reached same-origin through this proxy, so no CORS relaxation is needed on the prover.
const proxy = {
  '/api': 'http://127.0.0.1:4000',
  '/proof-server': { target: 'http://127.0.0.1:6300', changeOrigin: true, rewrite: (p: string) => p.replace(/^\/proof-server/, '') },
}

export default defineConfig({
  plugins: [react(), tailwindcss(), wasm(), zkArtifacts()],
  build: { target: 'es2022' },
  worker: { format: 'es', plugins: () => [wasm()] },
  server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy, headers: BASE_HEADERS },
  preview: { host: '127.0.0.1', port: 5173, strictPort: true, proxy, headers: PREVIEW_HEADERS },
})
