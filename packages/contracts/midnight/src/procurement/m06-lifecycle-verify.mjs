// Independent, read-only verification of a live M06 demonstration lifecycle on Midnight Preview.
//
//   node packages/contracts/midnight/src/procurement/m06-lifecycle-verify.mjs [claims.json] [--out result.json] [--skip-scan]
//
// Default claims: packages/contracts/midnight/evidence/m06b3-lifecycle.json (public data only).
// Reads only the public Preview indexer (v4 GraphQL) and node RPC. It opens no wallet, reads no
// browser storage or vault, holds no secret and submits nothing. It uses @midnightntwrk/ledger-v9
// and the generated contract module directly, independently of the browser's own verifier.
// Requires the compiled contract (`node scripts/m02-compile.mjs`, ignored output under generated/).
// Exit code 0 only if every check passes. Network failures are reported as failures, never skipped.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as lr from '@midnightntwrk/ledger-v9';
import * as rt from '@midnight-ntwrk/compact-runtime';
import { ledger } from '../../generated/procurement/contract/index.js';

const root = new URL('../../../../../', import.meta.url);
const args = process.argv.slice(2);
const flag = name => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const skipScan = args.includes('--skip-scan') && (args.splice(args.indexOf('--skip-scan'), 1), true);
const outPath = flag('--out');
const claimsPath = args[0] ?? fileURLToPath(new URL('packages/contracts/midnight/evidence/m06b3-lifecycle.json', root));
const claims = JSON.parse(readFileSync(claimsPath, 'utf8'));
// A recorded result (e.g. evidence/m06b3-verification.json, 2026-12-10) is historical evidence: never overwrite it.
if (outPath && existsSync(outPath)) throw new Error(`refusing to overwrite existing result ${outPath}; write each new run to a new file`);
const manifest = JSON.parse(readFileSync(new URL('apps/web/src/contract/artifact-manifest.json', root), 'utf8'));

if (claims.network !== 'preview') throw new Error('Only Midnight Preview claims are supported.');
const IDX = 'https://indexer.preview.midnight.network/api/v4/graphql', RPC = 'https://rpc.preview.midnight.network';
const OPERATIONS = ['advance', 'award', 'cancel', 'evaluate', 'noAward', 'publish', 'reveal', 'submit'];
const hex = b => Buffer.from(b).toString('hex'), unhex = h => new Uint8Array(Buffer.from(h, 'hex'));
const iso = s => new Date(Number(s) * 1000).toISOString();

// Pacing matches audit-source.mjs: at most one request start every 300 ms (~3 req/s) by default,
// override with TS_SOURCE_MIN_INTERVAL_MS. Faster parallel scans triggered HTTP 403 from the
// public Preview load balancer on 2026-12-10.
const MIN_INTERVAL_MS = Number(process.env.TS_SOURCE_MIN_INTERVAL_MS ?? 300);
let nextSlot = 0;
const paced = async () => { const now = Date.now(), wait = Math.max(0, nextSlot - now); nextSlot = Math.max(now, nextSlot) + MIN_INTERVAL_MS; if (wait) await new Promise(r => setTimeout(r, wait)); };
async function post(url, body) {
  for (let attempt = 1; ; attempt++) {
    try {
      await paced();
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
      if (r.status === 403 || r.status === 429) {
        // Provider refusal: honour Retry-After within 120 s, otherwise stop instead of retrying.
        const ra = r.headers.get('retry-after'), wait = ra && /^\d+$/.test(ra) ? Number(ra) * 1000 : null;
        if (wait !== null && wait > 120000) { attempt = 99; throw new Error(`HTTP ${r.status}; provider asked to retry after ${ra} s`); }
        if (wait !== null) await new Promise(res => setTimeout(res, wait));
      }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) { if (attempt >= 6) throw e; await new Promise(res => setTimeout(res, 2000 * 2 ** (attempt - 1))); }
  }
}
const gql = async (query, variables) => { const r = await post(IDX, { query, variables }); if (r.errors) throw new Error(JSON.stringify(r.errors).slice(0, 300)); return r.data; };
const rpc = async (method, params = []) => { const r = await post(RPC, { jsonrpc: '2.0', id: 1, method, params }); if (r.error) throw new Error(JSON.stringify(r.error).slice(0, 300)); return r.result; };
const ledgerOf = state => ledger(rt.ContractState.deserialize(state.serialize()).data);

const out = { verifiedAt: new Date().toISOString(), runKind: 'new run (not the recorded 2026-12-10 result)', claims: claimsPath.replace(fileURLToPath(root), ''), contract: claims.contract, checks: [], steps: [] };
const check = (name, pass, detail) => { out.checks.push({ name, pass: !!pass, ...(detail === undefined ? {} : { detail }) }); };
const attempt = async (name, f) => { try { await f(); } catch (e) { check(name, false, String(e?.message ?? e).slice(0, 300)); } };

