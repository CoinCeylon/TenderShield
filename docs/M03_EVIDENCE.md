# M03 evidence — Cardano audit layer

Recorded 2026-12-08 (Asia/Colombo) on `feature/m03-cardano-audit`, branched from validated develop `f68a8b9`. **The owner authorized conditional competition MVP acceptance on 2026-12-08.** Integration into develop goes through a pull request; its merge SHA and CI results are recorded in the integration report, not predicted here.

## Scope and trust model

Cardano Preprod is an **independent public audit layer**. Midnight Preview remains the only authority for procurement state and outcomes.

Each anchor proves one thing: a SHA-256 digest of a TenderShield public evidence record, derived from finalized and canonical Midnight Preview transactions, was published on Cardano Preprod at or before a given block, by the disposable anchoring wallet.

It does **not**:
- verify Midnight zero-knowledge proofs (EX-01 still stands);
- decide or override outcomes;
- form a trustless bridge;
- make a Midnight record valid.

When Cardano and Midnight disagree, the auditor reports MISMATCH and Midnight wins. PostgreSQL plays no part. No new Midnight transactions were sent. Every anchored event comes from the 60 finalized M02 Preview transactions recorded in [M02_EVIDENCE.md](M02_EVIDENCE.md).

## Result summary

| Item | Result |
| --- | --- |
| Anchors submitted | **33 / 33** approved events, all four M02 scenarios, on the first attempt. No retries, rebroadcasts, expiries or duplicates |
| Auditor verdicts (final, fresh source mode) | **33 VERIFIED**; 0 PENDING_ANCHOR, 0 MISMATCH, 0 UNAVAILABLE, 0 DUPLICATE. Every tender's approved chain is complete (7 / 19 / 3 / 4 events) |
| Outcome recomputation | The bigint reference evaluator agrees with the on-chain outcome for all four contracts |
| Unexpected label-65536 audit anchors at the address | 0; the M01 feasibility anchor `4605cc49…080a` is classified separately; 0 malformed |
| Cardano network | Preprod, network magic 1, Conway era |
| Cardano blocks | 5504580–5504659 |
| Depth at final audit | 86–165 blocks, all ≥ the required k = 10 (provider-observed depth, not absolute finality) |
| Midnight source | Midnight Preview; 60 actions reverified at finalized height 451266, from 602 blocks fetched live (fresh mode, no cache) |
| Fees | 5,975,981 lovelace in total (181,077–181,165 per anchor); transaction sizes 584–586 bytes |
| Wallet balance | 9,999,823,499 → 9,993,847,518 lovelace, exactly the fee total; 2 UTxOs |
| Auditor runs | First run 2026-12-08T10:39:03Z (tip 5504672): 33 VERIFIED, but with the then-unverified block cache. **Final run 2026-12-08T11:11:39Z** (tip 5504745), fresh: 33 VERIFIED. All 33 transaction hashes, blocks and fees match the anchor table below exactly |

Event coverage per scenario:

| Scenario | Contract | Events anchored |
| --- | --- | --- |
| primary (laptops; B awarded at 1650000000 LKR cents) | `4d0f438adad1e6cc627725f54556b6596da82753aa4854d0aa8af2252a2728b6` | CREATED, 4 × BID_COMMITTED, CLOSED, AWARDED (7) |
| withheld (NO_AWARD) | `9fb397728eb773d953c1b56faf9790ad67a7951e2e4cf872afa419195d4d5630` | CREATED, BID_COMMITTED, CLOSED, NO_AWARD (4) |
| capacity (16-supplier tie; index 3 won at 900000000) | `784afaece32d66de4af2ea61a175317e5b3461d2e7f2c1b9917f0446825c1d62` | CREATED, 16 × BID_COMMITTED, CLOSED, AWARDED (19) |
| empty (NO_AWARD) | `dfa752e0613bc6fc703f232f2d5bdcd16aad714e5a271856f46c7e4445bf979a` | CREATED, CLOSED, NO_AWARD (3) |

