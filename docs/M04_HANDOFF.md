# M04/M05 engineering handoff — application integration

> **Status 2026-12-08:** M04 is implemented on `feature/m04-backend-coordination` (uncommitted, awaiting review); see [M04_EVIDENCE.md](M04_EVIDENCE.md). Deviations from the plan below are listed there. M05 guidance is superseded by [M05_HANDOFF.md](M05_HANDOFF.md) for the API contract; the wallet, vault and Buyer/Supplier guidance below still applies. The text below is the original plan, preserved.

Prepared 2026-12-08 during M03 final acceptance. This is a proposed plan for separately authorized milestones. **None of it is implemented.** Do not begin M04 or M05 until the owner authorizes them.

## Starting point

Start from the validated develop SHA produced by the M03 integration, and its post-merge CI. Record the actual SHA; it is not predicted here.

Read, in order:
1. AGENTS.md, STATUS.md and HANDOFF.md;
2. M02_ENGINEERING_CONTRACT.md and M02_EVIDENCE.md;
3. M03_EVIDENCE.md;
4. SECURITY.md and ARCHITECTURE.md;
5. this document.

The deadline is 2026-12-14 12:00 Asia/Colombo, so scope is the minimum complete competition MVP.

## What exists today (read before designing)

| Area | Current state |
| --- | --- |
| API (`apps/api`) | Express 5 with `/api/health` and `/api/version` only. It has request IDs, no-store/nosniff headers, a GET/HEAD/OPTIONS-only CORS allowlist, a 16 KB JSON limit, a uniform `ApiResponse<T>` error envelope, and zod config that never echoes secrets |
| Database (`packages/database`) | Prisma 7 on PostgreSQL (Docker, port 5433 locally), with a single `AppMetadata` table. Nothing procurement-related is persisted |
| Shared (`packages/shared`) | zod schemas (`tenderLifecycleSchema`, `publicTenderMetadataSchema`, `monetaryAmountSchema`), the bigint `evaluateReference`, `parseLkrCents`, and the client-only `PrivateBidV2` / `EncryptedBidStore` **interfaces**. There is no vault implementation |
| Web (`apps/web`) | React 19, react-router 7 and Tailwind 4. Home, `/buyer`, `/supplier` and `/auditor` are labelled **placeholders**. `fetchHealth` uses only `VITE_API_URL` |
| Midnight contract | `procurement.compact`, compiled and publicly validated on Preview. There are Node-side harnesses (`preview.mjs`, `publication.mjs`, the `audit-source.mjs` read adapter); none of them is browser-ready |
| Cardano audit | The library (`packages/blockchain/cardano/src/audit`) has a schema, metadata, a coordinator, a Koios destination and an auditor. The CLIs are `audit-anchor.mjs` and `audit-verify.mjs`. Coordination state is **file-based only**, in the ignored `wallets/m01-cardano-preprod/audit/` |
| Public evidence | Four finalized M02 Preview tenders (60 transactions) and 33 Preprod anchors, all verified (see M03_EVIDENCE.md) |

## Non-negotiable boundaries

- **Midnight decides.** The backend and PostgreSQL never decide, cache-as-truth or override phase, eligibility, winner or amount. Every outcome the UI shows comes from Midnight public state, or from a client-side reference re-evaluation labelled as such.
- **Cardano proves publication of digests only.** It is shown as "anchored evidence", never as proof verification. Preserve EX-01, EX-02 and the depth-not-finality wording.
- **Private bid material stays in the client.** This covers identity secrets, nonces, unrevealed amounts, experience, warranty and the exact eligibility attributes. It must never reach API requests, Prisma models, logs, analytics or `VITE_` variables. The API must reject any body field named like a witness.
- **No backend secrets in the browser.** The only `VITE_` variable stays the public API origin.
- **Live operations are separated from recorded evidence.** Every page states whether its data is *live* (read now from Preview/Preprod) or *recorded demonstration evidence* (the four M02 tenders and 33 M03 anchors, read live but created earlier). Nothing illustrative is shown as live.
- **Explicit states everywhere:** `loading`, `live`, `pending` (unfinalized, or depth < 10), `unavailable` (provider 403/429/5xx/timeout) and `failed` / `mismatch`. A provider failure is never shown as "not found" or "verified".

