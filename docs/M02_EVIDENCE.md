# M02 procurement contract implementation evidence

Observed 2026-12-07 (Asia/Colombo). Starting checkpoint: `4fca8c0c96145d6bb7b922e9edf1214e7b67fb79`, validated develop after PR #3. Foundation CI [47744892725](https://github.com/CoinCeylon/TenderShield/actions/runs/47744892725) was independently read as completed/success for that exact SHA before work. Official origin, clean develop, origin/develop equality and unchanged main were verified. Created `feature/m02-procurement-contract` from that checkpoint. No stage/commit/push/PR, new wallet or public transaction is authorized or performed.

## Scope, pins and authoritative address gate

This implements approved M02-A/B local contract functionality; it does not establish M02 public-network acceptance. Historical M01 source/evidence, application/database code, approved architecture, dependency manifests/lockfile and CI are unchanged. Node 22.23.5, pnpm 10.34.9, TypeScript 5.9.3, compiler 0.36.1 (7fa3a117c), language 0.28.0, Compact runtime 0.21.0, Midnight.js 5.0.1, ledger-v9 1.0.2, onchain-runtime-v4 4.0.2, Wallet SDK 2.0.1 and proof server 9.0.2 retained.

Official [private-contract guide](https://docs.midnight.network/guides/build-a-private-smart-contract) documents `kernel.self().bytes` for address-bound derivation. The pinned compiler accepted it in isolated address-gate.compact. Generated capture declarations have no address input/witness; generated JavaScript reads the ledger query context. Genuine local proof/ledger control wrote the deployed local address. Building with a substituted off-chain context address and applying to the real local address rejected with an expected/actual address read mismatch. This demonstrates authoritative address binding in the pinned local ledger, not public consensus or independent proof verification. EX-01 remains applicable. No unchecked caller-provided address is substituted in state-changing procurement circuits.

## Contract implementation

`packages/contracts/midnight/src/procurement/procurement.compact` implements one tender per contract. Sealed rules and registry are assigned only in the constructor. Registry holds identity, test organization identifier, experience/warranty ceilings and public test-attestation reference/digest. Constructor checks nonzero buyer/tender/budget, ordered deadlines, capacity <=16, nonempty enrolled identity/organization/attestation and duplicate identity/organization rejection; generated type descriptors enforce Uint and Bytes ranges. Inactive vector padding is not enrolled. A zero-entry registry is valid and leads to a no-award flow.

Circuits: **publish, cancel, advance, submit, reveal, evaluate, award, noAward**. Pure helpers: identity and encodeCommitment. No setters, replacement, arbitrary commitment input, arbitrary winner argument or administrative override exists. Buyer secret possession is required for publication, draft cancellation and award. Enrolled supplier secret possession controls submission and reveal. Permissionless advancement/evaluation/noAward enforce their state and time conditions. Wallet/fee-payer identity is not authorization.

The accepted-order structure is a bounded Map<Uint<8>, Slot> with only contiguous indices 0..15 written by submit; evaluate explicitly scans all 16 constant positions. It implements the approved fixed-capacity slots, not an unbounded search or caller-selected subset. Reveals preserve indices. An explicit winnerPresent flag and strict lower-price updates while scanning ascending indices enforce original accepted-index tie breaking. One EVALUATED transition prevents repeat evaluation. AWARDED, NO_AWARD and CANCELLED reject all state-changing calls.

State/time: DRAFT publication before S; draft-only cancellation; OPEN submission t<S; reveal S<=t<R with atomic OPEN→REVEAL when needed; permissionless advance t>=S; evaluation t>=R from OPEN or REVEAL; buyer acknowledgment only of existing computed winner; permissionless NO_AWARD only when none exists. Buyer inactivity preserves EVALUATED. No reopening, extension, registry changes, cancellation after opening or bid replacement.

## V2 encoding and private input boundaries

Supported `persistentCommit<BidV2>` uses generated Compact encoding. Ordered fields: padded TenderShield.bid.v2 Bytes32; version Uint16=2; padded midnight-preview Bytes32; kernel.self address Bytes32; immutable tender Bytes32; secret-derived supplier Bytes32; amount Uint64; experience Uint16; warranty Uint16. Nonce is independent random Bytes32. Identity is supported persistentHash over padded TenderShield.identity.v1 and independent random Bytes32 secret.

Local client helpers newApplicationSecret/newPrivateBid use Web Crypto CSPRNG, fresh openings, defensive secret copies and integer/width checks. JSON cents parsing rejects noncanonical values. No helper performs networking/logging/persistence. Amount must be positive and <=budget (Uint64); contract checks bounds at submission and reveal. Eligibility is checked at reveal against minima and approved ceilings, allowing the primary ineligible supplier's commitment but no accepted eligible reveal.

Fixed public test vector: zero-padded standard domain/network, version 2, address bytes all 0x01, tender all 0x02, supplier all 0x03, amount 1650000000, experience 4, warranty 2, nonce all 0x04. Generated digest:

`b086145f64299d9d1488d00c450da1fc7761f0566996225b15000b462b47bee9`

Golden digest is asserted in tests. Changes to every struct field and nonce alter the commitment. Actual state-changing submit outputs agree with independently invoked generated encoding; altered openings and cross-address reveal fail. Pure helper arguments are not a state-changing bypass. Historical v1 is unchanged.

Before reveal, slots expose only identity, zero amount placeholder and false revealed flag; commitments and indices are public. Accepted reveal exposes valid amount/status immediately, per approved amendment, retaining exact private claims as witnesses. Every local proved transaction was scanned in memory for raw/hex identity secrets and opening nonces; no tested encoding appeared. This bounded inspection is not a formal confidentiality guarantee. Private inputs/preimages stay in memory and the loopback prover; no PostgreSQL/backend/log/telemetry/URL path receives them.

## Demonstrations and test layers

Primary scenario remains exactly Procurement of 100 laptops, budget **2000000000 LKR cents**, experience minimum 3 and warranty minimum 2. A: 1800000000 / 5 / 3; B: 1650000000 / 4 / 2; C: 1550000000 / 1 / 1; D: 1720000000 / 6 / 3. Generated contract execution selects **B at 1650000000 cents = LKR 16,500,000**. C's reveal is rejected as ineligible. Separate equal-price cases reverse submission order and reveal order; earliest accepted index wins. Primary data is not modified for tie testing.

- **86 generated Compact local checks**: constructor invariants/ranges/capacity, duplicate identity/organization, buyer/supplier authority, invalid state transitions, all terminal restrictions, deadlines around S/R, changed openings, unsubmitted/copied identity, cross-address reveal, eligibility minima/ceilings, duplicates, original ordering, zero bids/zero reveals, complete sixteen-slot flow, max Uint64, ties and reference agreement.
- **49 local reference-ledger checks with 41 genuine circuit proofs**: deployed local contract, all eight operation kinds, all sixteen submissions/reveals, prepared submission applied S/S+1 rejected, reveal before S/at R/after R rejected, evaluation before R rejected and R/R+1 accepted, stale accepted-index read rejected/rebuild succeeds, full-capacity award and no-award alternatives. This benchmark uses a separate sixteen-supplier dataset, not a replacement of the primary four-supplier demonstration.
- **19 client publication/preparation checks**: exact draft/registry/artifacts, mutable authority refusal, wrong configuration/key/extra operation/threshold rejection, early-open refusal, unsigned revocation preparation and synthetic read-provider network/finality/canonicality/contract/status/missing-state negatives. Synthetic provider observations test control flow only, not actual public confirmation.
- Shared bigint reference evaluator and client input tests cover minimum/tie/no-winner/full-capacity/invalid ordering/ranges/canonical cents/fresh-opening and defensive-copy behavior. Reference results are checked against Compact state; backend selection is not authoritative.

Local ledger fee balancing is disabled; no wallet funding or public validity is inferred. EX-01 remains failed standalone proof verification; EX-02 remains unresolved original public rejection attribution. Local injected times test ledger predicates, not exact public UTC inclusion.

## Compilation and performance

Actual eight-circuit compile/key generation: **8,537 ms** in the script; external wall measurement **9.05 s**, user CPU 13.00 s, system CPU 0.81 s; maximum resident set **390086656 bytes**. Compiler archive checksum verified. Initial sandbox run could not fetch a public parameter; rerun with required access succeeded. One disclosure-check correction explicitly disclosed the public constructor registry count. No requirement was relaxed.

| Operation | Construction ms | Proof ms | Serialized proof bytes |
| --- | ---: | ---: | ---: |
| Publish | 30 | 1215 | 5420 |
| Submit | 43 | 2209 | 5420 |
| Advance | 18 | 1350 | 3852 |
| Reveal | 35 | 2857 | 5420 |
| Evaluate all 16 revealed slots | 132 | 588 | 3852 |
| Award | 20 | 1282 | 5420 |
| Evaluate zero bids | 48 | 501 | 3852 |
| NO_AWARD | 20 | 139 | 3852 |
| Evaluate 16 unrevealed slots | 77 | 502 | 3852 |

Full evaluation transaction serialized size: 7066 bytes in the unfunded local fixture. Evaluation prover key: 3562173 bytes; verifier key: 1353 bytes; binary ZKIR: 20459 bytes. Publish/award proof keys are about 11.28 MB; submit/reveal about 22.55 MB. Every artifact's actual size/hash is in ignored tmp/m02/compile-procurement.json. Node harness maxRSS was 381200 KiB; one proof-server observation during proving was 682.7 MiB with a 7.748 GiB Docker limit. That is a point sample, not measured peak. Timings are single local runs with cache/hardware effects, not network fee/latency guarantees. Full 16-slot proving is practical in this measured environment; no capacity reduction or architecture fallback was needed.

Harness corrections: normalize byte representations for public config comparisons; bridge Compact-runtime and ledger ChargedState through supported serialization; align PreTranscript construction block time with injected fixture time before adding calls. Earlier harness errors are not counted as security negatives. Successful final controls use consistent contexts and preserve deadline checks.

## Deployment and publication preparation

publication.mjs constructs the pinned SDK CompiledContract deployment request and an **unsigned** authority-revocation update after exact draft validation. It neither creates a wallet nor signs/submits. Expected operations compare complete serialized operation bytes and exact operation set, not only operation names. Any legitimate SDK metadata difference must be reviewed against actual deployment artifacts, not ignored.

Read-only verifyPublication checks Preview identity, successful revocation transaction for the target address, canonical block hash, finalized height, actual empty-committee/threshold-one replacement, historical locked draft and current exact configuration/registry/keys. It returns a public evidence receipt. The receipt is a client gate, not an on-chain authorization token. Functions are locally tested; actual procurement public deployment/maintenance integration is pending, not claimed complete. No contract-level maintenance self-verification is claimed.

## Private-state interface and encrypted-storage requirements

Shared PrivateBidV2/PrivateBidContext/EncryptedBidStore define the client-only boundary. Storage implementation is deliberately not presented as complete. Required approach: authenticated AES-256-GCM encryption in the user environment, independent random 96-bit IV per encryption, authenticated version/network/contract/tender/supplier context as AAD, schema/size/range validation after decryption, and authentication failure before using any plaintext. Generate an independent 256-bit storage key; never derive it from a public identifier or bid nonce. Store no plaintext key beside ciphertext. A passphrase-protected backup must use a reviewed salted password KDF with recorded parameters to wrap the storage key, authenticate the entire versioned envelope/context, and reject wrong passwords, altered ciphertext/tags/AAD, context swaps and unsupported versions. Atomic local writes and encrypted backup round-trip/tamper tests are required before secure functional-application claims. No server recovery/key escrow is introduced. Application secret loss/backup loss remains a liveness risk.

This assignment defines interfaces/approach; it does not implement browser portals, persistent encrypted vaults or production authentication. Restricted plaintext M01 wallet/fixture storage is preserved only as historical disposable infrastructure.

## Subsequent public-network validation plan (not executed)

After explicit authorization, use the existing disposable Preview wallet and free resources. Recheck network/pins/funding, compile hash manifest and timing margins; generate fresh application secrets/nonces locally without new wallets. Prepare approved public registry/configuration and deploy DRAFT with journal-before-submit. Confirm canonical finalized deployment and compare all rules/registry/operations. Prepare/sign/revoke through the existing Ledger 9 provider harness, journal before submission, independently confirm authority and artifacts, then run the fail-closed official-client publication gate.

Only after that verification publish and run the exact primary scenario, independent tie case and agreed capacity scenario. Confirm each transaction/status/canonical block and state independently; record real fees/proof sizes, public outputs and private-encoding inspection. Capture detailed sanitized errors and positive controls for actual contract deadline experiments; never label generic provider failures consensus negatives or blindly retry uncertain transactions. No Cardano execution/M03 coordinator expansion is included. Preserve all old M01 contracts/journals. Obtain explicit review for any actual SDK artifact/context incompatibility; no unchecked address or backend winner fallback.

M02 acceptance remains pending genuine public-network validation and architect review. No critical architecture blocker was found in local address binding or full-capacity proving. Remaining limitations: EX-01/EX-02, manual enrollment/credentials/Sybil trust, selective withholding, buyer acknowledgment, approximate time, local prover/private-storage trust, client publication gate, provider availability and immutable-contract migration constraints.

## Regression commands and final review

All commands passed on the final shared implementation: `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, `pnpm db:check`, `pnpm test:integration`, `pnpm test:e2e`. Unit totals: shared 18 (six new procurement/client tests), Cardano 7, API 6, web 3 = **34**; browser **12**. Database query/migrated schema and compiled API healthy/unavailable/redacted-log/shutdown scenarios succeeded. Contract scripts are separate diagnostics and are not silently counted in Vitest totals.

Original M01 arithmetic proving succeeded, security-local again reported 24 successful / 2 blocked cases, security-ledger five controls and maintenance three controls succeeded. Unmodified verify:ledger again exits **2** on the known mutated-proof failure; it is not relabeled passed. No public confirmation/transaction refresh was required. Existing upstream non-blocking dependency/build warnings remain; no dependency, lockfile or CI change was introduced.

Reproduce M02 using the procurement README commands. Sanitized measurements/results live in ignored tmp/m02; real generated keys/ZKIR/runtime output live in ignored generated/procurement and generated/address-gate. Tests retain no new private fixture files. Preliminary exact existing wallet/fixture secret and credential scan, ignored artifact checks, whitespace and final Git review are performed before the final report. This is not a comprehensive security audit.

Expected prospective files: scripts/m02-compile.mjs; packages/shared/src/index.ts, procurement.ts, procurement.test.ts; procurement directory README.md, address-gate.compact, address-gate.mjs, procurement.compact, fixtures.mjs, local-tests.mjs, ledger-tests.mjs, publication.mjs, publication-tests.mjs; docs/M02_EVIDENCE.md, STATUS.md, HANDOFF.md. Historical M01 evidence and approved M02 specification remain unchanged. No stage, commit, push, PR or branch deletion; current feature HEAD stays at the starting develop checkpoint. Main and previous milestone branches are preserved.

## M02-C authorized public validation — completed 2026-12-07, independently audited 2026-12-08

The preparation record below (written before execution) is preserved; results follow in "M02-C public results".

The owner subsequently authorized reviewed Preview deployment/transactions with the existing disposable wallet; the earlier no-public-transaction statements describe M02-A/B. No Git checkpoint or later milestone is authorized. All six preflight commands passed again: compilation, shared build, 86 generated checks, 19 publication checks, authoritative address positive/spoof negative, and 49 ledger checks/41 genuine proofs.

The [current official matrix](https://docs.midnight.network/relnotes/support-matrix) moved its latest tested client stack to toolchain 0.37.0 / Midnight.js 6 on December 4, while stating that the networks did not change. It also documents the Ledger 9 fixes in our retained 0.36.1 / runtime 0.21.0 / Midnight.js 5.0.1 / ledger-v9 1.0.2 / Wallet SDK 2.0.1 / proof-server 9.0.2 combination. Earlier versions are not currently guaranteed/supported by that matrix. No dependency migration is made; actual compatibility must be evidenced by this experiment, not by presenting old pins as the latest supported set.

Existing wallet synchronization independently observed 5000000000 STAR (5000 tNIGHT) and 16518775421494637452 spendable DUST specks. These are observations, not a guaranteed future balance or fee estimate. The primary scenario has 30 minutes from preparation to S and another 20 minutes to R; subsequent scenarios use the same durations with separately recorded absolute times. Contract deadlines are immutable.

Planned public acceptance: primary B wins 1650000000 cents while C cannot produce an eligible reveal; separate full 16-supplier case has equal lowest 900000000-cent bids at accepted indices 3 and 9 and reverse reveal order (index 3 must win); empty and one-withheld cases reach NO_AWARD. Verify each real transaction against canonical finalized node blocks and historical indexer state. Client controls against retrieved state remain explicitly distinguished from public rejection. Exact-second boundary negatives remain local-ledger evidence unless an actual node result establishes more.

New harnesses are scoped to the existing ignored disposable wallet, use journal-before-submit and refuse replay, verify exact deployment/locked operation bytes and run the independent publication gate. Temporary test application secrets/nonces use restricted plaintext fixture files, not an implemented encrypted vault. No private values are exported to tracked evidence.

## M02-C public results

All four scenarios executed on Midnight Preview on 2026-12-07 between 10:19 and 11:20 UTC using the existing disposable wallet. No new wallet was created, no Cardano transaction was sent, and no transaction was retried after an uncertain result. Every operation exited successfully through the scheduled runner; transient RPC WebSocket closures appear in the raw logs but did not affect any submitted transaction.

**60 public transactions, all `SucceedEntirely`.** On 2026-12-08T09:02:46Z the read-only `preview-audit.mjs` independently re-fetched every journaled transaction and cross-checked it against the node at finalized height **450012**. For each one it confirmed: status, transaction hash, block membership in the canonical finalized chain, and historical contract phase/nextIndex at that block. It then read the current state of each contract and confirmed:
- maintenance authority is revoked (zero members, threshold one),
- deployed operations match the locked compiled verifier keys byte for byte,
- the on-chain deadlines, registry count and buyer identity match the prepared inputs,
- the on-chain outcome matches the shared bigint `evaluateReference`.

Every transaction body and final contract state was scanned for the scenario identity secrets and opening nonces: **0 matches**. This is bounded inspection, not a formal confidentiality proof. The audit uses indexer data checked against node canonical block hashes; it is not standalone cryptographic proof verification (EX-01 still applies). Sanitized output is in ignored `tmp/m02-c/public-audit.json`; per-operation logs are in ignored `tmp/m02-c/`.

| Scenario | Contract address | Deadlines S / R (UTC) | Final state |
| --- | --- | --- | --- |
| Primary laptops A–D | `4d0f438adad1e6cc627725f54556b6596da82753aa4854d0aa8af2252a2728b6` | 10:49:25 / 11:09:25 | **AWARDED** to B, index 1, **1650000000 cents (LKR 16,500,000)**. C (index 2) committed but never revealed; A, B and D revealed |
| 16-supplier capacity and tie | `784afaece32d66de4af2ea61a175317e5b3461d2e7f2c1b9917f0446825c1d62` | 10:52:22 / 11:12:22 | **AWARDED** to index 3 at 900000000 cents. Index 9 has the same amount; reveals ran in reverse order (p→a), and the earlier accepted index won |
| Empty | `dfa752e0613bc6fc703f232f2d5bdcd16aad714e5a271856f46c7e4445bf979a` | 10:55:55 / 11:15:55 | **NO_AWARD**, zero submissions |
| Withheld | `9fb397728eb773d953c1b56faf9790ad67a7951e2e4cf872afa419195d4d5630` | 10:57:46 / 11:17:46 | **NO_AWARD**, one commitment never revealed |

Key transaction hashes (all finalized and canonical):

| Scenario | Deploy | Lock (revoke authority) | Publish | Evaluate | Award / NO_AWARD |
| --- | --- | --- | --- | --- | --- |
| Primary | `bfcf4f8bf64ce7426c93eec007041ef58af0ec2a8f3fa2d0e9a8b2b2c24a2f78` (436400) | `67c22f33604eed2159e522d0cc5066b732af8240bbad0be832e872184db37aa0` (436417) | `b0088c0c8369f38915f373eacbd08dcb9643e3187067e9d235f6fad8d7bf6c07` (436424) | `4bfce0062ab770fb130de31954af317e7b75e057d12ec4e4ebb352e17529d5dc` (436912) | `de12bd1d1a2918407faa968b7065e9f29184119a7e8b1132bb6bfb85417caa92` (436922) |
| Capacity | `7a7faef70492374a2b22314bfc5aee5481e0d63a6b3a28030be3d46d3a7d8c2b` (436430) | `b245779f629d4fc6d48ace8a685f1add7bcec065eb0a95f472046cfcd7e62c28` (436436) | `185a850e737e42ef6f7c4d1d9dd629c3db2dd2297f32632a3620cb48afef54e8` (436443) | `23489d407c67f0a5f09764e7487cd8b36c1f40ab1078c7795c77d6dafa72f2e5` (436940) | `0bcdc59cb788a9803b4bc6a3c5c3bce524203e024dc74d6a06e5ab18ceb6cb7d` (436950) |
| Empty | `cf774185ad8ac269c98a0dfd2e15b685844382205fc4a1baed80e500e249097f` (436465) | `912c91b89a8fe05e39618454e3d174a111d63903cd76fc863d59cc4cf26469e9` (436471) | `c178c561d031129c6db66e2fb38a705997dc95017b3b557b1d4cbef3d605eb1e` (436478) | `867b4bd40c41d128ccce8d5819b688e5d28ef68a5411160e382a595db6da1c27` (436976) | `2c6acab4d13a6823cb5c150aa0d3073af4997de3c5f20286d8d5fdaa25b951aa` (436987) |
| Withheld | `da44127de8a264fa91ad967d48d7833f0b302c956f5aa6460a0dbeab0ac3f2dc` (436484) | `6285166c7cd9001128111dc32f3a2906cac79222a2a803da570fa27124273d46` (436490) | `bdaaaa9a95f74e93930bca854038b766b241e7aed4c629e44076fb81c36410bb` (436497) | `fa55a328fb007828b1ea656856aebd960629a69aacb4710214d3a9ea7dcc82b6` (436994) | `472c2027eb28728c945ec286cfbd0d04571c11853e2e67a4705f05efb908745d` (437001) |

Block heights in parentheses. Primary bids: submit A–D at heights 436504–436524; reveal A/B/D at 436709–436722. Capacity: 16 submits at 436531–436640 and 16 reveals at 436738–436837. Withheld: one submit at 436647. The full per-transaction list (hash, block hash, height, sizes, proof timings) is in `tmp/m02-c/public-audit.json`.

Transaction mix: 4 deploy, 4 lock, 4 publish, 21 submit, 19 reveal, 4 evaluate, 2 award, 2 noAward. No public `advance` was needed: the first accepted reveal performs the atomic OPEN→REVEAL change, and the empty/withheld scenarios evaluated directly from OPEN after R, as specified.

Measured on the public run (single runs, not guarantees):

| Operation | Proof ms | Proof bytes | Transaction bytes |
| --- | ---: | ---: | ---: |
| Deploy | 11–14 (construction only) | — | 19093–22155 |
| Lock (maintenance revocation) | — | — | 3593–3595 |
| Publish | 1153–1331 | 5420 | 9296–9297 |
| Submit | 2196–2804 | 5420 | 9762–9816 |
| Reveal | 2178–2631 | 5420 | 9987–10061 |
| Evaluate (0–16 slots) | 559–622 | 3852 | 8175–9988 |
| Award | 1229–1358 | 5420 | 9245 |
| NO_AWARD | 145–162 | 3852 | 7552 |

Wall time from wallet sync to confirmed observation was about 22–65 s per operation. Wallet DUST deltas include sync effects and are not recorded as fees.

### Read-only controls against retrieved public state

`preview-controls.mjs` ran generated Compact client logic against each contract's actual public state at each stage, with no wallet, proving or submission. Every expected negative was rejected and every expected positive passed:

- **Open:** pre-reveal slots hide amounts and the on-chain commitments match the exact address-bound v2 encoding (passed). Duplicate submission, early reveal, unenrolled identity, unauthorized buyer and early evaluation were rejected.
- **Reveal window:** the ineligible lower-priced supplier C was rejected (primary). Late submission, altered opening, cross-contract replay context and evaluation before R were rejected.
- **After reveals:** duplicate reveal was rejected; an accepted reveal publicly discloses its amount, per the approved amendment (passed).
- **After R:** reveal at the observed time after R was rejected.
- **Evaluated:** unauthorized award, noAward when a winner exists, and award without a winner were rejected.
- **Terminal (AWARDED / NO_AWARD):** all eight circuits were rejected in all four scenarios.

These are client/local-context results over real retrieved state, **not** public-node rejections. No invalid transaction was submitted to the network, so the exact-second deadline negatives remain local-ledger evidence (49 ledger checks). EX-02's original public rejection attribution is unchanged.

### M02 conclusion and remaining limitations

The approved M02 contract now has genuine public-network execution for every state-changing circuit except `cancel` and `advance`, which are covered by local ledger tests. The primary demonstration produced the expected on-chain winner. M02 acceptance still needs owner/architect review. The limitations below remain:
- EX-01 and EX-02 still apply.
- Supplier enrollment and credentials are manual test registry entries.
- Suppliers can withhold a reveal; buyer acknowledgment is required to award.
- Deadlines rely on approximate ledger time.
- The local prover is trusted, and private test inputs are restricted plaintext fixtures, not an encrypted vault.
- Publication is a client-side gate, and immutable contracts cannot be migrated.
- The tested pins are older than the December 4 support matrix.

Additional files from M02-C: `procurement/preview.mjs`, `preview-controls.mjs` and `preview-audit.mjs`. The work was committed as `f2c3534` (implementation) and `45bdf47` (evidence) on `feature/m02-procurement-contract` and submitted as PR #4. Cardano audit anchoring (M03), backend APIs, portals and wallet UI are not started.

## M02 final review and conditional acceptance — 2026-12-08

The owner authorized final conditional competition MVP acceptance and integration of M02, subject to review and CI gates. The final review compared the contract with M02_ENGINEERING_CONTRACT.md and found no critical correctness, privacy or security defect. All eight state-changing circuits match the approved actors, state and time conditions. Pure helpers are not deployed operations: the deployed operation set equals the eight locked verifier keys. A scan of every committed file found none of the 132 scenario private values or the wallet seed. Non-blocking gaps are preserved as limitations, not fixed in this closeout:
- enrollment challenge signing is not implemented;
- the encrypted vault and backup are interface-only;
- `cancel` and `advance` are tested locally only;
- the negatives are not public-node rejections.

EX-01 and EX-02 are unchanged.