The public gates ran in this order, each after the previous one passed:
- **A:** primary TENDER_CREATED, independently checked against Koios and confirmed at depth 10;
- **B:** the remaining six primary events;
- **C:** the withheld no-award scenario;
- **D:** the capacity and empty scenarios, with new submissions capped at the remaining 22.

## Anchors

All hashes are full and untruncated. The Midnight source is the transaction carrying the circuit call (or, for TENDER_CREATED, `publish`). Fees are in lovelace.

| # | Scenario | Event | Midnight Preview source tx | Cardano Preprod anchor tx | Block | Fee | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | primary | TENDER_CREATED | `b0088c0c8369f38915f373eacbd08dcb9643e3187067e9d235f6fad8d7bf6c07` | `915216f1869bb0fdabc9954c1ed0ffe4a9c00e00fdcc5b0914943ee80a77ec13` | 5504580 | 181121 | VERIFIED |
| 2 | primary | BID_COMMITTED | `ab75c899c300ab8d78d4dff945b4be74bbed82dfb4382de024f2f4b4b0ad64bd` | `7f0b4651c423354cd1c2bd1be4f9321cfe5607ab7bffbb6053497d6ac6c96747` | 5504593 | 181077 | VERIFIED |
| 3 | primary | BID_COMMITTED | `ceeed7b5d3146ff2510fdf9962df1fae8bac53ead91c2e707b390ec2790ba93d` | `989f5c36f86a5e9925c4f0208fe7f89fc8b48cf6b277caf0e6dbc8026df8cd13` | 5504597 | 181077 | VERIFIED |
| 4 | primary | BID_COMMITTED | `3a54ec443024b372d66219c0467ab40eab10b2e9e64b0000f466ede744c601d9` | `394f3d64032cc2c6b13b1aaa9fb43d3210b200d8ee34693a08c7b287b53bc2ae` | 5504602 | 181077 | VERIFIED |
| 5 | primary | BID_COMMITTED | `903013722f831fd761377fe66fb493cded3de60a2b38cb583b243d5772ad2914` | `d020cd19ddaa139166c9bf5818ea45f95d8b6b53e1502ce72bd02ef3486d9ef0` | 5504604 | 181077 | VERIFIED |
| 6 | primary | TENDER_CLOSED | `4bfce0062ab770fb130de31954af317e7b75e057d12ec4e4ebb352e17529d5dc` | `399326a36ed0df2f39090db7c7d3ab36b08a7f998906413b30b4f24fbdf4d88f` | 5504606 | 181077 | VERIFIED |
| 7 | primary | TENDER_AWARDED | `de12bd1d1a2918407faa968b7065e9f29184119a7e8b1132bb6bfb85417caa92` | `cc91c1233260f67e452f89156b9dad87f609722d5d883154ce5d9d8938a467c6` | 5504607 | 181121 | VERIFIED |
| 8 | capacity | TENDER_CREATED | `185a850e737e42ef6f7c4d1d9dd629c3db2dd2297f32632a3620cb48afef54e8` | `af8f440aed3b26dc06f376632eca634b78e6cfc86b13e5bfa09a9eacdf73a0d6` | 5504620 | 181121 | VERIFIED |
| 9 | capacity | BID_COMMITTED | `62c5766f141958024c770f85774dce5d0189d1c2b365a5a389ad436d5c545e9c` | `8f6c48a2c281418d41f38c1cdd96bcff8ac40a86dc32969aa138783e7c0c445f` | 5504622 | 181077 | VERIFIED |
| 10 | capacity | BID_COMMITTED | `3ea9b804409508f8a9cfcbd0bec1c117989e9658a5dfd3e938a949524355e6c6` | `42088e4f744b9ac05eb5f0bd499210c0a7b9688815902dbd771b8da0f2433e9f` | 5504624 | 181077 | VERIFIED |
| 11 | capacity | BID_COMMITTED | `cf39d090de060f253ba8c3c05f9ca97cde8727b17543618eab3d3f57499aae48` | `175721380c29b6b1535b02151fce921dc957cf349e33058cd77712c5d834ebb1` | 5504625 | 181077 | VERIFIED |
| 12 | capacity | BID_COMMITTED | `71a49b0c2be2016ed97a502eb035f8fc8e5b53e5b3c93eb741abff748d76f462` | `96f12f9216a78543e82b9d4145df703cc50bd3a91c5d1449ff78175962a8dc28` | 5504627 | 181077 | VERIFIED |
| 13 | capacity | BID_COMMITTED | `34f25c1e23cfdacf467243d258e0b042c5d74a04bd23e3e058af379b82f98f96` | `d3d808910918f7284d43b8267d9ad645c955c8b239f8eda3c3e02aa38ace0e87` | 5504630 | 181077 | VERIFIED |
| 14 | capacity | BID_COMMITTED | `6594ce8e8bb35d5d6937af7bd252363b1c9078ba16765fca4be17c4f7465726c` | `a9bd08d2d143ffdb731d2b5db67522e9c9e3d1dd211759ffcaea68e9e6fb7b72` | 5504632 | 181077 | VERIFIED |
| 15 | capacity | BID_COMMITTED | `b8beb4c4bd996474722bee742c68f4116bdcad72c9b64f3cc37121ad9f53aefa` | `113a10e648807105a27b0c35f3fd6308e50d75b6efb7f1ba766230e224a6973a` | 5504633 | 181077 | VERIFIED |
| 16 | capacity | BID_COMMITTED | `e810c2632338a617f649b9cfbaf46e64bfcc6363b6c857502d7a9445f8b73185` | `1086a7d97d1940a9243e4d52290f06cb0a652c96d11dc27ac293ac0da8ef0592` | 5504634 | 181077 | VERIFIED |
| 17 | capacity | BID_COMMITTED | `20a441e66b3c3299afbf9df3f3ca83dce034fe422066672da3a11bc7ac79c189` | `61adc85e59e7680585568adff686ac21f159cb98a990181773e14a6a3d59b994` | 5504635 | 181077 | VERIFIED |
| 18 | capacity | BID_COMMITTED | `8bd47a65e240a1103d1c9fe535e6efc29c243473ff8b3b77dec91fb77ee09907` | `449d55c16315404bc972e05bfff71b0a678d7561bc1539cd2fde8d7341682793` | 5504637 | 181077 | VERIFIED |
| 19 | capacity | BID_COMMITTED | `2397916807781c2b3ba2a9615812e2b4f3a9f1d09079567e121cd52171eb3bb0` | `8e504fe1de3753cdbb4758fcee7fae1aa1100584b5de88f935125b2e2e8b07ea` | 5504641 | 181077 | VERIFIED |
| 20 | capacity | BID_COMMITTED | `1796f34f6d6ad8cb25cbf6fc30b9485c760dfa186941c10ea775878b245f8dde` | `7effe81ac1e6059c09c698ba9b3bb59d90971145c48541aa243a4ee5f740bff4` | 5504643 | 181077 | VERIFIED |
| 21 | capacity | BID_COMMITTED | `dd011b6f916f7be89f1962f57fe3a80d54b98598ca11be0d24d9575ea64d7795` | `7a243b994281f8749e7fdef7b88629c751769e46de4876cc6894392999724292` | 5504645 | 181077 | VERIFIED |
| 22 | capacity | BID_COMMITTED | `85e09bbd3e9ee1cde7c70366b5d435c99256662ed96dfe89b8fc4e951d71fe52` | `9032ba71323971a7c3b387fca9e2be2ff5c28444c26c1d85188c12870e923d30` | 5504647 | 181077 | VERIFIED |
| 23 | capacity | BID_COMMITTED | `b71e2412ff723bfa4ed1f833782344c74d595a1a0af44b1eeacfa5f03ac9a8ae` | `335af617804199e32da7ae899e27ea68ec66f04645d1551cc23d5d9bb8281694` | 5504650 | 181077 | VERIFIED |
| 24 | capacity | BID_COMMITTED | `571ee7e42bcdbcef00d43472475d193e6be4e6fdc87d15ccdba812a32ce944b6` | `3cac5ebc9b6fdfdce073c265ca7127912337e5c71223bad60366d65a217591a9` | 5504652 | 181077 | VERIFIED |
| 25 | capacity | TENDER_CLOSED | `23489d407c67f0a5f09764e7487cd8b36c1f40ab1078c7795c77d6dafa72f2e5` | `dd793fa78860c7b92ce82facc588128ac6d160a66f37deecea4684b6a48bc8ee` | 5504653 | 181077 | VERIFIED |
| 26 | capacity | TENDER_AWARDED | `0bcdc59cb788a9803b4bc6a3c5c3bce524203e024dc74d6a06e5ab18ceb6cb7d` | `363eaecc6b19cd27cd2cb8312eabf09970610b3b2cf053f400f6eb6e3b8d8284` | 5504655 | 181121 | VERIFIED |
| 27 | empty | TENDER_CREATED | `c178c561d031129c6db66e2fb38a705997dc95017b3b557b1d4cbef3d605eb1e` | `aaf7847a6831877b9a9f1f8f40ff8574a9ed1669d5beff758b6ab56572865422` | 5504657 | 181121 | VERIFIED |
| 28 | empty | TENDER_CLOSED | `867b4bd40c41d128ccce8d5819b688e5d28ef68a5411160e382a595db6da1c27` | `9290e178b69ae1b7d31c6a568321634ab0e41a1736acb0b2a7a26d2291eb2960` | 5504658 | 181077 | VERIFIED |
| 29 | empty | TENDER_NO_AWARD | `2c6acab4d13a6823cb5c150aa0d3073af4997de3c5f20286d8d5fdaa25b951aa` | `5779fb3079513015555a5488733f08410342f6863c8daf0c9e99bac1e81b9043` | 5504659 | 181165 | VERIFIED |
| 30 | withheld | TENDER_CREATED | `bdaaaa9a95f74e93930bca854038b766b241e7aed4c629e44076fb81c36410bb` | `eb4a039631f5c4f8b61ccca40ef50122f3dbb4f7034bcd700b618582334b1acb` | 5504608 | 181121 | VERIFIED |
| 31 | withheld | BID_COMMITTED | `681be874617a98d80a18359785a3944916c290a7116cd20af5b946cf585a2336` | `d7904d483f69d362ee5bdcb1c3e0b640056ec75bb66cfbcd5dff2f041f457d62` | 5504610 | 181077 | VERIFIED |
| 32 | withheld | TENDER_CLOSED | `fa55a328fb007828b1ea656856aebd960629a69aacb4710214d3a9ea7dcc82b6` | `6a9688cedc3bb64a92d6b7fab4099aff4c60f4c8474bc0f98aa52031ccd54fae` | 5504612 | 181077 | VERIFIED |
| 33 | withheld | TENDER_NO_AWARD | `472c2027eb28728c945ec286cfbd0d04571c11853e2e67a4705f05efb908745d` | `043cb8e49d3883f1c4ea8df993bfdce98161dbffe4681e8bddd6a4d84bbcdf9d` | 5504615 | 181165 | VERIFIED |

