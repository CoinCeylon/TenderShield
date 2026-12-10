// M03 Cardano audit-anchor coordinator CLI (single worker, existing disposable Preprod wallet).
//   plan       read-only: verify Midnight evidence, print payload digests/keys (writes tmp/m03/plan.json)
//   preflight  read-only + local signing: Preprod identity, balance, parameters, one built/inspected tx (no submit)
//   run        submit anchors sequentially (journal-before-submit); stops on any uncertainty
//   track      reconcile/track all journaled anchors toward depth k=10 (no new submissions)
// Options: --scenario a,b  --events E1,E2  --limit N (max new submissions)  --rebroadcast
// Sources (M06-C1): recorded M02 sources plus approved live sources from m06-live-sources.json, loaded and
// validated by audit-sources.mjs. Without --scenario only the recorded sources are selected (unchanged M03
// behaviour); a live source is anchored only when named explicitly. Every selected tender is bound to its
// configuration and its event chain must be a valid prefix before anything is planned or submitted.
// The plan for recorded-only selections stays tmp/m03/plan.json; any selection with a live source writes
// tmp/m06/anchor-plan-<scenarios>.json so the M03 plan is never overwritten.
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { collectAuditSources, loadAuditSources, selectSources } from './audit-sources.mjs';
import { buildPayload, AuditCoordinator, FileStore, KoiosDestination, MeshSigner, acquireWorkerLock } from '../../../../blockchain/cardano/dist/audit/index.js';

const root = fileURLToPath(new URL('../../../../../', import.meta.url));
const walletDirectory = `${root}wallets/m01-cardano-preprod`;
const storeDirectory = `${walletDirectory}/audit`;
const [mode = 'plan', ...rest] = process.argv.slice(2);
const opt = name => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : undefined; };
assert.ok(['plan', 'preflight', 'run', 'track'].includes(mode), 'mode must be plan|preflight|run|track');
const scenarios = opt('scenario')?.split(','), events = opt('events')?.split(','), limit = Number(opt('limit') ?? 33);
const delay = ms => new Promise(r => setTimeout(r, ms));
const log = x => console.log(JSON.stringify(x));

const manifest = loadAuditSources();
const tenders = scenarios ? selectSources(manifest.sources, scenarios) : manifest.sources.filter(s => s.evidenceClass === 'RECORDED_DEMONSTRATION');
assert.ok(tenders.length, 'no matching scenario');
const collected = await collectAuditSources(tenders, { log, cacheDir: `${root}tmp/m03/indexer-blocks`, requireTerminal: false });
const plan = collected.tenders.flatMap(t => t.events.map(e => ({ scenario: t.scenario, evidenceClass: t.evidenceClass, built: buildPayload(e) })))
  .filter(p => !events || events.includes(p.built.event));
const live = tenders.some(t => t.evidenceClass === 'LIVE');
const planPath = live ? `${root}tmp/m06/anchor-plan-${tenders.map(t => t.scenario).join('-')}.json` : `${root}tmp/m03/plan.json`;
await mkdir(planPath.slice(0, planPath.lastIndexOf('/')), { recursive: true });
await writeFile(planPath, JSON.stringify({ midnightFinalizedHeight: collected.node.finalizedHeight, events: plan.map(p => ({ scenario: p.scenario, evidenceClass: p.evidenceClass, event: p.built.event, contract: p.built.contract, midnightTx: p.built.tx, key: p.built.key, digest: p.built.digest, payload: p.built.payload })) }, null, 2));
log({ stage: 'plan', events: plan.length, midnightFinalizedHeight: collected.node.finalizedHeight, written: planPath.replace(root, '') });
if (mode === 'plan') { for (const p of plan) log({ scenario: p.scenario, evidenceClass: p.evidenceClass, event: p.built.event, midnightTx: p.built.tx, digest: p.built.digest, key: p.built.key }); process.exit(0); }

const destination = new KoiosDestination();
const signer = new MeshSigner(walletDirectory, destination);
const store = new FileStore(storeDirectory); await store.init();
const coordinator = new AuditCoordinator(store, destination, signer, { rebroadcast: rest.includes('--rebroadcast') });
await coordinator.verifyNetwork();
const address = await signer.address();
assert.equal(address, manifest.anchoringAddress, 'wallet address differs from the published anchoring address');

if (mode === 'preflight') {
  const utxos = await destination.mesh.fetchAddressUTxOs(address);
  const lovelace = utxos.reduce((s, u) => s + BigInt(u.output.amount.find(a => a.unit === 'lovelace')?.quantity ?? 0), 0n);
  const preview = await coordinator.preview(plan[0].built);
  log({ stage: 'preflight', network: 'preprod', magic: '1', address, utxos: utxos.length, balanceLovelace: String(lovelace), firstEvent: plan[0].built.event, ...preview, note: 'built and signed locally; NOT submitted' });
  process.exit(0);
}

const release = await acquireWorkerLock(`${walletDirectory}/audit.lock`);
let submitted = 0, exitCode = 0;
try {
  const waitFor = async (built, done, maxMs = 900000) => {
    const start = Date.now();
    for (;;) {
      const r = await coordinator.step(built);
      log({ event: built.event, key: built.key.slice(0, 16), status: r.record.status, action: r.action, tx: r.record.attempts.at(-1)?.txHash, depth: r.record.confirmation?.depth });
      if (done(r)) return r;
      if (['submission-uncertain', 'rebroadcast-uncertain', 'failed-needs-review', 'duplicate-detected', 'inputs-spent-elsewhere', 'rollback-detected'].includes(r.action) && r.record.status !== 'SUBMITTED') return r;
      if (Date.now() - start > maxMs) return r;
      await delay(20000);
    }
  };
  if (mode === 'run') {
    for (const p of plan) {
      const existing = await store.get(p.built.key);
      if (!existing && submitted >= limit) { log({ stage: 'limit-reached', limit }); break; }
      const r = await waitFor(p.built, x => ['INCLUDED', 'CONFIRMED', 'FAILED'].includes(x.record.status));
      if (!existing) submitted++;
      if (!['INCLUDED', 'CONFIRMED'].includes(r.record.status)) { log({ stage: 'stopped', reason: `${p.built.event} is ${r.record.status}/${r.action}; reconcile before further submission` }); exitCode = 2; break; }
    }
  } else {
    for (const p of plan) {
      if (!(await store.get(p.built.key))) continue;
      const r = await waitFor(p.built, x => ['CONFIRMED', 'FAILED'].includes(x.record.status), 1800000);
      if (r.record.status !== 'CONFIRMED') exitCode = 2;
    }
  }
} finally { await release(); }
const records = await store.list();
log({ stage: 'summary', submittedThisRun: submitted, records: records.length, byStatus: records.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {}) });
process.exit(exitCode);
