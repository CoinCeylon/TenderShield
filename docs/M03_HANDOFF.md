# M03 engineering handoff — Cardano audit anchoring

> Historical design handoff. M03 was implemented and publicly validated on 2026-12-08 (uncommitted); results are in [M03_EVIDENCE.md](M03_EVIDENCE.md).

Prepared 2026-12-08 during M02 final acceptance. This is design guidance for a separately authorized milestone. It is not implemented functionality. Do not create `feature/m03-cardano-audit` or begin implementation until the owner authorizes M03.

## Starting point and required reading

Start from the validated develop SHA produced by the PR #4 integration and its successful post-merge CI. Record the actual SHA from that run; it is not predicted here. Read, in order:
1. AGENTS.md, STATUS.md and HANDOFF.md;
2. M02_ENGINEERING_CONTRACT.md and M02_EVIDENCE.md (the "M02-C public results" section);
3. M01_EVIDENCE.md (the M01-C Cardano sections) and M01_ACCEPTANCE_EXCEPTIONS.md;
4. `packages/blockchain/cardano/README.md`.

## Role of Cardano

Cardano is an **independent public audit layer**. Midnight remains the only authority for procurement state and outcomes.

A Cardano anchor proves that a digest of a TenderShield public evidence record was published on Cardano Preprod at or before a given block. It does not:
- verify Midnight proofs;
- decide or override an outcome;
- form a trustless bridge;
- make a Midnight record valid.

If Cardano disagrees with Midnight, Midnight wins and the anchor is reported as a mismatch. PostgreSQL stores coordination and public index rows only, never outcomes or private inputs.

## Existing assets to reuse

- **Cardano feasibility package** (`packages/blockchain/cardano`, Mesh 2.0.0 / core-cst 2.0.0, Koios read path):
  - `anchor.ts`: restricted canonical JSON (sorted keys, preserved arrays, safe integers, no BOM or final newline), SHA-256 `digest`, label `65536` metadata builder, 64-byte string validation, `verifyMetadata` and the Preprod network-magic guard.
  - `run.ts`: exclusive flushed journal before submit, and a read-only confirmation mode.
  - Seven integrity tests.
- **Disposable Preprod wallet:** in ignored `wallets/m01-cardano-preprod/` (mode 0700/0600). Funded with 10,000 test ADA by faucet tx `5629c75c69a38f5a2b5946954356bd10ffe2523c04aacfbe4f585522fc45054f`. **Reuse it; do not create a new wallet.**
- **Genuine M01 anchor:** tx `4605cc49cc974f8b2b601ec0a672a90cc7766abfe4a196d5944f2c8835bc080a`, block 5489707, fee 176501 lovelace, label 65536. Retrieved metadata matched the evidence digest `9912a998c19f950412d7808cef92817560820208350ec7f0e10902c831cbe436`. Confirmation was provider-observed depth, not absolute finality.
- **Authoritative Midnight source events:** the four finalized M02 Preview contracts and 60 transactions in M02_EVIDENCE.md, plus `preview-audit.mjs`. That script already re-reads transactions, checks canonical blocks and decodes contract state. **M03 can anchor these existing events without sending any new Midnight transaction.**

## Authoritative Midnight events to anchor

Each event is derived only from a finalized, canonical Midnight transaction and the contract state read at that block height. The mapping below is proposed for owner confirmation:

| Audit event | Midnight source | Count from existing M02 evidence |
| --- | --- | --- |
| `TENDER_CREATED` | `publish` transaction (DRAFT→OPEN), after deployment and maintenance revocation are verified; references the deploy and lock tx hashes | 4 |
| `BID_COMMITTED` | each `submit` transaction; accepted index and public commitment | 21 |
| `TENDER_CLOSED` | the `evaluate` transaction (reveal window closed, outcome stored); includes a digest of the revealed-slot set | 4 |
| `TENDER_AWARDED` | `award` transaction; winner identity, index, amount (public after reveal by the approved amendment) | 2 |
| `TENDER_NO_AWARD` | `noAward` transaction | 2 |

That totals 33 Cardano anchors. At the observed M01 fee of about 0.18 test ADA each, the cost is about 6 test ADA. Reveal transactions are covered through the `TENDER_CLOSED` revealed-set digest; a separate `BID_REVEALED` event is optional and needs owner approval.

## Deterministic audit payload and digest

- **Payload schema `TenderShield.audit.v1`:** one JSON object per event, serialized with the existing restricted canonical form.
  - **Fields:** `schema`, `event`, `network` (`midnight-preview`), `contract` (64 lowercase hex), `tender` (64 hex), `midnightTx` (tx hash), `midnightBlock` (`height`, `hash`), event-specific public fields, and `rulesDigest`.
  - **Event-specific fields:** `commitment` and `index` for bids; `winner`, `index` and `amountCents` for awards; `revealedSetDigest` for close.
  - **`rulesDigest`:** SHA-256 of canonical rules plus registry.
- **Encoding:**
  - Amounts and bigints are canonical decimal strings.
  - Bytes are lowercase hex.
  - Booleans are JSON booleans.
  - **No local wall-clock timestamps** enter the payload: time is the Midnight block height and hash. The payload must be reproducible by any auditor from public chain data alone.
- **Digest:** `SHA-256(canonical(payload))`, domain-separated by the `schema` field. Golden vectors for each event type must be asserted in tests.
- **Cardano metadata (label 65536):** a compact map of `schema` version, `event`, `contract`, `midnightTx` and `digest`.
  - Every string must be 64 UTF-8 bytes or fewer; hex hashes are exactly 64.
  - Do not truncate identifiers. Anything that does not fit goes into the digested payload, not the metadata.
  - Keep the transaction well under the protocol maximum transaction size, and validate fee and min-UTxO against live parameters.

