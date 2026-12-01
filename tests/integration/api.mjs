import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'

assert.ok(process.env.DATABASE_URL, 'DATABASE_URL is required')
async function unusedPort() {
  const socket = createServer().listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const port = socket.address().port
  await new Promise(resolve => socket.close(resolve))
  return port
}
async function verify(databaseUrl, expectedHealth) {
  const port = await unusedPort()
  const child = spawn(process.execPath, ['apps/api/dist/server.js'], {
    env: { ...process.env, DATABASE_URL: databaseUrl, PORT: String(port), HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout.on('data', chunk => { output += chunk.toString() })
  child.stderr.on('data', chunk => { output += chunk.toString() })
  const exited = once(child, 'exit')
  try {
    const base = `http://127.0.0.1:${port}`
    let ready = false
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        const response = await fetch(`${base}/api/version`, { signal: AbortSignal.timeout(1000) })
        if (response.ok) {
          assert.equal((await response.json()).data.version, '0.1.0')
          ready = true
          break
        }
      } catch { /* Wait only for the owned child process to become ready. */ }
      if (child.exitCode !== null) break
      await delay(100)
    }
    assert.ok(ready, 'Compiled API did not become ready')
    const health = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(8000) })
    assert.equal(health.status, expectedHealth)
    const body = await health.json()
    assert.equal(body.ok, expectedHealth === 200)
    if (expectedHealth === 200) assert.equal(body.data.database, 'connected')
    else assert.equal(body.error.code, 'SERVICE_UNAVAILABLE')
    child.kill('SIGTERM')
    const timeout = setTimeout(() => child.kill('SIGKILL'), 12000)
    const [exitCode, signal] = await exited
    clearTimeout(timeout)
    assert.equal(exitCode, 0, 'Graceful shutdown must exit successfully')
    assert.equal(signal, null)
    assert.equal(output.includes(databaseUrl), false, 'Logs must not expose the database URL')
    const password = new URL(databaseUrl).password
    if (password) assert.equal(output.includes(password), false, 'Logs must not expose the database password')
    assert.ok(output.includes('"event":"shutdown"'))
    console.info(`Compiled API: version 200, health ${expectedHealth}, redacted logs and SIGTERM shutdown verified.`)
  } finally {
    if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await exited }
  }
}
await verify(process.env.DATABASE_URL, 200)
const unavailable = new URL(process.env.DATABASE_URL)
unavailable.hostname = '127.0.0.1'
unavailable.port = String(await unusedPort())
await verify(unavailable.href, 503)
