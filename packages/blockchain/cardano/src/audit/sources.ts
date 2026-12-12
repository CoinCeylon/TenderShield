// Audit source configuration (M06-C1). One validated list of Midnight procurement contracts that the
// existing M03 anchoring pipeline and the M04 verification/snapshot tooling operate on:
//   - recorded sources: packages/blockchain/cardano/evidence/m02-preview-sources.json (the four M02
//     tenders of 2026-12-07; the file is never rewritten), class RECORDED_DEMONSTRATION;
//   - approved live sources: packages/blockchain/cardano/evidence/m06-live-sources.json (synthetic
//     tenders run live through the browser and Lace in M06), class LIVE.
// A source entry is configuration, not evidence: it only says which contract to collect. Validity always
// comes from the verified collection (raw transactions, finalized canonical blocks, state binding,
// transitions, locked verifier keys) and the binding checks below; a label proves nothing.
import { EVENTS, NETWORK, SOURCE_OPERATION, buildPayload, type AuditEvent, type SourceEvidence } from './schema.js';

export const RECORDED_SOURCES_SCHEMA = 'TenderShield.m02-sources.v1';
export const LIVE_SOURCES_SCHEMA = 'TenderShield.live-sources.v1';
export type EvidenceClass = 'RECORDED_DEMONSTRATION' | 'LIVE';
export interface LiveProvenance { kind: 'm06-browser-lace'; milestone: string; synthetic: true; acceptedAt: string; claims: string }
export interface AuditSource {
  scenario: string; contract: string; deployTx: string; evidenceClass: EvidenceClass;
  /** Tender identity pinned by configuration (live sources); checked against the collected state. */
  tender: string | null; label: string | null; provenance: LiveProvenance | null;
}
export interface ExcludedSource { contract: string; deployTx: string; reason: string }
export interface AuditSources { network: typeof NETWORK; anchoringAddress: string; sources: AuditSource[]; excluded: ExcludedSource[] }
export class SourceConfigError extends Error {}

const HEX64 = /^[0-9a-f]{64}$/;
const SCENARIO = /^[a-z][a-z0-9-]{0,31}$/;
const ANCHORING_ADDRESS = /^addr_test1[0-9a-z]{50,120}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const fail = (message: string): never => { throw new SourceConfigError(message); };
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
function exact(v: unknown, keys: string[], field: string): Record<string, unknown> {
  if (!isObject(v)) fail(`${field} must be an object`);
  const o = v as Record<string, unknown>, extra = Object.keys(o).filter(k => !keys.includes(k)), missing = keys.filter(k => !(k in o));
  if (extra.length || missing.length) fail(`${field} has unexpected or missing fields (${[...extra.map(k => `+${k}`), ...missing.map(k => `-${k}`)].join(', ')})`);
  return o;
}
const hex64 = (v: unknown, field: string): string => (typeof v === 'string' && HEX64.test(v) ? v : fail(`${field} must be 64 lowercase hexadecimal characters`));
const text = (v: unknown, field: string, max: number): string =>
  (typeof v === 'string' && v.trim().length > 0 && v.length <= max && ![...v].some(ch => ch.charCodeAt(0) < 0x20) ? v : fail(`${field} must be 1–${max} printable characters`));

/**
 * Validates and merges the recorded manifest and the (optional) live-source configuration.
 * Rejects malformed entries, wrong networks, a different anchoring address, unknown fields, duplicate or
 * conflicting contracts / deployments / scenarios, and any entry on the explicit exclusion list.
 */
