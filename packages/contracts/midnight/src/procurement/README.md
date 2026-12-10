# M02 local procurement implementation

Separate from the unchanged M01 arithmetic/security fixtures. `publication.mjs` provides SDK deployment preparation, unsigned revocation construction and read-only publication checks. The separately authorized M02-C `preview.mjs` harness opens only the existing disposable Preview wallet and submits real test-network transactions; do not run it without transaction authorization.

From the repository root, use Node 22.23.5 and pnpm 10.34.9. Install frozen dependencies and reuse the verified M01 compiler installation/cache. On a fresh authorized macOS ARM64 workspace, `node scripts/m01-compile.mjs` provisions that verified compiler and its original arithmetic target. No global tool installation is needed.

```sh
node scripts/m02-compile.mjs address-gate
node scripts/m02-compile.mjs procurement
pnpm --filter @tendershield/shared build
node packages/contracts/midnight/src/procurement/local-tests.mjs
node packages/contracts/midnight/src/procurement/publication-tests.mjs
docker compose -f infrastructure/compose.midnight.yaml up -d
node packages/contracts/midnight/src/procurement/address-gate.mjs
node packages/contracts/midnight/src/procurement/ledger-tests.mjs
docker compose -f infrastructure/compose.midnight.yaml stop proof-server
```

Outputs go to ignored generated/address-gate, generated/procurement and tmp/m02. Proving requires only the existing loopback proof service; compiler/prover may download public parameters to the project cache. Do not enable verbose proof-preimage logging. No secrets/proof preimages are written by these tests. Fixed commitment vector inputs are synthetic public test values, not private production openings.

`fixtures.mjs` defines the exact four-supplier laptop demonstration. Full-capacity and tie tests use separate copies/overrides, never change the primary demonstration. Local ledger blocks use explicit test times and disabled fee balancing. These are genuine proof-generation and local execution experiments, not public confirmation or standalone cryptographic verification. Keep EX-01/EX-02 in all claims.

Contract exports: publish, cancel, advance, submit, reveal, evaluate, award, noAward; pure helpers identity and encodeCommitment. Only actual state-changing circuits use authoritative kernel.self for contract binding. The pure encoding helper accepts explicit fields solely for encoding/tests; no call can submit a caller-selected commitment/address or winner.

See docs/M02_EVIDENCE.md for results, security limitations, private-storage requirements and the completed public-network validation (60 finalized Preview transactions, 2026-12-07). M02 received conditional competition MVP acceptance on 2026-12-08; EX-01/EX-02 remain.

## Authorized M02-C network harness

`node packages/contracts/midnight/src/procurement/preview.mjs <primary|capacity|empty|withheld> <deploy|lock|publish|submit|reveal|advance|evaluate|award|no-award|inspect> [buyer|a-p]`

Each operation uses exclusive wallet locking and a journal-before-submit. Existing submission journals cause observation only, never resubmission. Preserve all journals even after an error. Deployment creates a DRAFT with fixed submission/reveal deadlines; never change persisted inputs to extend them. Lock verifies exact rules/registry/operations before revocation. Publish independently verifies finalized canonical revocation and locked artifacts first. Public outcomes are recorded separately from sanitized errors. Only existing free Preview resources are used.

The isolated fixtures use fresh application secrets/nonces in ignored, mode-0600 files inside the existing mode-0700 disposable wallet directory. These restricted plaintext test fixtures are **not** the future encrypted user vault or encrypted backup facility. No inputs enter the database or tracked evidence.

`preview-controls.mjs <scenario> <open|reveal|evaluated|terminal>` reads actual public state and exercises generated Compact client assertions without opening a wallet, proving or submitting. Its negative results are client/local-context results, never public consensus rejections. Cross-contract controls intentionally substitute a local execution context over retrieved state.

Network cases: primary A/B/C/D unchanged; separate 16-supplier capacity case with equal lowest prices at accepted indices 3 and 9, revealed in reverse order; zero-submission empty registry; one valid commitment deliberately withheld. Every deployed scenario must pass the locked publication gate. Actual deadlines and results are in M02_EVIDENCE.md and restricted submission journals.

## M06 live lifecycle verification (read-only)

`node packages/contracts/midnight/src/procurement/m06-lifecycle-verify.mjs [claims.json] [--out result.json] [--skip-scan]`

This script independently re-verifies a live M06 demonstration lifecycle against the public Midnight Preview indexer (v4 GraphQL) and node RPC. Its default claims file is `packages/contracts/midnight/evidence/m06b3-lifecycle.json`, which holds the accepted M06-B3 run's public addresses, transactions, blocks, rules, commitment, outcome and fee totals.

It uses `@midnightntwrk/ledger-v9` and the generated contract module directly. It never uses the browser's own verifier. It opens no wallet, reads no vault or browser storage, holds no secret and submits nothing.

**Prerequisites:** Node 22.23.5 (`nvm use`), `pnpm install`, and the compiled contract under the ignored `generated/` output (`node scripts/m02-compile.mjs`).

