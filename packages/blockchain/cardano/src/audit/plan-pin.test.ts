/* eslint-disable @typescript-eslint/no-explicit-any -- plan JSON is deliberately mutated to prove rejection */
// M06-C Step 5A: reviewed anchor-plan pin (local fixtures; no network, no wallet, no journal).
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { digestOf, idempotencyKey } from './schema.js';
import { validateAuditSources } from './sources.js';
import {
  parseAnchorArguments, pinArgumentProblems, planBindingProblems, planDifferences, planDocument, readPinnedPlan, serializePlan, PlanPinError,
  type AnchorPlan, type PlanEvent,
} from './plan-pin.js';

const FIXTURE = 'packages/blockchain/cardano/test-fixtures/m06b3-anchor-plan-reviewed.json';
const REVIEWED_SHA256 = '968a482fcb48871bcc7f21a66a81f998a99b7c40c12361aad54feed4de0cbeef';
const root = fileURLToPath(new URL('../../../../../', import.meta.url));
const bytes = readFileSync(`${root}${FIXTURE}`);
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const sources = validateAuditSources(
  JSON.parse(readFileSync(`${root}packages/blockchain/cardano/evidence/m02-preview-sources.json`, 'utf8')),
  JSON.parse(readFileSync(`${root}packages/blockchain/cardano/evidence/m06-live-sources.json`, 'utf8')));
const M06B3 = sources.sources.filter(s => s.scenario === 'm06b3');
const pinned = () => readPinnedPlan(bytes, REVIEWED_SHA256);
const reseal = (e: PlanEvent) => { e.digest = digestOf(e.payload); e.key = idempotencyKey(e.event, 'midnight-preview', e.contract, e.midnightTx); return e; };
/** Re-hash a mutated plan so a refusal comes from validation, not from the SHA-256 pin. */
const rehashed = (plan: unknown) => { const b = Buffer.from(typeof plan === 'string' ? plan : JSON.stringify(plan, null, 2)); return () => readPinnedPlan(b, sha(b)); };
const mutated = (f: (p: any) => void) => { const p = JSON.parse(bytes.toString()); f(p); return p; };
const fresh = () => structuredClone(pinned());