## Audit payload — `TenderShield.audit.v1`

Implemented in `packages/blockchain/cardano/src/audit/schema.ts`.

**Payload rules:**
- Every scalar is a string: lowercase 64-character hex, or a canonical decimal with no leading zeros. No booleans, floats, nulls, local timestamps or truncation.
- Canonical JSON uses sorted keys.
- `exactKeys` rejects missing or extra fields.

**Source of each payload.** Payloads are built only from a source-evidence record produced by the Midnight adapter. The adapter checks, for every action:
- the transaction result is `SUCCESS`;
- the raw transaction bytes re-hash to the indexed hash;
- the block is finalized, and its hash equals the node's canonical hash at that height;
- actions are ordered by block, then transaction position, then action position, so several transactions in one block are handled;
- the action applies a valid transition from the previous action's post-state (pre-state = previous post-state);
- rules and registry are unchanged after sealing;
- nothing follows a terminal phase;
- the operation set matches the locked verifier keys once maintenance authority is revoked.

**Payload fields by event:**

| Event | Midnight operation | Event-specific payload fields |
| --- | --- | --- |
| TENDER_CREATED | `publish` | `rules`, `registryCount`, `deployment`, `revocation` (committee 0, threshold 1, counter), `operationsDigest` |
| BID_COMMITTED | `submit` | `bid {supplier, commitment, index, nextIndex}` |
| TENDER_CLOSED | `evaluate` | `revealedSetDigest`, `slotCount`, `revealedCount`, `outcome` (must equal the reference evaluator) |
| TENDER_AWARDED | `award` | `evaluation`, `revealedSetDigest`, `winner` |
| TENDER_NO_AWARD | `noAward` | `evaluation`, `revealedSetDigest`, `slotCount` |

