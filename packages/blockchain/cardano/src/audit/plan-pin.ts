// M06-C Step 5A: pins a LIVE anchoring run to the reviewed anchor plan.
// The pin is an extra authorization constraint, never a substitute for verification: the run still collects
// and validates fresh Midnight evidence, and that fresh plan must equal the reviewed plan before any
// transaction is built, signed, journalled or submitted. Pure functions; no I/O, no network.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { canonical, type Json } from '../anchor.js';
import { EVENTS, NETWORK, SCHEMA, digestOf, idempotencyKey, type AuditEvent, type AuditPayload, type BuiltPayload } from './schema.js';
import type { AuditSource, EvidenceClass, ExcludedSource } from './sources.js';

export const ANCHOR_MODES = ['plan', 'preflight', 'run', 'track'] as const;
export type AnchorMode = typeof ANCHOR_MODES[number];
export const PLAN_FIELDS = ['midnightFinalizedHeight', 'events'] as const;
export const PLAN_EVENT_FIELDS = ['scenario', 'evidenceClass', 'event', 'contract', 'midnightTx', 'key', 'digest', 'payload'] as const;
/** The only plan field that may legitimately differ between the reviewed plan and a fresh collection. */
export const PLAN_VOLATILE_FIELDS = ['midnightFinalizedHeight'] as const;
const HEX64 = /^[0-9a-f]{64}$/;
const SCENARIO = /^[a-z0-9][a-z0-9-]{0,31}$/;
const MAX_DIFFERENCES = 40;

export interface PlanEvent { scenario: string; evidenceClass: EvidenceClass; event: AuditEvent; contract: string; midnightTx: string; key: string; digest: string; payload: AuditPayload }
export interface AnchorPlan { midnightFinalizedHeight: number; events: PlanEvent[] }
export class PlanPinError extends Error {}

/** The plan document exactly as `audit-anchor.mjs plan` has always written it (field order included). */
export function planDocument(midnightFinalizedHeight: number, entries: { scenario: string; evidenceClass: EvidenceClass; built: BuiltPayload }[]): AnchorPlan {
  return {
    midnightFinalizedHeight,
    events: entries.map(p => ({ scenario: p.scenario, evidenceClass: p.evidenceClass, event: p.built.event, contract: p.built.contract, midnightTx: p.built.tx, key: p.built.key, digest: p.built.digest, payload: p.built.payload })),
  };
}
export const serializePlan = (plan: AnchorPlan): string => JSON.stringify(plan, null, 2);