describe('reviewed plan: hash before parse, strict schema, recomputed keys and digests', () => {
  it('accepts the exact reviewed plan and reproduces its bytes with the plan writer', () => {
    expect(sha(bytes)).toBe(REVIEWED_SHA256);
    const p = pinned();
    expect(p.events.map(e => e.event)).toEqual(['TENDER_CREATED', 'BID_COMMITTED', 'TENDER_CLOSED', 'TENDER_AWARDED']);
    expect(p.midnightFinalizedHeight).toBe(484125);
    expect(planBindingProblems(p, M06B3, sources.excluded)).toEqual([]);
    expect(planDifferences(p, fresh())).toEqual([]);
    const rewritten = serializePlan(planDocument(p.midnightFinalizedHeight, p.events.map(e => ({ scenario: e.scenario, evidenceClass: e.evidenceClass, built: { event: e.event, contract: e.contract, tx: e.midnightTx, key: e.key, digest: e.digest, payload: e.payload } }))));
    expect(sha(Buffer.from(rewritten))).toBe(REVIEWED_SHA256);
  });
  it('checks the SHA-256 before decoding anything', () => {
    expect(() => readPinnedPlan(Buffer.from('{not json'), REVIEWED_SHA256)).toThrow(/SHA-256 .* differs/);
    expect(() => readPinnedPlan(bytes, '0'.repeat(64))).toThrow(/SHA-256 .* differs/);
    expect(() => readPinnedPlan(bytes, REVIEWED_SHA256.toUpperCase())).toThrow(/64 lowercase/);
    expect(() => readPinnedPlan(bytes, REVIEWED_SHA256.slice(1))).toThrow(PlanPinError);
  });
  it('rejects corrupted, malformed and unsupported plans even with a matching hash', () => {
    const invalidUtf8 = Buffer.from([0x7b, 0xff, 0xfe, 0x7d]);
    expect(() => readPinnedPlan(invalidUtf8, sha(invalidUtf8))).toThrow(/UTF-8/);
    const cases: [string, unknown, RegExp][] = [
      ['truncated', bytes.toString().slice(0, -2), /valid JSON/],
      ['array', '[]', /must be an object/],
      ['extra field', mutated(p => { p.cardano = 'preprod'; }), /fields must be exactly/],
      ['missing events', mutated(p => { delete p.events; }), /fields must be exactly/],
      ['empty events', mutated(p => { p.events = []; }), /non-empty/],
      ['height zero', mutated(p => { p.midnightFinalizedHeight = 0; }), /positive integer/],
      ['height text', mutated(p => { p.midnightFinalizedHeight = '484125'; }), /positive integer/],
      ['event extra field', mutated(p => { p.events[0].note = 'x'; }), /fields must be exactly/],
      ['unknown event', mutated(p => { p.events[0].event = 'BID_REVEALED'; }), /event is unknown/],
      ['uppercase hex', mutated(p => { p.events[0].digest = p.events[0].digest.toUpperCase(); }), /lowercase 64-hex/],
      ['non-canonical payload', mutated(p => { p.events[0].payload.registryCount = 1.5; }), /canonical/],
      ['changed payload', mutated(p => { p.events[0].payload.rules.budgetCents = '1'; }), /digest does not match/],
      ['changed digest', mutated(p => { p.events[1].digest = '0'.repeat(64); }), /digest does not match/],
      ['changed key', mutated(p => { p.events[2].key = '0'.repeat(64); }), /key does not match/],
      ['changed source tx only', mutated(p => { p.events[3].midnightTx = '1'.repeat(64); }), /source transaction differs/],
      ['changed network', mutated(p => { p.events[0].payload.network = 'midnight-mainnet'; }), /network is not midnight-preview/],
      ['changed schema', mutated(p => { p.events[0].payload.schema = 'TenderShield.audit.v2'; }), /schema/],
      ['event mismatch', mutated(p => { p.events[1].payload.event = 'TENDER_CLOSED'; }), /payload event differs/],
      ['repeated event', mutated(p => { p.events.push(structuredClone(p.events[1])); }), /repeats an event key/],
    ];
    for (const [name, plan, reason] of cases) expect(rehashed(plan), name).toThrow(reason);
  });
});