export function validateAuditSources(recorded: unknown, live?: unknown): AuditSources {
  const r = exact(recorded, ['schema', 'network', 'note', 'anchoringAddress', 'tenders'], 'recorded sources');
  if (r.schema !== RECORDED_SOURCES_SCHEMA) fail('recorded sources schema is not TenderShield.m02-sources.v1');
  if (r.network !== NETWORK) fail(`recorded sources network must be ${NETWORK}`);
  const anchoringAddress = typeof r.anchoringAddress === 'string' && ANCHORING_ADDRESS.test(r.anchoringAddress) ? r.anchoringAddress : fail('recorded anchoring address is not a Cardano test-network address');
  if (!Array.isArray(r.tenders) || r.tenders.length === 0) fail('recorded sources must list tenders');
  const sources: AuditSource[] = (r.tenders as unknown[]).map((t, i) => {
    const o = exact(t, ['scenario', 'contract', 'deployTx'], `recorded tender ${i}`);
    return { scenario: typeof o.scenario === 'string' && SCENARIO.test(o.scenario) ? o.scenario : fail(`recorded tender ${i} scenario is invalid`), contract: hex64(o.contract, `recorded tender ${i} contract`), deployTx: hex64(o.deployTx, `recorded tender ${i} deployTx`), evidenceClass: 'RECORDED_DEMONSTRATION', tender: null, label: null, provenance: null };
  });
  const excluded: ExcludedSource[] = [];
  if (live !== undefined) {
    const l = exact(live, ['schema', 'network', 'note', 'anchoringAddress', 'tenders', 'excluded'], 'live sources');
    if (l.schema !== LIVE_SOURCES_SCHEMA) fail('live sources schema is not TenderShield.live-sources.v1');
    if (l.network !== NETWORK) fail(`live sources network must be ${NETWORK}`);
    if (l.anchoringAddress !== anchoringAddress) fail('live sources anchoring address conflicts with the recorded anchoring address');
    if (!Array.isArray(l.excluded) || !Array.isArray(l.tenders)) fail('live sources tenders and excluded must be arrays');
    for (const [i, e] of (l.excluded as unknown[]).entries()) {
      const o = exact(e, ['contract', 'deployTx', 'reason'], `excluded entry ${i}`);
      excluded.push({ contract: hex64(o.contract, `excluded entry ${i} contract`), deployTx: hex64(o.deployTx, `excluded entry ${i} deployTx`), reason: text(o.reason, `excluded entry ${i} reason`, 300) });
    }
    for (const [i, t] of (l.tenders as unknown[]).entries()) {
      const o = exact(t, ['scenario', 'contract', 'deployTx', 'tender', 'evidenceClass', 'label', 'provenance'], `live tender ${i}`);
      if (o.evidenceClass !== 'LIVE') fail(`live tender ${i} evidenceClass must be LIVE`);
      const p = exact(o.provenance, ['kind', 'milestone', 'synthetic', 'acceptedAt', 'claims'], `live tender ${i} provenance`);
      if (p.kind !== 'm06-browser-lace') fail(`live tender ${i} provenance kind must be m06-browser-lace`);
      if (p.synthetic !== true) fail(`live tender ${i} must be marked synthetic`);
      if (typeof p.acceptedAt !== 'string' || !DATE.test(p.acceptedAt)) fail(`live tender ${i} acceptedAt must be YYYY-MM-DD`);
      const claims = text(p.claims, `live tender ${i} claims`, 200);
      if (claims.startsWith('/') || claims.includes('..') || !claims.endsWith('.json')) fail(`live tender ${i} claims must be a repository-relative JSON path`);
      sources.push({
        scenario: typeof o.scenario === 'string' && SCENARIO.test(o.scenario) ? o.scenario : fail(`live tender ${i} scenario is invalid`),
        contract: hex64(o.contract, `live tender ${i} contract`), deployTx: hex64(o.deployTx, `live tender ${i} deployTx`), tender: hex64(o.tender, `live tender ${i} tender`),
        evidenceClass: 'LIVE', label: text(o.label, `live tender ${i} label`, 120),
        provenance: { kind: 'm06-browser-lace', milestone: text(p.milestone, `live tender ${i} milestone`, 40), synthetic: true, acceptedAt: p.acceptedAt as string, claims },
      });
    }
  }
  const seen = new Map<string, string>();
  for (const s of sources) {
    for (const [k, v] of [['contract', s.contract], ['deployment', s.deployTx], ['scenario', s.scenario]] as const) {
      const id = `${k}:${v}`;
      if (seen.has(id)) fail(`duplicate or conflicting ${k} ${v.slice(0, 16)} (${seen.get(id)} and ${s.scenario})`);
      seen.set(id, s.scenario);
    }
    if (s.contract === s.deployTx) fail(`${s.scenario}: contract and deployment hashes must differ`);
    const x = excluded.find(e => e.contract === s.contract || e.deployTx === s.deployTx);
    if (x) fail(`${s.scenario}: contract ${s.contract.slice(0, 16)} is excluded (${x.reason})`);
  }
  return { network: NETWORK, anchoringAddress, sources, excluded };
}

/** Deterministic mapping from a verified Midnight action sequence to the audit events it must produce. */
export function expectedEvents(operations: string[], phase: number): AuditEvent[] {
  const out: AuditEvent[] = [];
  for (const op of operations) {
    const event = (Object.entries(SOURCE_OPERATION) as [AuditEvent, string][]).find(([, o]) => o === op)?.[0];
    if (event) out.push(event);
  }
  if (phase === 4 || phase === 5) return out;
  return out.filter(e => e === 'TENDER_CREATED' || e === 'BID_COMMITTED' || e === 'TENDER_CLOSED');
}

