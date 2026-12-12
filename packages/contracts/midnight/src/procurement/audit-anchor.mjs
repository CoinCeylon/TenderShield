// M03 Cardano audit-anchor coordinator CLI (single worker, existing disposable Preprod wallet).
//   plan       read-only: verify Midnight evidence, print payload digests/keys; writes a NEW plan file
//              (tmp/m03/plan-<time>.json, or tmp/m06/anchor-plan-<scenarios>-<time>.json for live sources),
//              created exclusively, so no existing plan is ever overwritten
//   preflight  read-only + local signing: Preprod identity, balance, parameters, one built/inspected tx (no submit)
//   run        submit anchors sequentially (journal-before-submit); stops on any uncertainty
//   track      reconcile/track all journaled anchors toward depth k=10 (no new submissions for live sources)
// Options: --scenario a,b  --events E1,E2  --limit N (max new submissions)  --rebroadcast
//          --expect-plan <reviewed plan> --expect-sha256 <sha256>   (M06-C Step 5A plan pin)
// Sources (M06-C1): recorded M02 sources plus approved live sources from m06-live-sources.json, loaded and
// validated by audit-sources.mjs. Without --scenario only the recorded sources are selected (unchanged M03
// behaviour); a live source is anchored only when named explicitly. Every selected tender is bound to its
// configuration and its event chain must be a valid prefix before anything is planned or submitted.
// LIVE (M06-C Step 5A): `run` requires the reviewed plan pin. The plan file is read once and hashed before it is
// parsed; it must be self-consistent and bound to the approved sources before any network request. The run then
// collects fresh, verified Midnight evidence (terminal chain required) and the fresh plan must equal the reviewed
// plan in every deterministic field (only a newer midnightFinalizedHeight may differ) before the Cardano side is
// touched. The Cardano destination, anchoring address, payment key and fee limits come from configuration and
// code constants, never from the command line. --events is refused for live sources. Only `plan` writes a plan file.
// Exit codes: 0 done, 1 unexpected error, 2 refused or stopped for review, 3 provider unavailable.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectAuditSources, loadAuditSources, selectSources } from './audit-sources.mjs';
import {
  buildPayload, AuditCoordinator, FileStore, KoiosDestination, MeshSigner, acquireWorkerLock, paymentKeyHashOf,
  parseAnchorArguments, pinArgumentProblems, readPinnedPlan, planBindingProblems, planDifferences, planDocument, serializePlan,
  LiveSafetyError, ProviderUnavailable, LIVE_MAX_FEE_LOVELACE, LIVE_TOTAL_FEE_LOVELACE,
} from '../../../../blockchain/cardano/dist/audit/index.js';

const root = fileURLToPath(new URL('../../../../../', import.meta.url));
const walletDirectory = `${root}wallets/m01-cardano-preprod`;
const storeDirectory = `${walletDirectory}/audit`;
const delay = ms => new Promise(r => setTimeout(r, ms));
const log = x => console.log(JSON.stringify(x));
const brief = e => String(e?.message ?? e).split('\n')[0].slice(0, 200);
const refuse = (reason, detail) => { log({ stage: 'refused', reason, ...(detail === undefined ? {} : { detail }) }); process.exit(2); };
const unavailable = (reason, detail) => { log({ stage: 'unavailable', reason, detail }); process.exit(3); };
const isUnavailable = e => e instanceof ProviderUnavailable || e?.name === 'SourceUnavailable' || e?.constructor?.name === 'SourceUnavailable';

// ---- 1. arguments, approved sources and pin rules (local only; no network) ----
const { args, problems } = parseAnchorArguments(process.argv.slice(2));
if (problems.length) refuse('invalid arguments', problems);
let manifest, tenders;
try { manifest = loadAuditSources(); } catch (e) { refuse('approved source configuration is invalid', brief(e)); }
try { tenders = args.scenarios ? selectSources(manifest.sources, args.scenarios) : manifest.sources.filter(s => s.evidenceClass === 'RECORDED_DEMONSTRATION'); }
catch (e) { refuse('source selection refused', brief(e)); }
if (!tenders.length) refuse('no matching scenario');
const live = tenders.some(t => t.evidenceClass === 'LIVE'), recorded = tenders.some(t => t.evidenceClass !== 'LIVE');
const pinProblems = pinArgumentProblems(args, { live, recorded });
if (pinProblems.length) refuse('plan pin arguments refused', pinProblems);

