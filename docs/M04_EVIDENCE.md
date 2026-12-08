# M04 evidence — backend integration, public index and cross-chain coordination

Status 2026-12-08: **implemented on `feature/m04-backend-coordination`** (from develop `28092b2`). It is uncommitted and awaiting owner review. M04-A, M04-B and M04-C were combined as authorized.

During M04:
- no Midnight or Cardano transaction was created or submitted;
- no wallet was created;
- no anchor worker was run;
- no M05 frontend work was started.

## Trust model (unchanged)

- **Midnight Preview is authoritative.** PostgreSQL is a non-authoritative index of public, re-derivable data. It never decides phase, eligibility, winner or amount. When the index disagrees with the chain, the result is MISMATCH; the stored value is never preferred.
- **Cardano Preprod anchors prove publication of evidence digests only.** They are not Midnight proof verification (EX-01) and not a bridge. Observed depth is not finality.
- **EX-01 and EX-02 remain.** `verify:ledger` still exits 2.
- **Private bid material has no representation** in the API schemas, Prisma models, logs or `VITE_` variables. This covers identity secrets, nonces, unrevealed amounts, eligibility attributes, witnesses, signed transactions and wallet data.

## What was built

| Area | Location | Summary |
| --- | --- | --- |
| Public API contracts | `packages/shared/src/public-api.ts` | Strict zod allowlists for every response: tenders, rules, registry, slots (unrevealed amount must be `null`), outcome, reference evaluation, Midnight and Cardano evidence, events, verdicts, freshness, providers, coordination, trust. Explicit evidence classes (`RECORDED_DEMONSTRATION` / `LIVE`), observation kinds (`RECORDED` / `LIVE` / `CACHED`) and freshness states (`FRESH` / `RECORDED` / `STALE` / `UNAVAILABLE` / `NEVER_VERIFIED`). Private types are not reused |
| Prisma models | `packages/database/prisma/schema.prisma` | `Tender`, `ContractAction` (identity `(tx, actionPosition)`), `AuditEvent`, `CardanoAnchor`, `VerificationRun`, `EventVerification`, `AnchorCoordination` (optimistic `version`), `WorkerLock`, `IndexerCursor` |
| Migration | `migrations/20261208112742_m04_public_index` | Additive only, with no DROP, TRUNCATE or DELETE. It adds CHECK constraints for hex formats, ranges, height ordering, enumerations and decimal fees; non-audit anchors cannot link an event; coordination attempts cannot contain `cborHex`. Applied with `prisma migrate deploy` to the existing database, which was never reset |
| Coordinator package | `packages/blockchain/coordinator` | `snapshot.ts` (allowlisting and strict validation that rebuilds every payload with the M03 `buildPayload`); `index-store.ts` (idempotent Serializable import, conflict refusal, canonical-mismatch detection, forward-only cursor); `coordination-store.ts` (`PrismaCoordinationStore`, `SignedTxVault`, DB worker lease, journal import); `verification.ts` (M03 auditor over the index, persisted runs) |
| Operator scripts | `packages/blockchain/coordinator/scripts/` | `snapshot.mjs`, `import.mjs`, `sync.mjs`, `verify.mjs`, all reusing the M03 source adapter `audit-source.mjs` with its hardening unchanged. They run only on demand; there is no background worker |
| REST API | `apps/api/src/app.ts`, `public-index.ts` | Five GET endpoints over PostgreSQL only. Strict pagination and contract validation; witness-like names rejected without echo; GET/HEAD only; no body accepted; responses parsed with the shared schemas (fail closed, 500); storage failure returns 503. Existing envelope, request IDs, headers and CORS are unchanged |
| M03 coordinator | `cardano/src/audit/coordinator.ts` | One addition: a rebroadcast with no signed bytes returns `rebroadcast-unavailable` instead of submitting empty bytes. Both M03 fixes (adopt a single on-chain anchor, including an expired own attempt; an expired replacement spends exactly the expired inputs) are preserved and re-tested over PostgreSQL |
| Recorded evidence | `coordinator/evidence/recorded-snapshot.v1.json` | Public snapshot, also used as the deterministic CI fixture |

Developer commands (root `package.json`):