Every payload also carries `schema`, `event`, `network`, `contract`, `tender`, `rulesDigest` and `source {operation, tx, blockHeight, blockHash}`. There is no BID_REVEALED event. Reveals are covered by `revealedSetDigest`, over every slot's `{index, supplier, commitment, revealed, amountCents}`. An unrevealed slot is recorded as `revealed: "false"` and `amountCents: "0"`, exactly as in public contract state.

**Domain-separated digests:**

| Digest | Domain | Covers |
| --- | --- | --- |
| Record digest | `TenderShield.audit.v1` | The payload |
| `rulesDigest` | `TenderShield.rules.v1` | Rules plus the registry sorted by identity |
| `revealedSetDigest` | `TenderShield.revealed-set.v1` | The slot set |
| `operationsDigest` | `TenderShield.operations.v1` | The operations sorted by name |
| Idempotency key | `TenderShield.anchor-key.v1` | `{event, network, contract, tx}`, so it can be rebuilt from on-chain metadata alone |

**Golden vectors** for every event type are in `packages/blockchain/cardano/evidence/audit-v1-golden.json`, built from the real Preview evidence. On-chain metadata for Gate A was compared field by field against its golden vector: 7 of 7 fields equal.

## Cardano metadata

Label `65536` (CIP-10 private-use range) holds 7 fields: `{app, schema, event, network, contract, tx, digest}`. Every string is ≤ 64 bytes; the longest observed is exactly 64.