describe('binding to the approved LIVE source and fresh comparison', () => {
  const rebound = (f: (p: AnchorPlan) => void) => { const p = fresh(); f(p); p.events.forEach(reseal); return p; };
  it('refuses a plan for another scenario, class, contract, tender or deployment', () => {
    const cases: [string, AnchorPlan, RegExp][] = [
      ['scenario', rebound(p => p.events.forEach(e => { e.scenario = 'm06b9'; })), /differ from the selection/],
      ['recorded class', rebound(p => p.events.forEach(e => { e.evidenceClass = 'RECORDED_DEMONSTRATION'; })), /not LIVE/],
      ['contract', rebound(p => p.events.forEach(e => { e.contract = '1'.repeat(64); e.payload.contract = '1'.repeat(64); })), /contract differs/],
      ['tender', rebound(p => p.events.forEach(e => { e.payload.tender = '2'.repeat(64); })), /tender identity differs/],
      ['deployment', rebound(p => { (p.events[0]!.payload.deployment as any).tx = '3'.repeat(64); }), /deployment transaction differs/],
      ['missing award', rebound(p => { p.events.pop(); }), /not one terminal lifecycle/],
      ['reordered', rebound(p => { [p.events[1], p.events[2]] = [p.events[2]!, p.events[1]!]; }), /not one terminal lifecycle|block order/],
    ];
    for (const [name, plan, reason] of cases) expect(planBindingProblems(plan, M06B3, sources.excluded).join('; '), name).toMatch(reason);
    const b2 = sources.excluded[0]!;
    const excluded = rebound(p => p.events.forEach(e => { e.contract = b2.contract; e.payload.contract = b2.contract; }));
    expect(planBindingProblems(excluded, M06B3, sources.excluded).join('; ')).toMatch(/excluded/);
    const recorded = sources.sources.filter(s => s.evidenceClass === 'RECORDED_DEMONSTRATION').slice(0, 1);
    expect(planBindingProblems(pinned(), recorded, sources.excluded).join('; ')).toMatch(/LIVE sources only/);
  });
  it('reports every deterministic difference against fresh evidence, by path only', () => {
    const cases: [string, (p: AnchorPlan) => void, RegExp][] = [
      ['payload', p => { (p.events[0]!.payload.rules as any).budgetCents = '1'; reseal(p.events[0]!); }, /events\[0\]\.payload\.rules\.budgetCents/],
      ['digest', p => { p.events[1]!.digest = '0'.repeat(64); }, /events\[1\]\.digest/],
      ['key', p => { p.events[2]!.key = '0'.repeat(64); }, /events\[2\]\.key/],
      ['source block hash', p => { (p.events[3]!.payload.source as any).blockHash = '4'.repeat(64); reseal(p.events[3]!); }, /events\[3\]\.payload\.source\.blockHash/],
      ['source block height', p => { (p.events[3]!.payload.source as any).blockHeight = '478319'; reseal(p.events[3]!); }, /blockHeight/],
      ['source transaction', p => { p.events[1]!.midnightTx = '5'.repeat(64); (p.events[1]!.payload.source as any).tx = '5'.repeat(64); reseal(p.events[1]!); }, /events\[1\]\.midnightTx/],
      ['missing event', p => { p.events.splice(1, 1); }, /events\.length/],
      ['additional event', p => { p.events.splice(2, 0, structuredClone(p.events[1]!)); }, /events\.length/],
      ['reordered events', p => { [p.events[1], p.events[2]] = [p.events[2]!, p.events[1]!]; }, /events\[1\]\.event/],
      ['older finalized height', p => { p.midnightFinalizedHeight -= 1; }, /older than the pinned plan/],
    ];
    for (const [name, change, reason] of cases) {
      const collected = fresh(); change(collected);
      const differences = planDifferences(pinned(), collected);
      expect(differences.join('; '), name).toMatch(reason);
      expect(differences.join(';')).not.toMatch(/[0-9a-f]{64}/); // paths, never values
    }
  });
  it('accepts a newer finalized height when every deterministic field is identical', () => {
    const newer = fresh(); newer.midnightFinalizedHeight = 484309;
    expect(planDifferences(pinned(), newer)).toEqual([]);
  });
});