| Command | Purpose |
| --- | --- |
| `pnpm db:migrate` | Non-destructive `prisma migrate deploy` |
| `pnpm evidence:import` | Idempotent import of the recorded snapshot and the local M03 journal |
| `pnpm index:setup` | Migrate, then import |
| `pnpm index:sync` | Live incremental sync |
| `pnpm verify:refresh` | Fresh live verification; `-- --cached` uses the verified block cache |
| `pnpm evidence:snapshot` | Live read-only snapshot; `-- --record` replaces the committed snapshot |
| `pnpm dev` / `pnpm dev:api` | Start the web app and API, or the API alone |
| `pnpm test:integration` | Compiled API plus the public-index integration test |

## Genuine read-only execution (2026-12-08, local database)

All chain access was read-only (indexer GraphQL, node RPC, Koios). Every value below comes from command output or database queries.

1. **Snapshot** (`snapshot.mjs`, source mode `verified-cache`, recorded `2026-12-08T11:42:11.769Z`):
   - 602 blocks served from the verified finalized-block cache with 0 rejections. Every cached block was re-checked as canonical and finalized against the node.
   - Each action then had its live transaction fetched, its raw bytes decoded and its state bound.
   - Contents: 4 tenders, 60 actions, 33 events and 34 Cardano anchors (33 `audit-v1` + 1 M01 feasibility).
   - Verdicts: 33 / 33 VERIFIED.
   - The reference evaluator agrees for all 4 tenders.
   - Heights: Midnight finalized 451572; Cardano tip 5504827.
2. **Import, run three times.**
   - The snapshot import found all rows unchanged: 4 tenders, 60 actions, 33 events, 34 anchors, and the same recorded verification run (`recorded-ff894cf9…`, not duplicated).
   - Journal import, first run: 33 created, 0 conflicts. Second run: 33 unchanged.
   - All 33 records are `CONFIRMED`, and each inclusion matches the indexed anchor for its key (33 / 33).
   - The ignored vault `wallets/m01-cardano-preprod/signed` (0700) holds 33 entries (0600).
   - In PostgreSQL, 0 rows contain `cborHex` and 0 rows contain a hex run of 200 or more characters. The longest attempts JSON is 352 characters.
3. **Incremental sync** (`sync.mjs`):
   - 4 tenders unchanged (latest action equals the indexed latest action).
   - All 60 indexed actions re-checked as canonical at Midnight finalized height 451677; 0 mismatches.
   - Cursor at 437001.
   - Observation fields refreshed (`LIVE`, `incremental`).
4. **Fresh verification refresh** (`verify.mjs`, default fresh, run `live-a982db2e-9ef8-41e9-a000-27122638fd31`):
   - 602 blocks fetched live, 0 cache hits.
   - Midnight finalized height 451682; Cardano tip 5504853.
   - **33 / 33 VERIFIED.** All chains complete and all outcomes agree. No index drift and no unexpected anchors.
   - Audit-anchor observed depth 194–273, in blocks 5504580–5504659, with total fees 5,975,981 lovelace (unchanged from M03). The M01 anchor is reported separately.
   - Exit code 0. The run's `startedAt` marks the start of its Cardano phase; Midnight collection precedes it.
5. **API.** The compiled API ran against this index, and the responses were captured in [api-examples/](api-examples/).
   - The responses report:
     - `FRESH` freshness with `lastSuccessfulKind: LIVE`;
     - 2 AWARDED and 2 NO_AWARD tenders;
     - 33 events (4 created, 21 bids, 4 closed, 2 awarded, 2 no-award), all VERIFIED;
     - providers AVAILABLE as of the last run.
   - The withheld tender's unrevealed slot is served with `amountCents: null`.
   - The logs contain no database URL or password.

No HTTP 403 occurred during these runs. As in M03, a provider refusal is reported as unavailability, never as confirmed rate limiting.

## Tests