Example (primary TENDER_CREATED, as retrieved from Koios):

```json
{"app":"TenderShield","schema":"TenderShield.audit.v1","event":"TENDER_CREATED","network":"midnight-preview","contract":"4d0f438adad1e6cc627725f54556b6596da82753aa4854d0aa8af2252a2728b6","tx":"b0088c0c8369f38915f373eacbd08dcb9643e3187067e9d235f6fad8d7bf6c07","digest":"2c27cefc6be1d7fd7d9e0143e9bc77c6d68bab269447c316f668c51c3b5861ca"}
```

`parseMetadata` is strict. It tells audit-v1 records apart from the M01 `feasibility-execution` format and rejects anything else as malformed.

## Coordinator

Implemented in `coordinator.ts`, `store.ts` and `koios.ts`.

**Store and worker**
- A single worker, held by an exclusive `wx` lock file.
- A file-backed journal in the ignored `wallets/m01-cardano-preprod/audit/` directory (mode 0700). It holds one record per idempotency key: created exclusively, written to a temp file, fsynced, renamed, and the directory fsynced.

**Before signing**
- Network identity is checked first: Preprod, magic 1.
- Anchor history is scanned for an existing anchor with the same key. Exactly one is adopted; more than one fails closed.
- No new transaction is built while another record is SIGNED or SUBMITTED.

**Signed-transaction inspection**, before the record is journaled as SIGNED:
- network id 0;
- TTL;
- size ≤ live `maxTxSize`;
- fee within [live `minFeeA·size + minFeeB`, 2 ADA];
- only lovelace outputs, all to the anchoring address, each ≥ live `coinsPerUtxoSize`-based minimum;
- inputs = outputs + fee;
- metadata deep-equals the built metadata.

