// M03 read-only auditor. Independently re-derives every expected audit event from Midnight
// Preview (block scan, canonical finalized checks, transition checks, bigint reference
// evaluator), rebuilds payload digests, and checks Cardano Preprod anchors at the published
// anchoring address. Uses no wallet, no coordinator state and submits nothing.
// Default source mode is FRESH: every indexer block is fetched live and nothing is read from the
// coordinator's block cache. `--cached` opts into the verified finalized-block cache (integrity +
// canonicality re-checked) to reduce indexer load; the report records which mode was used.
// A VERIFIED anchor is not proof of Midnight cryptographic validity (EX-01).
// Sources (M06-C1/C2): the recorded M02 sources and the approved live sources (audit-sources.mjs), each
// bound to its configuration; the report keeps every tender's evidence class. Anchor states separate
// missing anchors from pending (included, depth below k), invalid (MISMATCH) and conflicting (DUPLICATE).
// `--recorded-only` restricts the run to the four recorded sources (the original M03 scope).
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { SourceUnavailable } from './audit-source.mjs';
import { collectAuditSources, loadAuditSources, SourceBindingError } from './audit-sources.mjs';
import { evaluateReference } from '../../../../shared/dist/procurement.js';
import { buildPayload, KoiosDestination, indexAnchors, verifyEvent, eventChainProblems, anchorStates, CONFIRMATION_DEPTH } from '../../../../blockchain/cardano/dist/audit/index.js';

const root = fileURLToPath(new URL('../../../../../', import.meta.url));
const manifest = loadAuditSources();
const selected = process.argv.includes('--recorded-only') ? manifest.sources.filter(s => s.evidenceClass === 'RECORDED_DEMONSTRATION') : manifest.sources;
const log = x => console.log(JSON.stringify(x));
const cached = process.argv.includes('--cached');
let collected;
try { collected = await collectAuditSources(selected, { log, cacheDir: cached ? `${root}tmp/m03/indexer-blocks` : undefined }); }
catch (error) {
  if (error instanceof SourceBindingError) { log({ stage: 'summary', status: 'FAILED', reason: `source binding: ${error.message.slice(0, 300)}`, verdicts: 'none issued' }); process.exit(1); }
  if (!(error instanceof SourceUnavailable)) throw error;
  // Fail closed: no verdicts without verified Midnight evidence. Recorded separately; the last good report is kept.
  const report = { observedAt: new Date().toISOString(), status: 'UNAVAILABLE', sourceMode: cached ? 'verified-cache' : 'fresh', reason: `Midnight source unavailable: ${error.message}`, verdicts: 'none issued' };
  await mkdir(`${root}tmp/m03`, { recursive: true }); await writeFile(`${root}tmp/m03/auditor-unavailable.json`, JSON.stringify(report, null, 2));
  log({ stage: 'summary', ...report }); process.exit(3);
}
const destination = new KoiosDestination();
const identity = await destination.identity();
assert.ok(identity.network === 'preprod' && identity.magic === '1', 'Cardano destination is not Preprod');
const [tip, history] = [await destination.tip(), await destination.anchorHistory(manifest.anchoringAddress)];
const index = indexAnchors(history);
const results = [], outcomes = [], chains = [];
for (const t of collected.tenders) {
  const final = t.final;
  const reference = evaluateReference(final.slots.filter(s => s.index < final.nextIndex).map(s => ({ supplier: s.supplier, index: BigInt(s.index), amount: s.amount, revealed: s.revealed })));
  const agrees = reference.present === final.winnerPresent && (!reference.present || (reference.supplier === final.winner && reference.index === BigInt(final.winningIndex) && reference.amount === final.winningAmount));
  outcomes.push({ scenario: t.scenario, evidenceClass: t.evidenceClass, contract: t.contract, phase: final.phase, onChain: final.winnerPresent ? { winner: final.winner, index: String(final.winningIndex), amountCents: String(final.winningAmount) } : 'no winner', referenceAgrees: agrees });
  for (const e of t.events) results.push({ scenario: t.scenario, evidenceClass: t.evidenceClass, ...(await verifyEvent(buildPayload(e), index, destination, tip.height)) });
  // Completeness of the approved chain: one CREATED, one BID per accepted index, one CLOSED, one terminal event.
  const n = name => t.events.filter(e => e.event === name).length, terminal = final.phase === 4 ? 'TENDER_AWARDED' : final.phase === 5 ? 'TENDER_NO_AWARD' : null;
  const bids = t.events.filter(e => e.event === 'BID_COMMITTED').map(e => Number(e.bid.index));
  const problems = eventChainProblems(t.source, t.events, final, { requireTerminal: true });
  chains.push({ scenario: t.scenario, evidenceClass: t.evidenceClass, events: t.events.length, problems, complete: problems.length === 0 && n('TENDER_CREATED') === 1 && n('TENDER_CLOSED') === 1 && terminal !== null && n(terminal) === 1 && n(terminal === 'TENDER_AWARDED' ? 'TENDER_NO_AWARD' : 'TENDER_AWARDED') === 0 && bids.length === final.nextIndex && bids.every((b, k) => b === k) });
}
const expectedKeys = new Set(results.map(r => r.key));
const unexpected = [...index.byKey].filter(([key]) => !expectedKeys.has(key)).map(([key, list]) => ({ key, txs: list.map(a => a.hash) }));
const count = results.reduce((m, r) => ({ ...m, [r.verdict]: (m[r.verdict] ?? 0) + 1 }), {});
const report = {
  observedAt: new Date().toISOString(), scope: 'Read-only cross-chain audit. Cardano anchors evidence digests; Midnight is authoritative; not Midnight proof verification (EX-01); depth is observed, not finality.',
  midnight: { network: 'Midnight Preview', sourceMode: collected.sourceMode, scan: collected.scan, finalizedHeight: collected.node.finalizedHeight, actionsVerified: collected.tenders.reduce((s, t) => s + t.actions.length, 0) },
  cardano: { network: 'preprod', magic: identity.magic, tipHeight: tip.height, anchoringAddress: manifest.anchoringAddress, requiredDepth: CONFIRMATION_DEPTH, m01FeasibilityAnchors: index.m01, malformedLabel65536: index.malformed, unexpectedAuditAnchors: unexpected },
  outcomes, chains, counts: count, anchorStates: anchorStates(results, index), events: results,
};
await mkdir(`${root}tmp/m03`, { recursive: true });
await writeFile(`${root}tmp/m03/auditor-report.json`, JSON.stringify(report, null, 2));
for (const r of results) log({ scenario: r.scenario, event: r.event, verdict: r.verdict, cardanoTx: r.cardano?.tx, depth: r.cardano?.depth, detail: r.detail });
const states = anchorStates(results, index);
const summary = { stage: 'summary', sourceMode: collected.sourceMode, events: results.length, counts: count, anchorStates: Object.fromEntries(Object.entries(states).map(([k, v]) => [k, v.length])), outcomesAgree: outcomes.every(o => o.referenceAgrees), chainsComplete: chains.every(c => c.complete), unexpectedAuditAnchors: unexpected.length, malformed: index.malformed.length };
log(summary);
if (count.VERIFIED !== results.length || !summary.outcomesAgree || !summary.chainsComplete || unexpected.length || index.malformed.length) process.exitCode = 1;