describe('command-line rules for the pin', () => {
  const live = { live: true, recorded: false };
  const run = (...extra: string[]) => parseAnchorArguments(['run', '--scenario', 'm06b3', ...extra]);
  const pin = ['--expect-plan', FIXTURE, '--expect-sha256', REVIEWED_SHA256];
  it('requires both pin arguments for a LIVE run and validates them', () => {
    expect(pinArgumentProblems(run().args, live).join('; ')).toMatch(/requires --expect-plan/);
    expect(pinArgumentProblems(run('--expect-plan', FIXTURE).args, live).join('; ')).toMatch(/together/);
    expect(pinArgumentProblems(run('--expect-sha256', REVIEWED_SHA256).args, live).join('; ')).toMatch(/together/);
    expect(pinArgumentProblems(run('--expect-plan', FIXTURE, '--expect-sha256', 'XYZ').args, live).join('; ')).toMatch(/64 lowercase/);
    expect(pinArgumentProblems(run(...pin).args, live)).toEqual([]);
    expect(pinArgumentProblems(parseAnchorArguments(['preflight', '--scenario', 'm06b3', ...pin]).args, live)).toEqual([]);
    expect(pinArgumentProblems(parseAnchorArguments(['preflight', '--scenario', 'm06b3']).args, live).join('; ')).toMatch(/LIVE preflight requires --expect-plan/);
    expect(pinArgumentProblems(parseAnchorArguments(['track', '--scenario', 'm06b3', '--rebroadcast']).args, live).join('; ')).toMatch(/--rebroadcast is not accepted for LIVE track/);
    expect(pinArgumentProblems(parseAnchorArguments(['track', '--scenario', 'm06b3']).args, live)).toEqual([]);
  });
  it('refuses --events, pins in plan/track mode and pins on recorded or mixed selections', () => {
    expect(pinArgumentProblems(run(...pin, '--events', 'TENDER_CREATED').args, live).join('; ')).toMatch(/--events cannot be used/);
    expect(pinArgumentProblems(parseAnchorArguments(['plan', '--scenario', 'm06b3', '--events', 'TENDER_CREATED']).args, live).join('; ')).toMatch(/--events/);
    for (const mode of ['plan', 'track']) expect(pinArgumentProblems(parseAnchorArguments([mode, '--scenario', 'm06b3', ...pin]).args, live).join('; ')).toMatch(/not accepted/);
    expect(pinArgumentProblems(parseAnchorArguments(['run', ...pin]).args, { live: false, recorded: true }).join('; ')).toMatch(/only to approved LIVE/);
    expect(pinArgumentProblems(run(...pin).args, { live: true, recorded: true }).join('; ')).toMatch(/must not mix/);
  });
  it('refuses duplicated, unknown, valueless and malformed arguments', () => {
    const problems = (argv: string[]) => parseAnchorArguments(argv).problems.join('; ');
    expect(problems(['run', '--scenario', 'm06b3', '--scenario', 'm06b3'])).toMatch(/more than once/);
    expect(problems(['run', ...pin, '--expect-sha256', REVIEWED_SHA256])).toMatch(/more than once/);
    expect(problems(['run', '--rebroadcast', '--rebroadcast'])).toMatch(/more than once/);
    expect(problems(['run', '--expect-plans', FIXTURE])).toMatch(/unknown option/);
    expect(problems(['run', '--expect-plan', '--expect-sha256', REVIEWED_SHA256])).toMatch(/needs a value/);
    expect(problems(['run', 'm06b3'])).toMatch(/unexpected argument/);
    expect(problems(['submit'])).toMatch(/mode must be/);
    expect(problems(['run', '--limit', '-1'])).toMatch(/needs a value|non-negative/);
    expect(problems(['run', '--scenario', 'm06b3,m06b3'])).toMatch(/repeats/);
    expect(problems(['run', '--events', 'TENDER_FOO'])).toMatch(/unknown event/);
  });
  it('leaves recorded-only workflows unchanged (no pin, --events and --limit allowed)', () => {
    const r = parseAnchorArguments(['run', '--events', 'TENDER_CREATED', '--limit', '2', '--rebroadcast']);
    expect(r.problems).toEqual([]); expect(r.args).toMatchObject({ mode: 'run', events: ['TENDER_CREATED'], limit: 2, rebroadcast: true });
    expect(pinArgumentProblems(r.args, { live: false, recorded: true })).toEqual([]);
    expect(parseAnchorArguments([]).args).toMatchObject({ mode: 'plan', limit: 33 });
  });
});