const finalized = parseInt((await rpc('chain_getHeader', [await rpc('chain_getFinalizedHead')])).number, 16);
out.finalizedHeight = finalized;
const states = {};
let deployInitial = null, paid = 0n, ledgerFees = 0n;

for (const step of claims.steps) {
  const s = { operation: step.operation, height: step.height, transaction: step.transaction };
  await attempt(`step ${step.operation}`, async () => {
    const b = (await gql(`query($h:Int!){block(offset:{height:$h}){hash timestamp ledgerParameters transactions{hash ... on RegularTransaction{raw transactionResult{status}} contractActions{__typename address state ... on ContractCall{entryPoint}}}}}`, { h: step.height })).block;
    const mine = b.transactions.filter(t => t.contractActions.some(a => a.address === claims.contract));
    const t = mine[0];
    const acts = t ? t.contractActions.filter(a => a.address === claims.contract) : [];
    const canonical = (await rpc('chain_getBlockHash', [step.height])).replace(/^0x/, '') === b.hash;
    const tx = lr.Transaction.deserialize('signature', 'proof', 'binding', unhex(t.raw));
    const actions = [], spends = []; let registrations = 0, unshielded = 0, procurementIntentClean = true;
    for (const intent of (tx.intents ?? new Map()).values()) {
      actions.push(...intent.actions);
      if (intent.dustActions) { spends.push(...intent.dustActions.spends); registrations += intent.dustActions.registrations.length; }
      if (intent.guaranteedUnshieldedOffer || intent.fallibleUnshieldedOffer) unshielded++;
      if (intent.actions.length && (intent.dustActions || intent.guaranteedUnshieldedOffer || intent.fallibleUnshieldedOffer)) procurementIntentClean = false;
    }
    const a = actions[0];
    const kind = a instanceof lr.ContractDeploy ? 'ContractDeploy' : a instanceof lr.MaintenanceUpdate ? 'ContractUpdate' : a instanceof lr.ContractCall ? 'ContractCall' : 'unknown';
    const proofBearing = a instanceof lr.ContractCall;
    const declared = spends.reduce((x, y) => x + y.vFee, 0n), fee = tx.fees(lr.LedgerParameters.deserialize(unhex(b.ledgerParameters)));
    paid += declared; ledgerFees += fee;
    if (kind === 'ContractDeploy') deployInitial = a.initialState;
    const state = lr.ContractState.deserialize(unhex(acts[0].state)); states[step.operation] = state;
    const phase = ledgerOf(state).phase;
    Object.assign(s, { blockTime: new Date(Number(b.timestamp)).toISOString(), status: t.transactionResult.status, finalized: finalized >= step.height, canonical, action: kind + (proofBearing ? `:${a.entryPoint}` : ''), proofBearing, dustSpends: spends.length, dustRegistrations: registrations, unshieldedOffers: unshielded, declaredFeeSpeck: String(declared), ledgerFeeSpeck: String(fee), phase });
    if (kind === 'ContractUpdate') s.update = a.updates.map(u => u.authority ? { committee: u.authority.committee.length, threshold: u.authority.threshold, counter: String(u.authority.counter) } : u.constructor.name);
    const pass = mine.length === 1 && acts.length === 1 && t.hash === step.transaction && tx.transactionHash() === step.transaction
      && t.transactionResult.status === 'SUCCESS' && s.finalized && canonical && actions.length === 1
      && kind === step.kind && (step.entryPoint === null || a.entryPoint === step.entryPoint)
      && acts[0].__typename === step.kind && (step.entryPoint === null || acts[0].entryPoint === step.entryPoint)
      && !tx.guaranteedOffer && (!tx.fallibleOffer || tx.fallibleOffer.size === 0)
      && spends.length === 1 && registrations === 0 && unshielded === 0 && procurementIntentClean
      && declared >= fee && phase === step.phaseAfter;
    check(`step ${step.operation}: one SUCCESS tx, finalized, canonical, expected action, one DUST spend, no token transfer, phase ${step.phaseAfter}`, pass);
  });
  out.steps.push(s);
}
const sum = { declaredSpeck: String(paid), ledgerSpeck: String(ledgerFees), declaredTDust: (Number(paid) / 1e15).toFixed(6), ledgerTDust: (Number(ledgerFees) / 1e15).toFixed(6), uiReportedTDust: claims.fees?.uiReportedTDust ?? null };
out.fees = sum;
check('fees: declared and ledger totals equal the recorded claims', claims.fees && sum.declaredSpeck === claims.fees.declaredSpeck && sum.ledgerSpeck === claims.fees.ledgerSpeck, sum);
check('proof-bearing transactions: exactly the recorded count', out.steps.filter(s => s.proofBearing).length === claims.proofBearingCount, out.steps.filter(s => s.proofBearing).length);

