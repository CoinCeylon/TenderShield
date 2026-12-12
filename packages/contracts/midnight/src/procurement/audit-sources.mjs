// M06-C1 shared audit-source loader and collector for the existing M03/M04 tooling (read-only).
// Loads the recorded M02 manifest and the approved live-source configuration through the validated
// loader in @tendershield/cardano-feasibility (one source of truth for which contracts are audited),
// collects them with the unchanged M03 source adapter and binds every result to its configuration.
// Collection is grouped: the recorded tenders share one block scan (as in M03/M04) and each live
// tender gets its own scan from its own deployment, so no idle range between the groups is scanned.
// Groups run sequentially, so the adapter's global request pacing still applies.
// The M03 adapter (which needs the locally generated Compact contract) is loaded only when collecting, so
// loading and validating the source configuration (e.g. from the coordinator's lib.mjs) has no such dependency.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validateAuditSources, sourceBindingProblems } from '../../../../blockchain/cardano/dist/audit/index.js';

const root = fileURLToPath(new URL('../../../../../', import.meta.url));
export const recordedSourcesPath = `${root}packages/blockchain/cardano/evidence/m02-preview-sources.json`;
export const liveSourcesPath = `${root}packages/blockchain/cardano/evidence/m06-live-sources.json`;

/** A collected tender that does not match its configured source (fail closed; never a provider outage). */
export class SourceBindingError extends Error {}

/** Validated recorded + approved live sources. The live file is optional (recorded-only installations). */
export function loadAuditSources({ recordedPath = recordedSourcesPath, livePath = liveSourcesPath } = {}) {
  const recorded = JSON.parse(readFileSync(recordedPath, 'utf8'));
  const live = livePath && existsSync(livePath) ? JSON.parse(readFileSync(livePath, 'utf8')) : undefined;
  return validateAuditSources(recorded, live);
}

/** Selects sources by scenario; unknown scenarios are refused rather than ignored. */
export function selectSources(sources, scenarios) {
  if (!scenarios) return sources;
  const unknown = scenarios.filter(s => !sources.some(x => x.scenario === s));
  if (unknown.length) throw new Error(`unknown or unapproved scenario(s): ${unknown.join(', ')}`);
  return sources.filter(s => scenarios.includes(s.scenario));
}

/** Recorded sources in one group (their historical shared scan); each live source in its own group. */
export function sourceGroups(sources) {
  const recorded = sources.filter(s => s.evidenceClass === 'RECORDED_DEMONSTRATION');
  return [...(recorded.length ? [recorded] : []), ...sources.filter(s => s.evidenceClass === 'LIVE').map(s => [s])];
}

/**
 * Collects the given sources through the M03 adapter and binds each result to its source.
 * `requireTerminal` makes an incomplete event chain a binding failure (verification); anchoring only
 * needs a valid prefix. Throws SourceUnavailable (from the adapter) or SourceBindingError.
 */
export async function collectAuditSources(sources, { log = () => {}, cacheDir, requireTerminal = false, collect } = {}) {
  if (!sources.length) throw new Error('no audit sources selected');
  collect ??= (await import('./audit-source.mjs')).collectTenders;
  const runs = [];
  for (const group of sourceGroups(sources)) runs.push(await collect(group.map(s => ({ scenario: s.scenario, contract: s.contract, deployTx: s.deployTx })), { log, cacheDir }));
  const byContract = new Map(runs.flatMap(r => r.tenders).map(t => [t.contract, t]));
  const tenders = sources.map(s => {
    const t = byContract.get(s.contract);
    if (!t) throw new SourceBindingError(`${s.scenario}: source was not collected`);
    const problems = sourceBindingProblems(s, t, { requireTerminal });
    if (problems.length) throw new SourceBindingError(`${s.scenario}: ${problems.join('; ')}`);
    return { ...t, scenario: s.scenario, evidenceClass: s.evidenceClass, label: s.label, source: s };
  });
  const scans = runs.map(r => r.scan);
  const sum = key => scans.reduce((n, s) => n + (Number.isFinite(s?.[key]) ? s[key] : 0), 0);
  const scan = Object.fromEntries(Object.keys(scans[0] ?? {}).filter(k => Number.isFinite(scans[0][k])).map(k => [k, sum(k)]));
  // The conservative finalized height is the lowest one observed across the group collections.
  return { node: { finalizedHeight: Math.min(...runs.map(r => r.node.finalizedHeight)) }, sourceMode: runs[0].sourceMode, scan: { ...scan, groups: runs.length }, tenders };
}