**Exit code:** 0 only when every check passes. A network failure counts as a failure.

**Checks:**
- **Per transaction:** each recorded transaction is the only one in its block acting on the contract, with result SUCCESS. It is finalized and canonical (the node's block hash equals the indexer's). Its raw bytes reproduce the hash. It has one contract action of the recorded kind and entry point. Its fee is paid by one DUST spend that covers the ledger fee, with no token transfer. The phase afterwards is as recorded.
- **Fee totals:** declared and ledger fee totals match the claims, and the count of proof-bearing calls matches.
- **Block scan:** every block from the deploy to the final recorded transaction is scanned, and must hold only the recorded actions. The indexer's block offset returns only actions inside that exact block, so the scan queries each block; `--skip-scan` omits it.
- **Nothing after the last step:** the latest indexed action is the final recorded transaction.
- **Final state:** the 8 verifier keys match the manifest (`apps/web/src/contract/artifact-manifest.json`). The maintenance authority was revoked to an empty committee. Rules are unchanged since deploy, and the deadline ordering holds. After submit there is a sealed commitment with an unrevealed slot. After reveal the amount is revealed. The final winner and amount are as recorded.

**Limitations:**
- Experience and warranty are checked inside the `reveal` circuit but never disclosed, so they cannot be read from chain state. A successful reveal shows only that they are within the published minimums and ceilings.
- The script does not recompute per-operation fee limits, which the browser enforced, and does not verify zero-knowledge proofs itself. The ledger verified them on inclusion against the on-chain verifier keys.
- The script trusts the public indexer for block contents. It cross-checks only block hashes and finality against the node.
- Results depend on the Preview network remaining available. A Preview chain reset would make the evidence unverifiable.
- Requests are paced like `audit-source.mjs`: one start every 300 ms, 3 parallel scan workers, and backoff on errors. The full scan of about 1,545 blocks therefore takes roughly 8–10 minutes. Do not raise the concurrency: on 2026-12-10 faster parallel scans caused HTTP 403 responses from the public Preview load balancer.

The recorded result of 2026-12-10 is `packages/contracts/midnight/evidence/m06b3-verification.json`.

## M06-C audit sources: recorded and approved live tenders

These tools all read the same validated list of audit sources, loaded by `audit-sources.mjs`: `audit-anchor.mjs`, `audit-verify.mjs`, and the coordinator's `snapshot`, `verify`, `sync` and `register` scripts. The list has two parts:
- **Recorded:** `packages/blockchain/cardano/evidence/m02-preview-sources.json`, the four M02 tenders of 2026-12-07, class `RECORDED_DEMONSTRATION`. The file is unchanged.
- **Approved live:** `packages/blockchain/cardano/evidence/m06-live-sources.json`, synthetic tenders run live through the browser and Lace, class `LIVE`. Each entry pins the scenario, contract, deployment, tender identity, label and provenance. An explicit `excluded` list names the abandoned M06-B2 contract.

The validation (`validateAuditSources` in `@tendershield/cardano-feasibility/audit/sources`) rejects:
- unknown or missing fields;
- wrong schemas or networks;
- a different anchoring address;
- duplicate or conflicting contracts, deployments or scenarios;
- excluded contracts;
- live entries that are not marked synthetic.

**A source entry is configuration only.** Each collected tender must still pass the unchanged M03 verified collection, and is then bound to its entry: contract, first action equal to the deployment, and on-chain tender identity. Its event chain must be correctly ordered (CREATED, then BID 0..n−1, CLOSED, terminal) and deterministic. A binding failure is reported as a failure, never as a provider outage.

**Collection is grouped:** one shared scan for the recorded tenders (as in M03) and one scan per live tender starting at its own deployment, so the idle block range between them is never scanned.

**Defaults that keep the original behaviour:**
- `audit-anchor.mjs` without `--scenario` selects only the recorded sources, which is the M03 behaviour. A live source is planned or anchored only when named, and its plan goes to `tmp/m06/anchor-plan-<scenarios>.json`, never `tmp/m03/plan.json`.
- `audit-verify.mjs`, `snapshot.mjs` and `verify.mjs` cover all approved sources; `--recorded-only` restores the M03/M04 scope. `snapshot.mjs --record` refuses to write any live tender into the recorded snapshot evidence.
- Verification reports anchor states per event: `missing` (no anchor), `pending` (not yet included, canonical or deep enough), `invalid` (MISMATCH), `conflicting` (DUPLICATE), `unavailable` and `verified`. The M01 feasibility anchor stays separate.
- `register.mjs` accepts only an approved live source whose deployment and scenario match its entry, plus `--label` if given. Recorded and excluded contracts are refused.

**Provider refusals:** HTTP 403, 429 and 5xx responses are retried with bounded exponential backoff (2–32 s, 6 attempts) and then fail closed as `SourceUnavailable`. `Retry-After` is honoured up to 120 s; a longer request stops immediately.

**Offline tests:** `node packages/contracts/midnight/src/procurement/audit-sources-tests.mjs` (fixture-based; network access is blocked inside the test).