const first = claims.steps[0].height, last = claims.steps.at(-1).height;
if (!skipScan) await attempt('scan', async () => {
  // The indexer's block offset returns only an action inside that exact block, so every block is queried.
  const hits = []; let next = first;
  const worker = async () => { while (next <= last) { const h = next++; const c = (await gql('query($a:HexEncoded!,$h:Int!){contractAction(address:$a,offset:{blockOffset:{height:$h}}){__typename transaction{hash}}}', { a: claims.contract, h })).contractAction; if (c) hits.push({ height: h, transaction: c.transaction.hash }); } };
  await Promise.all(Array.from({ length: 3 }, worker));
  hits.sort((x, y) => x.height - y.height);
  out.scan = { from: first, to: last, blocks: last - first + 1, actions: hits.length };
  check(`scan: blocks ${first}..${last} hold exactly the recorded actions at the contract`, JSON.stringify(hits) === JSON.stringify(claims.steps.map(s => ({ height: s.height, transaction: s.transaction }))), out.scan);
});
else out.scan = 'skipped (--skip-scan)';

await attempt('final state', async () => {
  const c = (await gql('query($a:HexEncoded!){contractAction(address:$a){state transaction{hash block{height}}}}', { a: claims.contract })).contractAction;
  check('latest indexed action is the final recorded transaction (nothing after it)', c.transaction.hash === claims.steps.at(-1).transaction, c.transaction.block.height);
  const state = lr.ContractState.deserialize(unhex(c.state)), L = ledgerOf(state);
  const names = state.operations().map(n => typeof n === 'string' ? n : Buffer.from(n).toString()).sort();
  check('verifier keys: exactly 8 operations, each equal to the pinned manifest SHA-256', JSON.stringify(names) === JSON.stringify(OPERATIONS) && OPERATIONS.every(n => createHash('sha256').update(state.operation(n).verifierKey).digest('hex') === manifest.circuits[n].verifier.sha256));
  const before = deployInitial.maintenanceAuthority, after = state.maintenanceAuthority;
  check('maintenance authority: 1 key at deploy, revoked to an empty committee (threshold 1, counter 1)', before.committee.length === 1 && before.counter === 0n && after.committee.length === 0 && after.threshold === 1 && after.counter === 1n, { committee: after.committee.length, threshold: after.threshold, counter: String(after.counter) });
  const rules = x => ({ budgetCents: String(x.budget), minExperience: String(x.minExperience), minWarranty: String(x.minWarranty), submissionEnd: iso(x.submissionEnd), revealEnd: iso(x.revealEnd), buyer: hex(x.buyer), tender: hex(x.tender) });
  out.rules = rules(L.rules);
  check('rules: equal to the claims and unchanged since deploy', JSON.stringify(out.rules) === JSON.stringify(claims.rules) && JSON.stringify(rules(ledgerOf(deployInitial).rules)) === JSON.stringify(claims.rules));
  const at = Object.fromEntries(out.steps.map(s => [s.operation, Date.parse(s.blockTime) / 1000])), S = Number(L.rules.submissionEnd), R = Number(L.rules.revealEnd);
  check('deadlines: deploy..submit before S; advance and reveal in [S, R); evaluate and award at or after R', ['deploy', 'revoke', 'publish', 'submit'].every(k => at[k] < S) && at.advance >= S && at.reveal >= S && at.reveal < R && at.evaluate >= R && at.award >= R);
  check('registry: exactly the recorded supplier', L.registryCount === 1n && L.registry.member(unhex(claims.supplier)));
  const sub = ledgerOf(states.submit), commitments = [...sub.commitments], slots = [...sub.slots];
  check('submit: one sealed commitment, slot unrevealed with amount 0', commitments.length === 1 && hex(commitments[0][0]) === claims.supplier && hex(commitments[0][1]) === claims.commitment && slots.length === 1 && hex(slots[0][1].supplier) === claims.supplier && !slots[0][1].revealed && slots[0][1].amount === 0n);
  const rev = ledgerOf(states.reveal), rslots = [...rev.slots];
  check('reveal: slot revealed with the recorded amount; commitment unchanged', rslots.length === 1 && rslots[0][1].revealed && String(rslots[0][1].amount) === claims.winningAmountCents && hex([...rev.commitments][0][1]) === claims.commitment);
  const ev = ledgerOf(states.evaluate);
  check('evaluate: EVALUATED with the recorded winner and amount', ev.phase === 3 && ev.winnerPresent && hex(ev.winner) === claims.supplier && String(ev.winningAmount) === claims.winningAmountCents);
  out.outcome = { phase: L.phase, winnerPresent: L.winnerPresent, winner: hex(L.winner), winningAmountCents: String(L.winningAmount), winningIndex: String(L.winningIndex) };
  check('final: AWARDED (4) to the recorded supplier at the recorded amount, within budget', L.phase === 4 && L.winnerPresent && hex(L.winner) === claims.supplier && String(L.winningAmount) === claims.winningAmountCents && L.winningAmount <= L.rules.budget);
});

out.pass = out.checks.length > 0 && out.checks.every(c => c.pass);
const text = JSON.stringify(out, (k, v) => typeof v === 'bigint' ? v.toString() : v, 2);
if (outPath) writeFileSync(outPath, text + '\n');
console.log(text);
process.exitCode = out.pass ? 0 : 1;