export interface ChainOptions {
  /** Require a terminal chain (CREATED, one BID per accepted index, CLOSED, AWARDED|NO_AWARD). */
  requireTerminal: boolean;
}
/**
 * Event-chain checks for one source: contract and network binding, tender identity, canonical ordering
 * (block order, then CREATED, BID 0..n-1, CLOSED, terminal), source operation per event, unique source
 * transactions and keys, and deterministic digests (each payload rebuilt twice must be identical).
 */
export function eventChainProblems(source: Pick<AuditSource, 'contract' | 'tender'>, events: SourceEvidence[], final: { phase: number; nextIndex: number }, options: ChainOptions): string[] {
  const p: string[] = [];
  const tenders = new Set(events.map(e => e.tender));
  for (const e of events) {
    if (e.network !== NETWORK) p.push(`${e.event}: network ${e.network} is not ${NETWORK}`);
    if (e.contract !== source.contract) p.push(`${e.event}: bound to contract ${String(e.contract).slice(0, 16)}, not the source contract`);
    if (!(EVENTS as readonly string[]).includes(e.event)) p.push(`unknown event ${String(e.event)}`);
    else if (e.source?.operation !== SOURCE_OPERATION[e.event]) p.push(`${e.event}: source operation ${e.source?.operation} is not ${SOURCE_OPERATION[e.event]}`);
  }
  if (tenders.size > 1) p.push('events disagree on the tender identity');
  if (source.tender !== null && events.some(e => e.tender !== source.tender)) p.push('event tender identity differs from the configured tender');
  const heights = events.map(e => Number(e.source?.blockHeight));
  if (heights.some((h, i) => !Number.isSafeInteger(h) || (i > 0 && h < heights[i - 1]!))) p.push('events are not in canonical block order');
  const txs = events.map(e => e.source?.tx);
  if (new Set(txs).size !== txs.length) p.push('two events share a Midnight source transaction');
  const bids = events.filter(e => e.event === 'BID_COMMITTED');
  const order: string[] = events.map(e => e.event);
  const terminal: AuditEvent | null = final.phase === 4 ? 'TENDER_AWARDED' : final.phase === 5 ? 'TENDER_NO_AWARD' : null;
  const expected: AuditEvent[] = order.length === 0 ? [] : ['TENDER_CREATED', ...bids.map(() => 'BID_COMMITTED' as const), ...(order.includes('TENDER_CLOSED') ? ['TENDER_CLOSED' as const] : []), ...(terminal && order.includes(terminal) ? [terminal] : [])];
  if (order.join() !== expected.join()) p.push(`event order ${order.join('>') || '(none)'} is not CREATED > BID* > CLOSED > terminal`);
  if (bids.some((b, i) => b.bid?.index !== String(i) || b.bid?.nextIndex !== String(i + 1))) p.push('bid commitments are not at consecutive accepted indices from 0');
  if (bids.length > final.nextIndex) p.push(`more bid events (${bids.length}) than accepted bids (${final.nextIndex})`);
  if (options.requireTerminal) {
    if (terminal === null) p.push(`tender is not terminal (phase ${final.phase})`);
    else if (!(order.length === bids.length + 3 && bids.length === final.nextIndex && order.at(-1) === terminal)) p.push('event chain is incomplete for a terminal tender');
  }
  const keys = new Set<string>();
  for (const e of events) {
    try {
      const a = buildPayload(e), b = buildPayload(structuredClone(e));
      if (a.key !== b.key || a.digest !== b.digest) p.push(`${e.event}: digest is not deterministic`);
      if (keys.has(a.key)) p.push(`${e.event}: duplicate idempotency key`);
      keys.add(a.key);
    } catch (error) { p.push(`${e.event}: evidence is invalid (${String((error as Error).message).slice(0, 120)})`); }
  }
  return p;
}

/** A collected tender bound to its configured source (contract, deployment, tender identity, events). */
export interface CollectedTender { contract: string; deployTx: string; actions: { tx: string }[]; final: { tender: string; phase: number; nextIndex: number }; events: SourceEvidence[] }
export function sourceBindingProblems(source: AuditSource, collected: CollectedTender, options: ChainOptions): string[] {
  const p: string[] = [];
  if (collected.contract !== source.contract) p.push('collected contract differs from the configured source');
  if (collected.deployTx !== source.deployTx || collected.actions[0]?.tx !== source.deployTx) p.push('first verified action is not the configured deployment');
  if (source.tender !== null && collected.final.tender !== source.tender) p.push('on-chain tender identity differs from the configured tender');
  return [...p, ...eventChainProblems(source, collected.events, collected.final, options)];
}
