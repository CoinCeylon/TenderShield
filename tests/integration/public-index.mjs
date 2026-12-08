// M04 integration: recorded public evidence -> PostgreSQL index -> compiled read-only API.
// Deterministic and offline (no blockchain provider is contacted). Runs in a temporary schema
// (ts_test_<hex>) that is dropped afterwards; the application schema is never touched.
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { createIsolatedDatabase } from '../../packages/blockchain/coordinator/dist/test-support.js'

assert.ok(process.env.DATABASE_URL, 'DATABASE_URL is required')
const FORBIDDEN = /secret|nonce|witness|seed|mnemonic|private|opening|cbor|password|signed/i
const iso = await createIsolatedDatabase(process.env.DATABASE_URL)
let child
try {
  const env = { ...process.env, DATABASE_URL: iso.url }
  const run = () => JSON.parse(execFileSync(process.execPath, ['packages/blockchain/coordinator/scripts/import.mjs', '--no-journal'], { env, encoding: 'utf8' }).trim().split('\n')[0])
  const first = run(), second = run()
  assert.deepEqual([first.tenders.created, first.actions.created, first.events.created, first.anchors.created], [4, 60, 33, 34])
  assert.deepEqual([second.tenders.created, second.actions.created, second.events.created, second.anchors.created, second.verificationRun.created], [0, 0, 0, 0, false])
  assert.equal(await iso.db.tender.count(), 4)

  const socket = createServer().listen(0, '127.0.0.1'); await once(socket, 'listening')
  const port = socket.address().port; await new Promise(r => socket.close(r))
  child = spawn(process.execPath, ['apps/api/dist/server.js'], { env: { ...env, PORT: String(port), HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''; child.stdout.on('data', c => { output += c }); child.stderr.on('data', c => { output += c })
  const base = `http://127.0.0.1:${port}`
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${base}/api/version`)).ok) break } catch { /* starting */ } await delay(100) }
  const get = async (path, status = 200) => { const r = await fetch(`${base}${path}`); assert.equal(r.status, status, path); const body = await r.json(); assert.ok(r.headers.get('x-request-id')); return body }
  const scan = (value, path = '$') => {
    if (Array.isArray(value)) value.forEach((v, i) => scan(v, `${path}[${i}]`))
    else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) { assert.ok(!FORBIDDEN.test(k), `forbidden field ${path}.${k}`); scan(v, `${path}.${k}`) }
  }

  const list = await get('/api/tenders'); scan(list)
  assert.equal(list.data.page.total, 4); assert.deepEqual(list.data.items.map(t => t.scenario), ['primary', 'capacity', 'empty', 'withheld'])
  assert.ok(list.data.items.every(t => t.evidenceClass === 'RECORDED_DEMONSTRATION' && t.observation.kind === 'RECORDED'))
  assert.ok(list.data.items.every(t => t.audit.freshness.lastSuccessfulKind === 'RECORDED'))
  assert.equal((await get('/api/tenders?limit=2&offset=2')).data.items.length, 2)

  const withheld = list.data.items.find(t => t.scenario === 'withheld')
  const detail = await get(`/api/tenders/${withheld.contract}`); scan(detail)
  assert.ok(detail.data.slots.every(s => s.revealed || s.amountCents === null), 'unrevealed amounts must not be exposed')
  assert.equal(detail.data.reference.agreesWithContract, true)
  for (const t of list.data.items) {
    const events = await get(`/api/tenders/${t.contract}/events?limit=100`); scan(events)
    assert.equal(events.data.chainComplete, true); assert.equal(events.data.items.length, t.audit.events)
    const v = await get(`/api/tenders/${t.contract}/verification?limit=100`); scan(v)
    assert.ok(v.data.items.every(i => i.verdict === 'VERIFIED' && i.anchors.length === 1 && i.observation.kind === 'RECORDED'))
  }
  const summary = await get('/api/audit/summary'); scan(summary)
  assert.equal(summary.data.events.total, 33); assert.equal(summary.data.verification.counts.VERIFIED, 33)
  assert.equal(summary.data.anchors.m01Feasibility.length, 1); assert.equal(summary.data.trust.depthIsFinality, false)
  assert.ok(summary.data.providers.every(p => p.status === 'UNKNOWN'), 'a recorded import must not claim live provider status')
  await get(`/api/tenders/${'0'.repeat(64)}`, 404)
  await get('/api/tenders?nonce=1', 400)
  assert.equal(output.includes(iso.url), false); assert.equal(output.includes(new URL(iso.url).password || '\u0000'), false)
  console.info('Public index: recorded import x2 idempotent, 5 read-only endpoints, privacy scan and fail-closed inputs verified.')
} finally {
  if (child && child.exitCode === null) { child.kill('SIGTERM'); await once(child, 'exit') }
  await iso.drop()
}