// ---------- command-line arguments ----------
const VALUE_OPTIONS = ['scenario', 'events', 'limit', 'expect-plan', 'expect-sha256'] as const;
const FLAG_OPTIONS = ['rebroadcast'] as const;
export interface AnchorArguments {
  mode: AnchorMode; scenarios?: string[]; events?: string[]; limit: number; rebroadcast: boolean;
  expectPlan?: string; expectSha256?: string;
}
/** Strict parsing: unknown, duplicated or valueless options are problems, never ignored. */
export function parseAnchorArguments(argv: readonly string[]): { args: AnchorArguments; problems: string[] } {
  const problems: string[] = [];
  const [first = 'plan', ...rest] = argv;
  const mode = (ANCHOR_MODES as readonly string[]).includes(first) ? first as AnchorMode : (problems.push(`mode must be ${ANCHOR_MODES.join('|')}`), 'plan');
  const values = new Map<string, string>(); const flags = new Set<string>(); const seen = new Set<string>();
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i]!;
    if (!token.startsWith('--')) { problems.push(`unexpected argument ${JSON.stringify(token.slice(0, 40))}`); continue; }
    const name = token.slice(2);
    if (seen.has(name)) problems.push(`--${name} given more than once`);
    seen.add(name);
    if ((FLAG_OPTIONS as readonly string[]).includes(name)) { flags.add(name); continue; }
    if (!(VALUE_OPTIONS as readonly string[]).includes(name)) { problems.push(`unknown option --${name.slice(0, 40)}`); continue; }
    const value = rest[i + 1];
    if (value === undefined || value.startsWith('--') || value === '') { problems.push(`--${name} needs a value`); continue; }
    values.set(name, value); i++;
  }
  const list = (name: string) => {
    const v = values.get(name); if (v === undefined) return undefined;
    const items = v.split(',');
    if (items.some(x => x === '')) problems.push(`--${name} has an empty item`);
    if (new Set(items).size !== items.length) problems.push(`--${name} repeats an item`);
    return items;
  };
  const scenarios = list('scenario'), events = list('events');
  if (scenarios?.some(s => !SCENARIO.test(s))) problems.push('--scenario has an invalid name');
  if (events?.some(e => !(EVENTS as readonly string[]).includes(e))) problems.push('--events names an unknown event');
  const limitText = values.get('limit');
  if (limitText !== undefined && !/^\d{1,4}$/.test(limitText)) problems.push('--limit must be a non-negative integer');
  const args: AnchorArguments = { mode, limit: limitText !== undefined && /^\d{1,4}$/.test(limitText) ? Number(limitText) : 33, rebroadcast: flags.has('rebroadcast') };
  if (scenarios) args.scenarios = scenarios;
  if (events) args.events = events;
  const expectPlan = values.get('expect-plan'), expectSha256 = values.get('expect-sha256');
  if (expectPlan !== undefined) args.expectPlan = expectPlan;
  if (expectSha256 !== undefined) args.expectSha256 = expectSha256;
  return { args, problems };
}

/** Pin rules, decided from the arguments and the selected sources before any network request. */
export function pinArgumentProblems(args: AnchorArguments, selection: { live: boolean; recorded: boolean }): string[] {
  const problems: string[] = [];
  const pinned = args.expectPlan !== undefined || args.expectSha256 !== undefined;
  if ((args.expectPlan === undefined) !== (args.expectSha256 === undefined)) problems.push('--expect-plan and --expect-sha256 must be given together');
  if (args.expectSha256 !== undefined && !HEX64.test(args.expectSha256)) problems.push('--expect-sha256 must be 64 lowercase hexadecimal characters');
  if (pinned && (args.mode === 'plan' || args.mode === 'track')) problems.push(`a plan pin is not accepted in ${args.mode} mode`);
  if (pinned && !selection.live) problems.push('a plan pin applies only to approved LIVE sources');
  if (pinned && selection.recorded) problems.push('a pinned selection must not mix recorded and LIVE sources');
  if (selection.live && args.events) problems.push('--events cannot be used with a LIVE source (the approved scope is the whole reviewed plan)');
  if (selection.live && (args.mode === 'run' || args.mode === 'preflight') && !pinned) problems.push(`a LIVE ${args.mode} requires --expect-plan <reviewed plan> --expect-sha256 <sha256>`);
  if (selection.live && args.mode === 'track' && args.rebroadcast) problems.push('--rebroadcast is not accepted for LIVE track (observation and reconciliation only)');
  return problems;
}

// ---------- pinned plan ----------
const fail = (message: string): never => { throw new PlanPinError(message); };
const brief = (error: unknown) => String((error as Error)?.message ?? error).split('\n')[0]!.slice(0, 160);
function exactKeys(value: unknown, keys: readonly string[], label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) fail(`${label} must be an object`);
  const o = value as Record<string, unknown>;
  const actual = Object.keys(o).sort(), expected = [...keys].sort();
  if (!isDeepStrictEqual(actual, expected)) fail(`${label} fields must be exactly ${keys.join(', ')}`);
  return o;
}

/**
 * Hashes the exact bytes BEFORE decoding them, then decodes and validates those same bytes:
 * strict schema, and every key and digest recomputed with the canonical functions (stored values are not trusted).
 */