describe('audit-anchor.mjs (child process: no network, no generated contract; refusals before any Cardano access)', { timeout: 60000 }, () => {
  const hook = `import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  const r = next(specifier, context);
  if (r.url.includes('/contracts/midnight/generated/')) { const e = new Error('generated Compact contract unavailable (test)'); e.code = 'ERR_MODULE_NOT_FOUND'; throw e; }
  return r;
} });
globalThis.fetch = () => { throw new Error('network access is not allowed in this test'); };`;
  const cli = (args: string[]) => spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(hook)}`, 'packages/contracts/midnight/src/procurement/audit-anchor.mjs', ...args], { cwd: root, encoding: 'utf8', timeout: 60000 });
  const lines = (r: ReturnType<typeof cli>) => r.stdout.trim().split('\n').filter(Boolean).map(l => JSON.parse(l) as { stage: string; reason?: string });
  const plans = () => existsSync(`${root}tmp/m06`) ? readdirSync(`${root}tmp/m06`).filter(n => n.startsWith('anchor-plan-')).sort() : [];
  const pin = ['--expect-plan', FIXTURE, '--expect-sha256', REVIEWED_SHA256];
  it('refuses with exit 2 before collection: no pin, wrong hash, missing plan, --events, duplicates, M06-B2', () => {
    const before = plans();
    for (const [args, reason] of [
      [['run', '--scenario', 'm06b3'], 'plan pin arguments refused'],
      [['run', '--scenario', 'm06b3', '--expect-plan', FIXTURE, '--expect-sha256', '0'.repeat(64)], 'reviewed plan rejected'],
      [['run', '--scenario', 'm06b3', '--expect-plan', 'tmp/m06/does-not-exist.json', '--expect-sha256', REVIEWED_SHA256], 'reviewed plan is unreadable'],
      [['run', '--scenario', 'm06b3', ...pin, '--events', 'TENDER_CREATED'], 'plan pin arguments refused'],
      [['run', '--scenario', 'm06b3', ...pin, '--expect-plan', FIXTURE], 'invalid arguments'],
      [['run', '--scenario', 'm06b2', ...pin], 'source selection refused'],
      [['track', '--scenario', 'm06b3', ...pin], 'plan pin arguments refused'],
      [['preflight', '--scenario', 'm06b3'], 'plan pin arguments refused'],
      [['track', '--scenario', 'm06b3', '--rebroadcast'], 'plan pin arguments refused'],
    ] as [string[], string][]) {
      const r = cli(args);
      expect(r.status, args.join(' ')).toBe(2);
      expect(lines(r).at(-1), args.join(' ')).toMatchObject({ stage: 'refused', reason });
      expect(lines(r).some(l => l.stage === 'pin-accepted' || l.stage === 'plan')).toBe(false);
    }
    expect(plans()).toEqual(before);
  });
  it('writes plan files only in plan mode, exclusively and under unique names (static guard on the CLI source)', () => {
    const source = readFileSync(`${root}packages/contracts/midnight/src/procurement/audit-anchor.mjs`, 'utf8');
    expect(source.match(/writeFile\(/g)).toHaveLength(1);
    expect(source).toMatch(/writeFile\(path, serializePlan\(fresh\), \{ flag: 'wx' \}\)/);
    expect(source).toMatch(/new Date\(\)\.toISOString\(\)/);
    expect(source.match(/writeNew\(''\)/g)).toHaveLength(1);
    expect(source).toMatch(/if \(args\.mode === 'plan'\) \{\n\s+const written = await writeNew\(''\);/);
    expect(source).toMatch(/LIVE_MAX_FEE_LOVELACE, totalFeeLovelace: LIVE_TOTAL_FEE_LOVELACE/);
  });
  it('accepts the reviewed plan, then stops at verified collection: no plan written, nothing signed or journalled', () => {
    const before = plans();
    const r = cli(['run', '--scenario', 'm06b3', ...pin]);
    expect(r.status).toBe(2);
    const stages = lines(r).map(l => l.stage);
    expect(stages[0]).toBe('pin-accepted');
    expect(lines(r).at(-1)).toMatchObject({ stage: 'refused', reason: 'verified collection failed' });
    expect(stages).not.toContain('live-precheck'); expect(stages).not.toContain('preflight'); expect(stages).not.toContain('summary');
    expect(plans()).toEqual(before);
  });
});