## Coordinator, confirmation tracking and failure recovery

The planned `packages/blockchain/coordinator` is an application-level, replaceable-provider service:

1. **Observe.** Read Midnight finalized transactions from the indexer and cross-check the block hash against the node (`chain_getBlockHash`). Never anchor unfinalized or non-canonical data.
2. **Derive.** Build the payload and digest, and compute the idempotency key = `SHA-256("TenderShield.anchor.v1" | event | contract | midnightTx)`.
3. **Record.** Insert a public row `PENDING` under a unique constraint on the idempotency key. A conflict means it already exists, so stop.
4. **Build and journal.** Build and sign the Cardano tx, decode and inspect its metadata, fee and outputs, then journal the computed tx hash and signed CBOR (flushed) **before** submission. Status becomes `SUBMITTED`.
5. **Track.** Query inclusion and depth through Koios. A second independent provider (for example Blockfrost with a backend-only key) is optional.
   - Record the block, observed depth and observation time. Use `CONFIRMED` only at depth ≥ k; recommend k = 10 for the demo, documented as observed depth, not finality.
   - Re-check the block hash at the recorded height to detect rollbacks; a rollback returns the row to `SUBMITTED`.
6. **Recover.**
   - **Uncertain submission:** query the journaled hash and wallet UTxOs first. Never blind-retry.
   - **Expired tx:** only after TTL expiry plus confirmed absence may a replacement be built, with the same idempotency key and new inputs, recording the superseded hash.
   - **Provider outage:** status `UNAVAILABLE`/stale; never report it as verified.
   - **Permanent failure:** `FAILED`, retaining all journals.
7. **Prevent duplicates.**
   - The unique DB key, the journal and a pre-submit scan of the anchoring address's label-65536 history for the same idempotency key/digest each block a second anchor.
   - If a duplicate ever lands, report both and treat the earliest as canonical. Do not hide the duplicate.

**Partial states:** if Midnight finalized but Cardano did not, show `PENDING_ANCHOR` or `PARTIALLY_ANCHORED` per tender, never "fully verified".

## Cross-chain evidence verification (auditor path)

An auditor tool and API must recompute everything from public data:
1. Read the Midnight tx and contract state at its block, and confirm the canonical block hash.
2. Rebuild the payload and digest.
3. Fetch the Cardano tx metadata and compare the digest and fields.
4. Check the observed depth.
5. Report the result per event: `VERIFIED`, `PENDING_ANCHOR`, `MISMATCH`, `UNAVAILABLE` or `DUPLICATE`.

The tool also re-runs `evaluateReference` on the revealed slots to show that the winner follows the published rules. A matching anchor shows the record existed and has not changed since anchoring. It does not prove Midnight proof validity (EX-01).

## Privacy boundaries

Payloads and metadata contain only data that is already public on Midnight: identities (hashes), commitments, indices, revealed amounts, outcomes and transaction/block identifiers. They never contain:
- identity secrets, nonces, unrevealed amounts or exact experience/warranty claims;
- wallet keys or provider credentials.

The Cardano signing key is a backend secret. It stays in restricted local storage or server environment, never in `VITE_` variables, the database, logs, URLs or commits. Add a test that scans every produced payload and metadata object against the restricted fixture secrets.

## M03 acceptance criteria

1. Golden-vector, canonicalization and metadata-limit tests for every event type. A deterministic re-derivation gives the identical digest.
2. Idempotency key uniqueness, journal-before-submit, uncertain-submission handling, rollback re-check and duplicate-prevention tests (local and mocked provider).
3. Genuine Preprod anchors for at least the primary laptop tender's full event chain (`TENDER_CREATED`, 4× `BID_COMMITTED`, `TENDER_CLOSED`, `TENDER_AWARDED`) and one `TENDER_NO_AWARD`, using the existing wallet and existing M02 Midnight events.
   - Each anchor is independently retrieved, its digest matched, and its depth recorded.
   - Anchoring all 33 events is recommended if test-ADA and time allow.
4. The auditor verification tool reports `VERIFIED` for the anchored events and shows `PENDING_ANCHOR`/`MISMATCH` correctly for deliberately unanchored or altered local fixtures. Altered fixtures are never submitted to the network.
5. Privacy scan: zero private-value matches in payloads, metadata and coordinator logs.
6. All regression commands pass. Evidence is recorded with real hashes in a new M03 evidence document. EX-01/EX-02 and Cardano provider-trust limitations stay explicit.

## Restrictions

- Preprod and Preview only: no mainnet, no new wallets, no purchase of ADA.
- No repeat of successful anchors and no new Midnight transactions unless a gap requires them, with separate justification.
- No dependency upgrade without demonstrated necessity.
- No backend-authoritative outcome.
- Do not describe anchoring as bridge or proof verification.

## Recommended next assignment

Authorize M03 on `feature/m03-cardano-audit`, created from the integrated develop SHA, with this scope:
- audit payload and coordinator modules;
- genuine Preprod anchors of the existing M02 primary and no-award events;
- a read-only auditor verification command.

**Schedule:** the competition deadline is 2026-12-14 12:00 (Asia/Colombo). Consider a time-boxed M03 (about 1.5 days), then a combined M04/M05 slice:
- a public read API over finalized Midnight/Cardano evidence;
- an Auditor portal showing the four M02 tenders, their bids, outcomes and anchor status.

Buyer and supplier flows can follow if time allows. That order gives judges a verifiable demonstration built on evidence that already exists.