**Submission and recovery**
- The SIGNED state is persisted before submission.
- An uncertain submission stays SIGNED with an error, and the run stops until it is reconciled. There is never a blind retry; rebroadcast is opt-in and sends only the identical signed bytes.
- Reconciliation sorts records into four outcomes:
  - INCLUDED: the transaction is found on chain, and is then tracked.
  - Rollback: a previously included transaction has disappeared.
  - EXPIRED: TTL has passed and the inputs are unspent.
  - FAILED: TTL has passed and the inputs were spent elsewhere.
- Tracking re-checks the inclusion block hash at its height to detect rollbacks, then marks the record CONFIRMED at depth ≥ 10.
- Explicit states: PENDING, SIGNED, SUBMITTED, INCLUDED, CONFIRMED, EXPIRED, FAILED. Provider errors surface as `ProviderUnavailable` and are never treated as "not found".

In this run all 33 records went from SUBMITTED to INCLUDED to CONFIRMED, each on its first attempt.

## Auditor

`audit-verify.mjs` with `auditor.ts` is read-only. It:
- re-collects and reverifies the Midnight evidence;
- rebuilds every payload;
- indexes all label-65536 metadata at the anchoring address;
- classifies each event as VERIFIED, PENDING_ANCHOR, MISMATCH, UNAVAILABLE or DUPLICATE;
- reports M01, malformed and unexpected anchors;
- recomputes outcomes with the bigint reference evaluator.

Its report is written to the ignored `tmp/m03/auditor-report.json`.

## Validation