export function readPinnedPlan(bytes: Uint8Array, expectedSha256: string): AnchorPlan {
  if (!HEX64.test(expectedSha256)) fail('expected SHA-256 must be 64 lowercase hexadecimal characters');
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== expectedSha256) fail(`plan SHA-256 ${actual} differs from the expected ${expectedSha256}`);
  let text: string, value: unknown;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return fail('plan is not valid UTF-8'); }
  try { value = JSON.parse(text); } catch { return fail('plan is not valid JSON'); }
  const top = exactKeys(value, PLAN_FIELDS, 'plan');
  const height = top.midnightFinalizedHeight;
  if (typeof height !== 'number' || !Number.isSafeInteger(height) || height <= 0) fail('plan midnightFinalizedHeight must be a positive integer');
  if (!Array.isArray(top.events) || top.events.length === 0 || top.events.length > 64) fail('plan events must be a non-empty array');
  const events = (top.events as unknown[]).map((raw, i) => {
    const label = `plan event ${i}`;
    const e = exactKeys(raw, PLAN_EVENT_FIELDS, label);
    if (typeof e.scenario !== 'string' || !SCENARIO.test(e.scenario)) fail(`${label} scenario is invalid`);
    if (e.evidenceClass !== 'LIVE' && e.evidenceClass !== 'RECORDED_DEMONSTRATION') fail(`${label} evidenceClass is invalid`);
    if (!(EVENTS as readonly unknown[]).includes(e.event)) fail(`${label} event is unknown`);
    for (const f of ['contract', 'midnightTx', 'key', 'digest'] as const) if (typeof e[f] !== 'string' || !HEX64.test(e[f] as string)) fail(`${label} ${f} must be lowercase 64-hex`);
    const payload = exactKeys(e.payload, Object.keys(e.payload as object), `${label} payload`) as AuditPayload;
    let digest: string, key: string;
    try { canonical(payload as Json); digest = digestOf(payload as Json); } catch (error) { return fail(`${label} payload is not canonical JSON (${brief(error)})`); }
    if (payload.schema !== SCHEMA) fail(`${label} payload schema is not ${SCHEMA}`);
    if (payload.network !== NETWORK) fail(`${label} payload network is not ${NETWORK}`);
    if (payload.event !== e.event) fail(`${label} payload event differs from the event`);
    if (payload.contract !== e.contract) fail(`${label} payload contract differs from the contract`);
    const source = payload.source as Record<string, unknown> | undefined;
    if (!source || typeof source !== 'object' || source.tx !== e.midnightTx) fail(`${label} payload source transaction differs from midnightTx`);
    try { key = idempotencyKey(e.event as AuditEvent, payload.network as string, e.contract as string, e.midnightTx as string); } catch (error) { return fail(`${label} key cannot be derived (${brief(error)})`); }
    if (digest !== e.digest) fail(`${label} digest does not match the recomputed payload digest`);
    if (key !== e.key) fail(`${label} key does not match the recomputed idempotency key`);
    return e as unknown as PlanEvent;
  });
  if (new Set(events.map(e => e.key)).size !== events.length) fail('plan repeats an event key');
  return { midnightFinalizedHeight: height as number, events };
}