## Proposed architecture

```
Browser (Buyer / Supplier / Auditor)
 ├─ reads public views ─────────────▶ API (Express, read-only for procurement)
 │                                      ├─ Indexer worker (single): Midnight Preview → PostgreSQL public index
 │                                      ├─ Anchor reader: Koios Preprod → PostgreSQL anchor index
 │                                      └─ Verification service: re-derives payloads, classifies verdicts
 ├─ private bid material ─▶ encrypted client vault (IndexedDB + WebCrypto), never sent
 └─ transactions ─▶ Midnight wallet (Lace DApp connector) + client proving; Midnight decides
```

### M04 backend and persistence

1. **Public-state index (PostgreSQL, non-authoritative).** Proposed Prisma models:

   | Model | Fields |
   | --- | --- |
   | `Tender` | contract (PK), scenario/label, deploy tx, `rulesDigest`, public rules, registryCount, `source: 'recorded-demo' \| 'live'` |
   | `ContractAction` | tx (PK), contract, height, blockHash, txPosition, actionPosition, kind, entryPoint, stateHex, finalized flag, canonical-checked-at |
   | `AuditEvent` | key (PK), contract, event, sourceTx, digest, canonical payload JSON |
   | `CardanoAnchor` | Cardano tx (PK), key, blockHeight, blockHash, fee, metadata JSON, observed depth, observedAt |
   | `AnchorCoordination` | key (PK, unique), status, attempts JSON (**no signed CBOR in shared DB unless reviewed**), notes |
   | `IndexerCursor` | per network, last scanned height and hash |

   Every row is re-derivable from public chains. Rows hold no outcome that is not recomputed from `stateHex` on read. A row that disagrees with a live check is flagged, never preferred.

2. **Coordination persistence.** Move M03's `CoordinationStore` to a Prisma implementation with a unique key, transactional status updates, and a row lock or advisory lock for the single worker. Keep the file store as the reference for the existing 33 records. Import those records read-only, with no resubmission. Do not run the anchor worker in the API process without a reviewed concurrency design.

3. **Midnight retrieval.** Reuse `audit-source.mjs`. Move the logic into a TypeScript package, or wrap it, without changing the checks: fetch, raw verification, live state binding, canonical/finalized checks, transition and continuity checks. Keep the block scan incremental with a cursor, so there are no repeated full-chain scans. Use the verified block cache semantics, bounded backoff, and `SourceUnavailable` → `unavailable` state.

4. **Read-only public API (GET only, zod-validated responses, `ApiResponse<T>` envelope):**

   | Endpoint | Returns |
   | --- | --- |
   | `GET /api/tenders` | List tenders with label, phase (decoded from latest finalized state), source (`recorded-demo` / `live`) and freshness |
   | `GET /api/tenders/:contract` | Rules, registry count, slots (public fields only), phase, outcome as on chain, reference-evaluator agreement flag, finalized height |
   | `GET /api/tenders/:contract/events` | The audit event chain with payloads and digests |
   | `GET /api/tenders/:contract/verification` | Per-event verdict (VERIFIED / PENDING_ANCHOR / MISMATCH / UNAVAILABLE / DUPLICATE), Cardano tx, depth, observedAt |
   | `GET /api/audit/summary` | Counts, the M01 anchor, unexpected/malformed anchors, last check time |

   Keep CORS GET-only. Rate-limit expensive verification, or serve the last completed verification with its timestamp and a "re-verify" job status. Never block a request on a full scan.

5. **Tests.** Cover:
   - API contract tests for every endpoint and state (unavailable, pending, mismatch);
   - a rejection test for witness-like fields;
   - a test that the database never contains private fields (schema scan);
   - indexer idempotency and rollback/cursor tests with fake providers;
   - migration tests.

### M05 frontend portals

Priority order:

1. **Auditor portal (read-only, operational first).**
   - A tender list, plus a tender detail page with the timeline of Midnight actions and Cardano anchors.
   - A per-event verdict, digest and links to both explorers (raw hashes, never truncated in data; abbreviated only visually, with a copy button).
   - Client-side reference re-evaluation of the revealed slots, shown next to the on-chain outcome.
   - Explicit trust notes (Midnight authoritative; Cardano digest anchors; EX-01; depth ≠ finality), a "recorded demonstration evidence" banner, and all five states.
   - Optional: an in-browser recomputation of a payload digest from the displayed public fields, to show independence from the API.
2. **Buyer flow (essential).** View own tenders and phase, and see deadlines from ledger time (approximate). For live operations, publish, advance, evaluate and award/noAward through the wallet. Each must show transaction states (building, proving, submitted, finalized, failed). Rules are immutable after publication, and the UI must not imply editing.
3. **Supplier flow (essential).** Browse open tenders, commit a bid, and reveal it.
   - Commit: create `PrivateBidV2` locally, store it in the encrypted vault, compute the v2 commitment client-side, submit `submit` through the wallet, and show the accepted index.
   - Reveal: load from the vault and call `reveal`.
   - Show a prominent "back up your bid key" step, and the consequence of losing it (cannot reveal).

**Client-side private material.** Implement `EncryptedBidStore`: IndexedDB, AES-GCM through WebCrypto, a key derived with PBKDF2/Argon2-class parameters from a user passphrase, an authenticated encrypted export/import backup, no plaintext persistence, no logging, and zeroization where practical. Tests: round-trip, wrong-passphrase failure, tamper detection, and no network calls. Until this exists and is tested, the UI must not claim secure bid storage.

**Wallet integration requirements (verify before implementing).**
- Midnight live operations need a Midnight-compatible Lace wallet DApp connector, a proof server reachable by the client (local prover is trusted: limitation), and Preview network configuration.
- **Confirm the connector API, supported versions and proof-provider options from official Midnight documentation before writing code.** The pinned toolchain (compiler 0.36.1, Midnight.js 5.0.1) predates the 2026-12-04 support matrix; a demonstrated need is required before any upgrade.
- If browser proving is not feasible within the deadline, ship the Auditor portal and read-only Buyer/Supplier views live, and present write flows as a clearly labelled guided demonstration of the recorded M02 transactions. Never fake a live transaction.
- Cardano needs no browser wallet: anchoring stays a backend/operator worker using the disposable Preprod wallet, outside the web app.

## Recommended implementation order

1. **M04-A:** move the source adapter and auditor into server-side modules, and add the Prisma public index plus an incremental indexer for the four recorded tenders and 33 anchors. Read-only.
2. **M04-B:** add the GET API endpoints with zod contracts, state modelling and tests, and serve the last verification with a timestamp.
3. **M05-A:** the Auditor portal over these endpoints. This is the first judge-visible deliverable.
4. **M04-C:** Prisma `CoordinationStore` with the existing records imported (no new anchors unless separately authorized).
5. **M05-B / M05-C:** Buyer and Supplier flows, after the wallet/connector and the encrypted vault are verified. Live write flows need separate authorization for new Preview transactions.
6. **M06:** integration and security review (privacy scans, CORS/headers, dependency audit, threat model update).
7. **M07:** submission (demo script, README, video, evidence links).

## Acceptance criteria (proposed)

- The Auditor portal shows all four recorded tenders and 33 events with live verdicts and correct state handling. It reproduces outcomes with the reference evaluator, and its labels distinguish recorded evidence from live data.
- No private field exists in API schemas, Prisma models, logs or `VITE_` variables (automated test).
- The backend cannot change an outcome: on-chain disagreement surfaces as MISMATCH or unavailable, never as a database value.
- Full regression passes (install, typecheck, lint, unit, build, db, integration, e2e, M02/M03 gates), with results recorded in STATUS.md and HANDOFF.md.

## Restrictions (until separately authorized)

No new Midnight or Cardano transactions, no new wallets, no mainnet, no paid resources, no dependency upgrades without demonstrated need, no procurement rule changes, no production deployment, and no commits/merges outside the authorized branch workflow.