**Final regression** (2026-12-08, final source, local):

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile`, `typecheck`, `lint`, `build` | All exit 0 |
| `pnpm test` | shared 18, web 3, api 6, cardano 36 — all pass |
| Database | `db:up`, `db:migrate` and `db:check` pass |
| API integration | Compiled API, both scenarios (healthy 200 / database down 503), redacted logs, SIGTERM |
| Playwright e2e | 12 / 12 |
| M02 generated-contract checks (`local-tests.mjs`) | 86 / 86 (primary winner B at 1650000000) |
| M02 publication checks | 19 / 19 |
| M02 address gate | Positive passes; spoofed context rejected |
| M02 ledger | 49 checks, 41 genuine proofs, full capacity |
| M01 `verify:ledger` diagnostic | Exits **2**: the altered completed proof is still accepted by WASM `wellFormed`. This is EX-01, **unchanged and unresolved**; it is not cryptographic verification |
| `@tendershield/cardano-feasibility` Vitest | 36 / 36 (29 audit plus 7 anchor). Adds conflicting-replacement, adoption-of-own-attempt, unresolved-anchor and Koios 403/429/5xx/transport/400 cases to the earlier golden-vector, malformed-evidence, tampering, idempotency, metadata, coordinator and auditor tests |
| `audit-source-tests.mjs` | 41 / 41. Adds live state binding, omitted-reveal continuity, cache integrity (truncated, malformed, digest-mismatched, identity-mismatched, stale/noncanonical, never caching noncanonical/unfinalized blocks, cache without finality refused) and source availability (403/429/502 bounded backoff, then `SourceUnavailable`; transport recovery; 400 not retried). Its single live fetch was rerun after the indexer 403 cleared |

The 33 public anchors were made before the review fixes. Those fixes change only the expiry-replacement and adoption paths, which none of the 33 anchors used, and they add source-side checks. The final fresh audit re-validated all public evidence with the final code.

**Privacy and credential scan** (bounded string scanning; **not a formal confidentiality proof**). Scanned:
- all 27 files intended for commit;
- the generated plan, auditor reports, logs and the 33 journal records.

None contains:
- any of the 132 fixture buyer secrets, supplier secrets or nonces;
- the Cardano mnemonic (whole phrase, or 18 or more of its words);
- the Midnight wallet seed or `contract-private.json` values;
- private-key patterns;
- signed transaction CBOR (outside the ignored journal);
- `secret`, `nonce`, `experience` or `warranty` fields;
- the owner's email.

In committed evidence, every slot with `revealed: "false"` carries `amountCents: "0"`.

*Numeric false positive.* A value-equality search for the unrevealed fixture amounts found one match, in `audit-v1-golden.json`. The matching value sits only in slots marked `revealed: "true"` of a *different* tender: it is that supplier's own publicly revealed bid, recorded on Midnight. The fixture inputs simply reuse the same round amount. The unrevealed bids themselves appear only as `amountCents: "0"`, so the match discloses nothing private. The private fixture value is deliberately not repeated here.

**Git exclusion.** Ignored (`wallets/`, `tmp/`) and kept private: the wallet directories (0700), wallet files and journal records (0600), the worker lock, signed CBOR, the block cache, the source snapshot and all temporary evidence.

## Indexer HTTP 403 incident and source-evidence independence

**What was observed.** The Midnight Preview indexer's AWS load balancer (`server: awselb/2.0`) answered HTTP 403 with a generic HTML body. It happened three times:

| When | Circumstances | Effect |
| --- | --- | --- |
| First Gate A attempt | After repeated full block scans at concurrency 8 | Failure came before any Cardano action; the journal stayed empty |
| Source-test snapshot regeneration | During its one live fetch | That check failed |
| First fresh audit during final review | Shortly after a full scan | Failed closed with `SourceUnavailable`; no verdicts were issued and the previous report was left untouched |

Each time, the 403 cleared on its own within minutes. The provider gave no reason. The timing correlates with bursts of requests, but **this is not confirmed rate limiting** and is recorded only as provider unavailability.

**Changes in `audit-source.mjs`:**
- **Bounded retries.** Read-only requests treat 403, 429, 5xx and transport errors as transient. They make at most 6 attempts, with backoff of 2, 4, 8, 16 and 32 s (about 62 s at most per request), and then fail as `SourceUnavailable`. Any other HTTP error fails immediately, with no retry.
- **Pacing.** Requests start at least 300 ms apart (`TS_SOURCE_MIN_INTERVAL_MS`), and scan concurrency dropped from 8 to 3.
- **One shared scan.** A single block scan covers all requested tenders, so there is no per-tender full-chain rescan.
- **Fail-closed auditor.** If the source is unavailable, `audit-verify.mjs` writes `tmp/m03/auditor-unavailable.json`, exits 3 and issues no verdict.

**Verified block cache.** The cache is optional, under the ignored `tmp/m03/indexer-blocks/`, mode 0600 files.
- **What gets written:** a block is cached only if its height is at or below the node's finalized height and its hash equals the node's canonical hash.
- **Entry format:** `TenderShield.indexer-block-cache.v1`, holding height, hash, the SHA-256 of the serialized block, and the block.
- **On every read**, an entry is discarded and refetched if any of these hold:
  - it is unparseable or malformed;
  - its digest does not match;
  - its height or hash is inconsistent;
  - it is no longer finalized or canonical according to the live node.

**Defences that apply with or without the cache.** These stop a modified, incomplete or stale block from producing a false VERIFIED:
1. **Per-action live binding.** Every relevant action is re-fetched live (`transactions(offset:{hash})`). Its result status, raw bytes (re-hashed and decoded), block height and hash, and its **kind, entry point and full post-state** must equal the scanned action.
2. **Canonical and finalized check** of each action's block against the node RPC.
3. **Ordered transition and state-continuity checks:**
   - only `submit` adds exactly one slot and commitment;
   - only `reveal` changes exactly one slot, from unrevealed to revealed;
   - every other operation leaves bid state unchanged;
   - rules and registry stay sealed.

   An omitted (hidden) reveal or submit therefore fails at a later transition.
4. **Chain completeness.** The first action must be the recorded deployment, and the last must be the contract's live latest action.

**Remaining trust.** The indexer is still trusted to list every block's transactions. An action hidden consistently by the provider, in a way that leaves later states consistent, would not be detected. There is no second independent Midnight source.

**Two source modes.**
- `audit-anchor.mjs` uses the verified cache.
- `audit-verify.mjs` is **fresh by default**. It reads every block live and does not use the coordinator's cache or journal. `--cached` opts into the verified cache. The report records `sourceMode` and scan statistics.

This resolves an earlier inconsistency: the first auditor report (10:39Z) was produced with the then-unverified cache.

**Provider trust (Cardano).** Koios is a third-party provider. Depth is as observed through Koios, not absolute finality. No second independent Cardano provider was cross-checked. Koios 403, 429 and 5xx are reported as `ProviderUnavailable` (auditor verdict UNAVAILABLE), never as "not found".

## Final engineering review (2026-12-08)

Every area below was reviewed against M03_HANDOFF.md and the M03 assignment.

| Area | Finding |
| --- | --- |
| Five event schemas, golden vectors, deterministic digests | Correct. All values are strings, `exactKeys` is enforced, digests are domain-separated, and every event type has a golden vector reproduced from chain data |
| Historical transaction and state binding | Strengthened: live post-state binding per action, plus the continuity checks above |
| Several transactions in one block | Correct: ordered by height, then transaction position, then action position (tested) |
| Metadata validation | Correct: strict parser, M01 format distinguished, ≤ 64-byte strings |
| Locking, persistence, idempotency, journal-before-submit | Correct: exclusive lock file, `wx`-created records, fsynced atomic replace, SIGNED persisted before submit (tested) |
| Uncertain submission | Correct: no blind retry; reconciled first; rebroadcast is opt-in and sends only identical bytes |
| Rollback and expiry | **Fixed (hardening).** A replacement for an EXPIRED attempt previously spent *different* inputs, so a resurfaced expired transaction plus the replacement could in principle both be included. Replacements now must spend **exactly the expired attempt's inputs**, a ledger-level conflict, and this is enforced after inspection |
| Duplicate detection | **Fixed (edge case).** An on-chain anchor that was one of the record's own earlier attempts was not adopted. Any single on-chain anchor for the key is now adopted, and a listed but unresolvable one blocks submission |
| Auditor | Correct classification, now with per-tender chain-completeness checks. Exits non-zero unless all events are VERIFIED, outcomes agree, chains are complete, and there are no unexpected or malformed anchors |

Neither fixed path was exercised by the 33 public anchors: each was accepted on its first attempt. Both have new unit tests. No critical security or correctness issue remains open.

**Persistence.** Durable coordination is **file-based only**: one JSON journal per key in the ignored `wallets/m01-cardano-preprod/audit/` directory, plus a lock file. **PostgreSQL is not used by M03.** The only Prisma model is still `AppMetadata`.

This deviates from the proposed architecture, where PostgreSQL holds coordination and public index rows. It was accepted for the competition MVP because the anchoring worker is a single operator CLI. M04 must provide:
- a Prisma `CoordinationStore` with a unique key, transactional updates and a single-worker lock;
- a read-only import of the 33 existing records;
- non-authoritative public index tables.

See [M04_HANDOFF.md](M04_HANDOFF.md).

## Limitations preserved

- **EX-01:** standalone mutated-proof verification still exits 2.
- **EX-02:** the original delayed public rejection reason is unresolved.
- Cardano anchors do not verify Midnight proofs and are not a bridge.
- `cancel` and `advance` are validated locally only (no public scenario uses them). The adapter verifies their transitions, but no anchor exercised them.
- The registry is a manually trusted test registry.
- Suppliers can withhold reveals.
- The encrypted bid vault is **not implemented**; private fixtures are restricted plaintext files.
- The coordinator is an operator CLI with file-based persistence, not a service. PostgreSQL persistence (M04) and the Auditor UI (M05) are not implemented.
- The Midnight indexer is trusted to list block transactions completely (see the independence section above).
- The disposable wallet's mnemonic is in a restricted, ignored local file, unsuitable for production.
- No production security audit has been performed.

## Reproduce (read-only)

```bash
source ~/.nvm/nvm.sh && nvm use
pnpm --filter @tendershield/cardano-feasibility build
node packages/contracts/midnight/src/procurement/audit-source-tests.mjs
node packages/contracts/midnight/src/procurement/audit-verify.mjs
```

`audit-verify.mjs` is fresh by default. Add `--cached` only to reduce indexer load. It exits 0 only when everything verifies, and 3 when the Midnight source is unavailable.

`audit-anchor.mjs plan|preflight` is also non-submitting. `run` submits, and is not needed again: the journal and the on-chain idempotency check stop any duplicate anchor.