| Suite | Result |
| --- | --- |
| `packages/shared` | 23 (18 existing + 5 public-contract tests: strictness, unrevealed amount, decimal/hex, freshness states, pagination and forbidden names) |
| `apps/api` | 17 (6 existing + 7 route tests with a fake index: pagination, malformed contracts, witness-like input not echoed, read-only methods, 404, fail-closed 500 for invalid or leaky output, 503 for storage failure, no index configured; + 4 freshness tests: never verified, recorded is `RECORDED` not `FRESH`, fresh then stale, success followed by outage is `UNAVAILABLE` with the original timestamps) |
| `packages/blockchain/cardano` | 36 (unchanged suite; passes with the rebroadcast addition) |
| `packages/blockchain/coordinator` | 31, all on an isolated temporary PostgreSQL schema. **Snapshot:** validation, privacy, tamper rejection, tender fields bound to evidence (altered amount, outcome, phase, bid slot or rules rejected). **Import:** counts and labels, idempotency, `(tx, actionPosition)` identity, forward-only cursor, reorganised block causes rollback, conflict refusal, older-observation refusal, canonical re-check, database constraints and no private columns. **Coordination:** SIGNED journaled before submit, no bytes in PostgreSQL, vault 0600, restart idempotency, unique key, optimistic concurrency, vault required, expired replacement uses the same inputs, adoption of a resurfaced own attempt, unresolved listed anchor blocks submission, `rebroadcast-unavailable`, outages change nothing, single worker lease, lease fencing (an expired or taken-over worker cannot write; releasing a lost lease cannot remove the new holder's), a vault-less store never erases a signed-bytes reference, journal import idempotency and conflicts. **Verification:** 33 VERIFIED, Cardano outage gives UNAVAILABLE with no verdicts and keeps the last completed run, Midnight outage, DUPLICATE, index drift gives MISMATCH, and an edited tender outcome, stored payload or state hash in PostgreSQL gives MISMATCH |
| `apps/web` | 3 (unchanged) |
| `tests/integration/public-index.mjs` | Recorded import ×2 (idempotent) into a temporary schema, the compiled API, all 5 endpoints, recursive privacy scan of responses, chain completeness, all VERIFIED with `RECORDED` labels and `RECORDED` freshness, providers `UNKNOWN` after a recorded import, then a simulated successful run (`FRESH`) followed by Cardano and Midnight outages (`UNAVAILABLE`, earlier verdicts keep their original `observedAt`; no rate-limit wording), 404/400 cases, no URL or password in logs. **Offline; CI does not contact any provider** |

Final regression after the review corrections:
- frozen install, typecheck, lint, test, build, `db:check`, integration and e2e (12) all pass;
- M02 local checks 86, publication 19, address gate supported with the spoof rejected, ledger 49 checks with 41 proofs;
- M03 source tests 41 / 41;
- `verify:ledger` exits 2 (EX-01).

The 602-block live verification was not repeated.

## Final engineering review (2026-12-08)

The review of commit `0a99f0b` found four defects. Each is corrected in a separate commit, with regression tests:

1. **Tender fields were not bound to the anchored evidence.**
   - Import-time validation rebuilt every event payload, but never compared the decoded tender fields the API serves (`slots`, `outcome`, `phase`, `nextIndex`, `latestActionTx`, `tenderId`, `rules`, `registry`) with that evidence. A tampered snapshot could have changed a displayed outcome while every digest still verified.
   - `tenderBindingProblems` now requires:
     - each field to be implied by the digest-bound evidence: identity, rules and registry on every event;
     - each accepted bid's slot;
     - and, once evaluated, the exact slots, outcome, phase and latest action of the last closing event.
   - `validateSnapshot` enforces this at import.
2. **PostgreSQL itself was trusted between imports.**
   - `runVerification` now runs `indexIntegrity`, which is offline and requires no provider. It checks that:
     - every stored event rebuilds from its stored evidence to the stored payload, digest and key;
     - every tender is bound to its events, and its `rulesDigest` matches;
     - with `verify:refresh`, the indexed block and state hashes (`stateSha256`) equal the freshly verified source.
   - Any difference is reported as MISMATCH; it never overrides Midnight.
   - A read-only check of the local index (with the snapshot's actions as source) found no problems.
3. **Recorded evidence could read as `FRESH`.**
   - A recorded snapshot run within 24 hours was reported `FRESH`.
   - The freshness status is now `RECORDED` whenever the last completed run is recorded evidence. `FRESH` is reserved for live or verified-cache runs within `staleAfterSeconds`.
   - After an outage the status is `UNAVAILABLE`, and the earlier verdicts keep their original observation timestamps.
4. **Coordination writes were not fenced by the worker lease, and a vault-less store erased references.**
   - A worker whose lease expired or was taken over could still update records the new holder had not touched.
   - `PrismaCoordinationStore` now accepts the lease and locks it (`SELECT … FOR UPDATE`, database clock) inside every write transaction. A lost or expired lease raises `LeaseLost`, and the M03 coordinator then fails closed. `evidence:import` holds the lease while importing the journal.
   - A store opened without the vault no longer erases an attempt's signed-bytes reference when it writes the record back.

Other review results:
- **Snapshot traceability.** The 60 Midnight actions are the 60 M02 Preview transactions. 41 appear in the tracked evidence; the 19 `reveal` transactions are not listed individually in M02_EVIDENCE.md, but the M03 adapter verified each one live (SUCCESS, raw-decoded, finalized, canonical). All 34 anchor hashes appear in the M03 and M01 evidence.
- **Snapshot contents.** Size is 288 KB. No private field names. Both unrevealed slots have a `null` amount. Labelled `RECORDED` with source mode `verified-cache`.
- **API.** All 5 endpoints are GET/HEAD-only, accept no body, enforce strict query allowlists and pagination, and reject witness-like names without echoing them. Responses are schema-validated, and errors are sanitized. Every handler only reads PostgreSQL. There is no new `VITE_` variable.
- **M03 coordinator fixes.** Both are still in place and re-tested over PostgreSQL (adoption of an existing anchor before retry; expiry replacement spends the same inputs). Missing signed bytes yield `rebroadcast-unavailable` and never trigger a resubmission. No submitting worker exists.
- **Database isolation.** The development `public` schema row counts (tenders, actions, events, anchors, runs, verifications, coordination, leases) and the latest tender update time were identical before and after the full test and integration runs, and no `ts_test_*` schema remained.

## Incident: one test run wrote to the development schema

The first run of `index-store.test.ts` used only a `search_path` connection option for isolation. Prisma schema-qualifies its generated queries, so they reached the development database's `public` schema, while the raw migrations ran in the temporary schema.

As a result, the recorded public snapshot was imported once into the local development index during that test run. The rows were identical to what `evidence:import` produces. The tamper tests were rolled back by their transactions, and no private data was involved.

The fix:
- `createDatabase` passes the adapter `schema` option, derived from the URL's `search_path`;
- tests assert `current_schema()` equals the temporary schema;
- reruns left the `public` row counts unchanged.

Consequently, the first `evidence:import` run reported the snapshot rows as `unchanged` instead of `created`. The journal records were created by `evidence:import` itself. No rows were deleted.

## Deviations from the M04 plan (M04_HANDOFF.md)

- **State bytes are not stored.** `ContractAction` keeps `stateSha256` (binding) instead of `stateHex`. Public decoded fields (rules, registry, slots, outcome) are stored at import, from verified finalized state. They are not recomputed on every read. Re-derivation happens in `verify:refresh`, which compares rebuilt digests (covering slots and outcome) with indexed digests and reports drift as MISMATCH.
- **The Midnight adapter stays the M03 `.mjs` module** (unchanged checks), wrapped by operator scripts. It was not moved into a TypeScript package.
- **There is no in-process worker.** Sync and verification are operator commands. The API serves the last persisted runs with timestamps.
- **Authentication** (listed in the roadmap's M04 scope) is **not implemented.** The API serves public read-only data only.
- The Cardano package exposes `./audit/*` subpath exports, so the API and coordinator avoid loading Mesh; only `koios.ts` imports Mesh. `build:packages` now also builds `packages/blockchain/*`.

## Limitations

- The indexer is trusted to list block transactions completely, as in M03.
- Sync discovers new actions only for already indexed contracts, through each contract's latest action. New live tenders are not discovered automatically.
- On an unchanged tender, sync re-checks canonical blocks and refreshes observation fields. The full chain re-verification is `verify:refresh`, a full ~600-block scan that should not run frequently.
- Provider status is derived from the most recent verification run, not from a health probe.
- `AnchorCoordination` rows reflect the M03 journal as imported; their confirmation depth is from M03. No coordinator step was run in M04.
- Lease fencing protects writes made with a lease. The operator must pass the lease to any store used for submission (`acquireDbWorkerLock`, then `new PrismaCoordinationStore(db, vault, lease)`). There is no lease renewal, so a long run must finish within its TTL or fail closed with `LeaseLost`.
- Between verification runs, the API serves the indexed rows as last verified. A change made directly in PostgreSQL after a run surfaces as MISMATCH at the next `verify:refresh`, not at request time.
- The recorded snapshot is a committed public fixture. A snapshot can be refreshed only with `evidence:snapshot -- --record`, which re-verifies everything before writing.
- No production security audit; local development database only.