// ---- 2. reviewed plan: read once, hash before parsing, self-consistency, binding (no network) ----
let pinned;
if (args.expectPlan !== undefined) {
  let bytes;
  try { bytes = await readFile(resolve(process.cwd(), args.expectPlan)); } catch (e) { refuse('reviewed plan is unreadable', e?.code ?? brief(e)); }
  try { pinned = readPinnedPlan(bytes, args.expectSha256); } catch (e) { refuse('reviewed plan rejected', brief(e)); }
  const binding = planBindingProblems(pinned, tenders, manifest.excluded);
  if (binding.length) refuse('reviewed plan does not match the approved sources', binding.slice(0, 20));
  log({ stage: 'pin-accepted', sha256: args.expectSha256, events: pinned.events.length, pinnedMidnightFinalizedHeight: pinned.midnightFinalizedHeight });
}

// ---- 3. fresh verified evidence (terminal chain required when pinned) and comparison ----
let collected;
try { collected = await collectAuditSources(tenders, { log, cacheDir: `${root}tmp/m03/indexer-blocks`, requireTerminal: pinned !== undefined }); }
catch (e) { if (isUnavailable(e)) unavailable('Midnight source unavailable', brief(e)); refuse('verified collection failed', brief(e)); }
const plan = collected.tenders.flatMap(t => t.events.map(e => ({ scenario: t.scenario, evidenceClass: t.evidenceClass, built: buildPayload(e) })))
  .filter(p => !args.events || args.events.includes(p.built.event));
const fresh = planDocument(collected.node.finalizedHeight, plan);
const planDirectory = live ? `${root}tmp/m06` : `${root}tmp/m03`;
const planBase = live ? `anchor-plan-${tenders.map(t => t.scenario).join('-')}` : 'plan';
/** New file, unique name, exclusive create: never overwrites a plan or report. */
const writeNew = async suffix => {
  await mkdir(planDirectory, { recursive: true });
  const path = `${planDirectory}/${planBase}-${new Date().toISOString().replace(/[:.]/g, '-')}${suffix}.json`;
  await writeFile(path, serializePlan(fresh), { flag: 'wx' });
  return path.replace(root, '');
};
if (pinned) {
  const binding = planBindingProblems(fresh, tenders, manifest.excluded);
  const differences = [...binding, ...planDifferences(pinned, fresh)];
  if (differences.length) {
    let written; try { written = await writeNew('.rejected'); } catch (e) { written = `not written (${e?.code ?? brief(e)})`; }
    refuse('fresh evidence differs from the reviewed plan', { differences: differences.slice(0, 40), written });
  }
  log({ stage: 'pin-verified', deterministicPlan: 'identical', events: fresh.events.length, midnightFinalizedHeight: fresh.midnightFinalizedHeight, pinnedMidnightFinalizedHeight: pinned.midnightFinalizedHeight });
}
if (args.mode === 'plan') {
  const written = await writeNew('');
  log({ stage: 'plan', events: plan.length, midnightFinalizedHeight: fresh.midnightFinalizedHeight, written });
  for (const p of plan) log({ scenario: p.scenario, evidenceClass: p.evidenceClass, event: p.built.event, midnightTx: p.built.tx, digest: p.built.digest, key: p.built.key });
  process.exit(0);
}
log({ stage: 'plan', events: plan.length, midnightFinalizedHeight: fresh.midnightFinalizedHeight, written: null });

