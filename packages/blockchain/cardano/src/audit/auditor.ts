// Read-only auditor classification. A VERIFIED anchor shows that the independently rebuilt
// public evidence digest was published on Cardano Preprod with the observed depth. It does not
// prove Midnight proof validity (EX-01) and does not make Cardano authoritative.
import { compareMetadata, parseMetadata } from './metadata.js';
import { CONFIRMATION_DEPTH, ProviderUnavailable, type Destination } from './coordinator.js';
import type { BuiltPayload } from './schema.js';

export type Verdict = 'VERIFIED' | 'PENDING_ANCHOR' | 'MISMATCH' | 'UNAVAILABLE' | 'DUPLICATE';
export interface EventVerdict {
  verdict: Verdict; event: string; contract: string; midnightTx: string; key: string; expectedDigest: string;
  cardano?: { tx: string; blockHeight: number; blockHash: string; depth: number; fee: string; submitted: true; included: boolean; confirmedAtDepth: boolean };
  detail: string;
}
export interface AnchorIndex { byKey: Map<string, { hash: string; metadata: unknown }[]>; m01: string[]; malformed: string[] }

export function indexAnchors(history: { hash: string; metadata: unknown }[]): AnchorIndex {
  const byKey = new Map<string, { hash: string; metadata: unknown }[]>(), m01: string[] = [], malformed: string[] = [];
  for (const a of history) {
    try {
      const p = parseMetadata(a.metadata);
      if (p.kind === 'm01-feasibility') { m01.push(a.hash); continue; }
      byKey.set(p.key, [...(byKey.get(p.key) ?? []), a]);
    } catch { malformed.push(a.hash); }
  }
  return { byKey, m01, malformed };
}

export async function verifyEvent(built: BuiltPayload, index: AnchorIndex, destination: Destination, tipHeight: number, depth = CONFIRMATION_DEPTH): Promise<EventVerdict> {
  const base = { event: built.event, contract: built.contract, midnightTx: built.tx, key: built.key, expectedDigest: built.digest };
  const candidates = index.byKey.get(built.key) ?? [];
  if (candidates.length === 0) return { ...base, verdict: 'PENDING_ANCHOR', detail: 'no Cardano anchor found for this event' };
  if (candidates.length > 1) return { ...base, verdict: 'DUPLICATE', detail: `multiple anchors: ${candidates.map(c => c.hash).join(',')}` };
  const anchor = candidates[0]!;
  const comparison = compareMetadata(anchor.metadata, built);
  if (!comparison.match) return { ...base, verdict: 'MISMATCH', detail: `metadata differs: ${comparison.differences.join(',')}` };
  try {
    const tx = await destination.transaction(anchor.hash);
    if (!tx) return { ...base, verdict: 'PENDING_ANCHOR', detail: `anchor ${anchor.hash} listed but not included` };
    const onChain = compareMetadata(tx.metadata, built);
    if (!onChain.match) return { ...base, verdict: 'MISMATCH', detail: `included metadata differs: ${onChain.differences.join(',')}` };
    const canonical = await destination.blockHashAt(tx.blockHeight);
    if (canonical !== tx.blockHash) return { ...base, verdict: 'PENDING_ANCHOR', detail: 'inclusion block is not canonical (possible rollback)' };
    const observed = tipHeight - tx.blockHeight;
    const cardano = { tx: tx.hash, blockHeight: tx.blockHeight, blockHash: tx.blockHash, depth: observed, fee: tx.fee, submitted: true as const, included: true, confirmedAtDepth: observed >= depth };
    if (observed < depth) return { ...base, cardano, verdict: 'PENDING_ANCHOR', detail: `included; observed depth ${observed} < ${depth}` };
    return { ...base, cardano, verdict: 'VERIFIED', detail: `digest and metadata match; observed depth ${observed} >= ${depth} (not absolute finality)` };
  } catch (error) {
    if (error instanceof ProviderUnavailable) return { ...base, verdict: 'UNAVAILABLE', detail: error.message };
    throw error;
  }
}

/**
 * Anchor state per expected event (M06-C2), derived from verdicts and the anchor index without changing
 * the verdict vocabulary: `missing` (no anchor with the event key at the anchoring address), `pending`
 * (an anchor exists but is not yet included, canonical or deep enough), `invalid` (MISMATCH), `conflicting`
 * (DUPLICATE: more than one anchor for one key), `unavailable` (provider failure) and `verified`.
 * The M01 feasibility anchor is never an audit anchor and never appears here.
 */
export interface AnchorStates { verified: string[]; missing: string[]; pending: string[]; invalid: string[]; conflicting: string[]; unavailable: string[] }
export function anchorStates(verdicts: { key: string; verdict: Verdict }[], index: AnchorIndex): AnchorStates {
  const s: AnchorStates = { verified: [], missing: [], pending: [], invalid: [], conflicting: [], unavailable: [] };
  for (const v of verdicts) {
    if (v.verdict === 'VERIFIED') s.verified.push(v.key);
    else if (v.verdict === 'PENDING_ANCHOR') (index.byKey.get(v.key)?.length ? s.pending : s.missing).push(v.key);
    else if (v.verdict === 'MISMATCH') s.invalid.push(v.key);
    else if (v.verdict === 'DUPLICATE') s.conflicting.push(v.key);
    else s.unavailable.push(v.key);
  }
  return s;
}