const TERMINAL: readonly AuditEvent[] = ['TENDER_AWARDED', 'TENDER_NO_AWARD'];
/** Binds a (pinned or fresh) plan to the selected approved LIVE sources: scope, identity and terminal lifecycle. */
export function planBindingProblems(plan: AnchorPlan, selected: readonly AuditSource[], excluded: readonly ExcludedSource[]): string[] {
  const problems: string[] = [];
  if (!selected.length || selected.some(s => s.evidenceClass !== 'LIVE')) problems.push('a pinned plan must select approved LIVE sources only');
  const scenarios = [...new Set(plan.events.map(e => e.scenario))];
  if (!isDeepStrictEqual(scenarios, selected.map(s => s.scenario))) problems.push(`plan scenarios ${scenarios.join(',')} differ from the selection ${selected.map(s => s.scenario).join(',')}`);
  for (const s of selected) {
    const events = plan.events.filter(e => e.scenario === s.scenario);
    const order = events.map(e => e.event);
    const lifecycle = order[0] === 'TENDER_CREATED' && order.length >= 3 && order.at(-2) === 'TENDER_CLOSED' && TERMINAL.includes(order.at(-1)!)
      && order.slice(1, -2).every(e => e === 'BID_COMMITTED');
    if (!lifecycle) problems.push(`${s.scenario}: events ${order.join(',')} are not one terminal lifecycle (CREATED, BID_COMMITTED*, CLOSED, AWARDED|NO_AWARD)`);
    if (excluded.some(x => x.contract === s.contract || x.deployTx === s.deployTx)) problems.push(`${s.scenario}: contract is excluded`);
    let height = -1n;
    for (const e of events) {
      if (e.evidenceClass !== 'LIVE') problems.push(`${s.scenario} ${e.event}: evidence class is not LIVE`);
      if (e.contract !== s.contract || e.payload.contract !== s.contract) problems.push(`${s.scenario} ${e.event}: contract differs from the approved source`);
      if (excluded.some(x => x.contract === e.contract)) problems.push(`${s.scenario} ${e.event}: contract is excluded`);
      if (s.tender === null || e.payload.tender !== s.tender) problems.push(`${s.scenario} ${e.event}: tender identity differs from the approved source`);
      const blockHeight = (e.payload.source as Record<string, unknown> | undefined)?.blockHeight;
      if (typeof blockHeight !== 'string' || !/^\d+$/.test(blockHeight) || BigInt(blockHeight) < height) problems.push(`${s.scenario} ${e.event}: source block order is invalid`);
      else height = BigInt(blockHeight);
    }
    const deployment = events[0]?.payload.deployment as Record<string, unknown> | undefined;
    if (events[0]?.event === 'TENDER_CREATED' && deployment?.tx !== s.deployTx) problems.push(`${s.scenario}: deployment transaction differs from the approved source`);
  }
  for (const e of plan.events) if (!selected.some(s => s.scenario === e.scenario)) problems.push(`${e.scenario} ${e.event}: not in the selection`);
  return problems;
}

function differences(a: unknown, b: unknown, path: string, out: string[]) {
  if (out.length >= MAX_DIFFERENCES) return;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) { out.push(path); return; }
    if (a.length !== b.length) out.push(`${path}.length`);
    for (let i = 0; i < Math.min(a.length, b.length); i++) differences(a[i], b[i], `${path}[${i}]`, out);
    return;
  }
  if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a as object), kb = Object.keys(b as object);
    for (const k of [...new Set([...ka, ...kb])].sort()) {
      if (!(k in (a as object)) || !(k in (b as object))) { out.push(`${path}.${k}`); continue; }
      differences((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`, out);
    }
    return;
  }
  if (!Object.is(a, b)) out.push(path);
}
/**
 * Compares the fresh plan with the pinned plan. Every deterministic field must be equal (paths only, no values);
 * only midnightFinalizedHeight may differ, and only when the fresh height is equal or newer.
 */
export function planDifferences(pinned: AnchorPlan, fresh: AnchorPlan): string[] {
  const out: string[] = [];
  const topA = Object.keys(pinned).sort(), topB = Object.keys(fresh).sort();
  if (!isDeepStrictEqual(topA, topB)) out.push('plan fields');
  if (!Number.isSafeInteger(fresh.midnightFinalizedHeight) || fresh.midnightFinalizedHeight < pinned.midnightFinalizedHeight) out.push('midnightFinalizedHeight (older than the pinned plan)');
  differences(pinned.events, fresh.events, 'events', out);
  return out.slice(0, MAX_DIFFERENCES);
}