// ---- 4. Cardano destination (configuration-bound) ----
let policy;
if (live) {
  if (!/^addr_test1[0-9a-z]+$/.test(manifest.anchoringAddress)) refuse('approved anchoring address is not a test-network address');
  policy = {
    anchoringAddress: manifest.anchoringAddress, paymentKeyHash: paymentKeyHashOf(manifest.anchoringAddress),
    keys: plan.map(p => p.built.key), contracts: tenders.map(t => t.contract),
    maxFeeLovelace: LIVE_MAX_FEE_LOVELACE, totalFeeLovelace: LIVE_TOTAL_FEE_LOVELACE,
  };
}
const destination = new KoiosDestination();
const signer = new MeshSigner(walletDirectory, destination);
const store = new FileStore(storeDirectory); await store.init();
const coordinator = new AuditCoordinator(store, destination, signer, {
  rebroadcast: args.rebroadcast, ...(policy ? { live: policy } : {}), ...(live && args.mode === 'track' ? { allowNewSubmissions: false } : {}),
});
let address;
try {
  await coordinator.verifyNetwork();
  address = await signer.address();
} catch (e) { if (isUnavailable(e)) unavailable('Cardano provider unavailable', brief(e)); refuse('Cardano destination refused', brief(e)); }
if (address !== manifest.anchoringAddress) refuse('wallet address differs from the published anchoring address');

if (args.mode === 'preflight') {
  try {
    if (policy) log({ stage: 'live-precheck', ...stringify(await coordinator.livePrecheck(plan.map(p => p.built))) });
    const utxos = await destination.mesh.fetchAddressUTxOs(address);
    const lovelace = utxos.reduce((s, u) => s + BigInt(u.output.amount.find(a => a.unit === 'lovelace')?.quantity ?? 0), 0n);
    const preview = await coordinator.preview(plan[0].built);
    log({ stage: 'preflight', network: 'preprod', magic: '1', address, utxos: utxos.length, balanceLovelace: String(lovelace), firstEvent: plan[0].built.event, ...preview, note: 'built and signed locally; NOT submitted' });
    process.exit(0);
  } catch (e) {
    if (isUnavailable(e)) unavailable('provider unavailable during preflight', brief(e));
    refuse('preflight refused', brief(e));
  }
}

// ---- 5. run / track inside the single worker lock ----
function stringify(o) { return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'bigint' ? String(v) : v])); }
const release = await acquireWorkerLock(`${walletDirectory}/audit.lock`);
let submitted = 0, exitCode = 0;
try {
  if (policy && args.mode === 'run') log({ stage: 'live-precheck', ...stringify(await coordinator.livePrecheck(plan.map(p => p.built))) });
  const waitFor = async (built, done, maxMs = 900000) => {
    const start = Date.now();
    for (;;) {
      const r = await coordinator.step(built);
      log({ event: built.event, key: built.key.slice(0, 16), status: r.record.status, action: r.action, tx: r.record.attempts.at(-1)?.txHash, depth: r.record.confirmation?.depth });
      if (done(r)) return r;
      if (['submission-uncertain', 'rebroadcast-uncertain', 'failed-needs-review', 'duplicate-detected', 'inputs-spent-elsewhere', 'rollback-detected', 'new-submission-not-permitted'].includes(r.action) && r.record.status !== 'SUBMITTED') return r;
      if (Date.now() - start > maxMs) return r;
      await delay(20000);
    }
  };
  if (args.mode === 'run') {
    for (const p of plan) {
      const existing = await store.get(p.built.key);
      if (!existing && submitted >= args.limit) { log({ stage: 'limit-reached', limit: args.limit }); break; }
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
} catch (e) {
  // A safety refusal or outage stops the run; the journal keeps every signed attempt for reconciliation.
  exitCode = e instanceof LiveSafetyError ? 2 : isUnavailable(e) ? 3 : 1;
  log({ stage: exitCode === 3 ? 'unavailable' : 'stopped', reason: brief(e) });
} finally { await release(); }
const records = await store.list();
log({ stage: 'summary', submittedThisRun: submitted, records: records.length, byStatus: records.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {}) });
process.exit(exitCode);
