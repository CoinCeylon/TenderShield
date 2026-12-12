# M06-C plan — end-to-end dual-chain integration of the M06-B3 tender

Prepared 2026-12-10 after the architect accepted M06-B3 ([M06_EVIDENCE.md](M06_EVIDENCE.md) §20). **Step 1 (C1–C3) and Step 2 (commit, push, CI) were accepted on 2026-12-10 (§8.1); the Step 3 registration dry run was accepted ([M06_EVIDENCE.md](M06_EVIDENCE.md) §21.10); Step 4 made and validated the recovery backup and halted before registration (accepted, §21.11); Step 4A added the registration evidence pin (§21.12) and Step 4B committed it (`65f81de`); Step 4C registered the M06-B3 tender with the pinned command and was accepted (§21.14); Step 5 produced the reviewed anchor plan and one locally signed, unsubmitted preflight transaction (§21.15). Step 5 and Step 5A (anchor-plan pin and LIVE transaction safety) were accepted, and Step 5B reviewed, corrected, committed and pushed them (§21.16–§21.17). Step 6 anchored the four M06-B3 events on Cardano Preprod (4 transactions, 724,396 lovelace, all confirmed; §21.18; accepted). Step 7 imported the coordination records, stopped once on a Midnight source outage (§21.19), and completed after one controlled retry with 37 / 37 VERIFIED (§21.20; accepted). Step 7A implemented the five pre-release frontend corrections (§21.21; accepted). Step 8A (review, commits, push, PR into develop) is authorized (§21.22); merge (8B) and release (8C) are not.** No Midnight or Cardano transaction was submitted and no index record was changed while preparing it (the only index change since is the Step 4C registration). The only network access was read-only.

## 1. Goal

Carry the accepted M06-B3 tender through the existing pipelines, so that the same public application shows one live, synthetic tender end to end:
- Midnight Preview decides the outcome (done in M06-B3).
- The **M03** operator flow anchors its audit events on Cardano Preprod.
- The **M04** public index registers it and reconciles it with both chains.
- The portals show it as **live** evidence, separate from the four recorded 2026-12-07 tenders.

No new infrastructure, no new wallets, no contract change and no change to the procurement rules.

| Item | Value |
| --- | --- |
| Contract | `b16b5e1665643a3a47a24191a6bd522d386ba2a17ec4f068ce7436a1713f7612` (Midnight Preview) |
| Deploy transaction | `de3cfc8b2783dbe7d1d853fe173a1e37f7739eb6e012a1cd0ef15a06218c9a73` (block 476774) |
| Final transaction | award `20d8348ce11a74e048074441520d05d0de8793681f6ccc37852283c00d7973cc` (block 478318), phase 4 AWARDED |
| Public claims | `packages/contracts/midnight/evidence/m06b3-lifecycle.json` |
| Not in scope | the M06-B2 contract `e1e21db0…cd47`: never revoked or published, so registration refuses it, and it gets no anchors |

## 2. Existing components reviewed (read-only, 2026-12-10)

| Component | What exists | Gap for a live tender |
| --- | --- | --- |
| **M03 source adapter** `packages/contracts/midnight/src/procurement/audit-source.mjs` | `collectTenders` scans indexer blocks from deployment to the latest action. It verifies every transaction (status, raw hash, action and entry point, canonical finalized block) and every state transition, then derives `TenderShield.audit.v1` events with `deriveEvents`. It has a verified block cache. | None. It takes any `{scenario, contract, deployTx}`; dry run in §3. |
| **M03 anchor CLI** `…/procurement/audit-anchor.mjs` (`plan` / `preflight` / `run` / `track`) | A single worker on the existing Preprod operator wallet (`wallets/m01-cardano-preprod`). It writes the journal before submitting, uses idempotency key `TenderShield.anchor-key.v1` = `{event, network, contract, tx}`, and keeps a FileStore journal (33 records). It detects duplicates and spent inputs, and stops on any uncertainty. | Reads tenders **only** from `packages/blockchain/cardano/evidence/m02-preview-sources.json` (the 4 recorded tenders). `plan` writes `tmp/m03/plan.json`, which would overwrite the M03 plan. |
| **M03 auditor** `…/procurement/audit-verify.mjs`, cardano `audit/` | Indexes all label-65536 metadata at the anchoring address and re-derives payloads. | The same source manifest. |
| **M04 coordinator** `packages/blockchain/coordinator` | `index:register` (M06), `index:sync`, `verify:refresh`, `evidence:snapshot` / `evidence:import`. Imports are idempotent and insert-once (`importSnapshot`), with `evidenceClass` `RECORDED_DEMONSTRATION` or `LIVE`. | `verify:refresh` and `evidence:snapshot` collect only `manifest.tenders`. Once the M06-B3 anchors exist at the shared anchoring address, the run would report them as `unexpectedAnchors` and exit 1, and the registered live tender would get no verdicts. `index:sync` already handles registered tenders (falls back to the database row). |
| **M06 registration** `scripts/register.mjs`, `src/registration.ts` | A dry run by default; `--apply` imports as `LIVE`. It refuses to relabel recorded evidence. It requires one revocation directly after deployment and before publication. | None for M06-B3 (the action order matches). Snapshots go under `tmp/m06/registrations/`. |
| **Index (PostgreSQL, read-only count)** | 4 tenders (all `RECORDED_DEMONSTRATION`), 60 contract actions, 33 audit events, 34 Cardano anchors (33 + the M01 anchor), 2 verification runs (latest 2026-12-08 11:52Z). | — |
| **Portals** `apps/web` | Auditor, Buyer and Supplier list `api.tenders`. The badge `evidenceClassView.LIVE` reads "Live — observed from a tender created after the recorded demonstration". `/demo` filters to `RECORDED_DEMONSTRATION` only; Home and Auditor count both classes. | The label says nothing about the data being synthetic. That is covered by the operator `--label` (no code change); see §7. |
| **Preprod operator wallet** | Anchoring address `addr_test1qqzlthf4…7n0fjp` (public, from the manifest). Koios read 2026-12-10: 9,993,847,518 lovelace in 2 UTxOs. | Ample for the budget (§6). |

## 3. Independent acquisition of the M06-B3 contract history

These are done or reproducible without any change:
1. **Lifecycle check:** `node packages/contracts/midnight/src/procurement/m06-lifecycle-verify.mjs` re-verifies the 8 transactions, the full block scan from deploy to award, the revocation, commitment, reveal and outcome against public claims. Result: 21 / 21 checks pass (`packages/contracts/midnight/evidence/m06b3-verification.json`).
2. **M03 collector dry run (attempted 2026-12-10, not completed):** run `collectTenders` on the M06-B3 contract with a fresh scan, then `buildPayload` on each derived event. Results go only to the engineer's scratch area; nothing goes to `tmp/m03`, the anchor journal or the database.

### 3.1 Dry-run result: blocked by the provider; to be repeated

The attempt failed with `SourceUnavailable: HTTP 403 after 6 attempts`. The public Preview node RPC and indexer both returned HTTP 403 from their AWS load balancer (`awselb/2.0`). This looks like a temporary per-address block: just before, the engineer had run two block scans with 16 parallel requests each, far above the repository's paced limit of about 3 requests per second.
- Nothing was written. The collector failed closed, as designed.
- The preserved verifier now uses the same pacing as `audit-source.mjs` (§20.6 of the evidence).

**Before M06-C step 5:** repeat the dry run at the default pacing once the block has cleared. Record here the 4 event names, Midnight source transactions, idempotency keys, digests and payload sizes, and check that the 33 recorded keys are unchanged. Until then, the event list in §4 is derived from the `deriveEvents` source and the on-chain actions, not from a completed run.

## 4. Required audit events and deterministic digests

The audit events come from `deriveEvents`, unchanged. For a single-bid AWARDED tender they are:

| Event | Midnight source transaction | Content (public only) |
| --- | --- | --- |
| `TENDER_CREATED` | publish `ca1f3ecc…558d` | rules, registry, deployment and revocation references (empty committee, threshold 1, counter 1), the 8 locked operations |
| `BID_COMMITTED` | submit `4169aa1e…e8d5` | supplier identity, commitment `f18fd86a…8e59`, index 0 |
| `TENDER_CLOSED` | evaluate `da2b5da1…f5d7` | slots (revealed amount 1,650,000,000), outcome |
| `TENDER_AWARDED` | award `20d8348c…73cc` | slots, outcome, evaluation reference |

Each payload, digest and idempotency key is deterministic from public chain data: `buildPayload` uses canonical JSON, `TenderShield.audit.v1` and `TenderShield.anchor-key.v1`. A rerun reproduces them byte for byte; §3.1 will record them once the dry run completes. No experience, warranty, nonce or identity secret appears in any payload: they are not on chain (§20.2 of the evidence).

## 5. Cardano Preprod anchoring requirements

- **Network and wallet:** Preprod (magic 1), the existing M03 operator wallet and the existing published anchoring address only. No new wallet and no new funding.
- **Policies unchanged:** label 65536 metadata; fee within [live `minFeeA·size + minFeeB`, 2 ADA]; only lovelace outputs back to the anchoring address; a single worker lock; the journal written before submission; stop on any uncertainty.
- **Sequence**, each with a separate owner go-ahead at the `run` step:
  1. `plan` for scenario `m06b3` only, writing to a separate plan file (see §8, change C1). Review the 4 keys and digests against §3.1.
  2. `preflight`: build and sign one transaction locally and inspect it; nothing is submitted.
  3. `run --scenario m06b3 --limit 4`: anchors are submitted one at a time; each must reach INCLUDED before the next.
  4. `track` until every anchor reaches the M03 confirmation depth k = 10.
- **No automatic anchoring** and no background worker (M04 rule kept).

## 6. Expected transactions and fee budget

| Chain | Transactions | Budget |
| --- | --- | --- |
| Midnight Preview | **0** (read-only) | 0 tDUST |
| Cardano Preprod | **4** anchors | Expected ≈ 4 × 181,100 = **≈ 724,400 lovelace (≈ 0.72 tADA)**, based on the M03 fees of 181,077–181,165 per anchor at 584–586 bytes. M06-B3 payloads may be a little larger (§3.1). **Hard stop:** any single fee above 250,000 lovelace, or a total above 1,000,000 lovelace, needs a new go-ahead. Balance available: 9,993.85 tADA. |

## 7. Public index registration, reconciliation and evidence classes

**Registration:**
1. `pnpm index:register --contract b16b5e16… --deploy-tx de3cfc8b… --scenario m06b3 --label "M06-B3 live synthetic demonstration (2026-12-10)"`. This is a dry run: review the snapshot in `tmp/m06/registrations/` (8 actions, 4 events, phase AWARDED).
2. With approval, add `--apply` **and the evidence pin** `--expect <accepted Step 3 report> --expect-sha256 <its SHA-256>` (M06-C Step 4A; `--apply` is refused without it). The fresh collection must then form a complete terminal chain and equal the accepted report in every deterministic field, or nothing is imported ([M06_EVIDENCE.md](M06_EVIDENCE.md) §21.12). It imports as `evidenceClass: LIVE` and `observationKind: LIVE`; recorded tenders are never relabelled (already enforced).

**Order:** register before anchoring (anchors carry the Cardano facts, the tender row carries the Midnight facts). After anchoring, a snapshot or verification run brings the anchors into `CardanoAnchor`, as in M03/M04.

**Reconciliation:**
- `pnpm index:sync`: the M06-B3 tender is already terminal, so this only re-checks the canonical blocks.
- `pnpm verify:refresh` (fresh): it must cover all 5 tenders and report 37 / 37 events VERIFIED, no `unexpectedAnchors` and no index drift. This needs change C2 (§8).

**Keeping the existing recorded evidence intact:**
- The 4 recorded tenders, 33 events and 34 anchors (including the separate M01 anchor) are never rewritten. Imports are insert-once.
- `m02-preview-sources.json`, `audit-v1-golden.json` and `recorded-snapshot.v1.json` stay byte-identical.
- The new tender is listed in a **separate** tracked source file (C1), never added to the M02 manifest.
- Before `--apply`, take a read-only `pg_dump` of the public index to the ignored `tmp/` as a recovery point.

**Distinguishing recorded from live evidence:**
- The class comes from the source file. Recorded = the M02 manifest, created 2026-12-07 by the operator harness. Live = M06 tenders created through Lace in the browser.
- The label states that the data is synthetic.
- `/demo` stays recorded-only. The Auditor, Buyer and Supplier lists show the M06-B3 tender with the "Live" badge.
- M06-B3 anchors are new transactions and are described as such; they are never merged into the M03 "33 / 33" claim.

**Portal visibility (expected; checked in the end-to-end test):**
- **Auditor:** list and detail with phase AWARDED, the contract outcome beside the reference evaluation, a timeline with 8 actions and 4 anchors, and digest recomputation.
- **Buyer:** the tender in the public list and in the AWARDED count.
- **Supplier:** the tender in discovery; it is terminal, so no bid action is offered.
- **Home:** Live tenders = 1.

## 8. Minimal changes needed (implementation, needs authorization)

| # | Change | Why | Size |
| --- | --- | --- | --- |
| C1 | Add `packages/blockchain/cardano/evidence/m06-live-sources.json`, a tracked file using the M02 manifest's schema plus `"evidenceClass": "LIVE"`, listing M06-B3 only. Add a shared source loader that returns the union of the recorded and live sources, each tagged with its class. Use it in `audit-anchor.mjs`, `audit-verify.mjs`, the coordinator's `lib.mjs`, `snapshot.mjs` and `verify.mjs`. Give `audit-anchor.mjs plan` a per-scenario plan file (for example `tmp/m06/anchor-plan-m06b3.json`), so the M03 plan is not overwritten. | One source of truth for which tenders are audited, with no duplicate pipeline. | Small |
| C2 | `verify:refresh` and `evidence:snapshot` collect all sources, and keep `evidenceClass` per tender on import. | Avoids the false `unexpectedAnchors` failure and gives the live tender verdicts. | Small |
| C3 | Fix the three demonstration-page privacy strings found in the closeout review (§20.5 of the evidence): experience and warranty are never made public. | Accuracy of privacy claims. | Trivial (text only) |

No change to the contract, the Midnight transaction code, the grant, the vault, the API contracts or the database schema is expected. If one turns out to be needed, stop and ask.

### 8.1 Step 1 status (2026-12-10): C1–C3 implemented and accepted

C1–C3 were implemented under the architect's Step 1 approval and tested with fixtures only (details and results: [M06_EVIDENCE.md](M06_EVIDENCE.md) §21). Differences from the table above:
- **C1:**
  - The validated loader lives in the existing cardano `audit` module (`sources.ts`), and a thin collector wrapper in `packages/contracts/midnight/src/procurement/audit-sources.mjs`. No new package or service was added.
  - Live sources also pin the tender identity and carry an explicit exclusion list (M06-B2).
  - Collection is grouped: one scan for the recorded tenders and one per live tender.
  - `register.mjs` and `sync.mjs` are bound to the configuration too: registration accepts only an approved live source, and sync imports per evidence class.
  - The anchor CLI keeps its M03 default (recorded only) and writes live plans to `tmp/m06/`.
- **C2:**
  - The chain checks now include ordering, binding and digest determinism.
  - Anchor states (missing, pending, invalid, conflicting) are persisted in the verification-run summary JSON. No schema change; verdict values are unchanged.
  - `snapshot.mjs --record` refuses live tenders.
- **C3:** private values moved into a separate private list in the review panels, and the page now carries an explicit privacy note.
- **Also changed:**
  - `requestJson` honours `Retry-After` and stops when the provider asks for more than 120 s.
  - The lifecycle verifier never overwrites a recorded result.

Provider access returned on 2026-12-10: a single paced, read-only collection of M06-B3 succeeded (09:09Z). It derived exactly the 4 expected events with no binding or chain problems ([M06_EVIDENCE.md](M06_EVIDENCE.md) §21.7). The full §3.1 anchor dry run is still outstanding and belongs to Step 2.

## 9. End-to-end independent verification (acceptance criteria)

1. **Midnight:** `m06-lifecycle-verify.mjs` passes 21 / 21 again.
2. **Anchor plan:** exactly 4 events for M06-B3, with keys and digests equal to §3.1. The 33 recorded keys are unchanged.
3. **Cardano:** 4 anchor transactions, each at depth ≥ 10, fee within the §6 limits, metadata deep-equal to the built payloads. The M03 auditor reports 37 / 37 VERIFIED over all 5 tenders, and the M01 anchor is still classified separately.
4. **Index:**
   - 5 tenders (4 recorded and 1 live), 68 actions, 37 events, 38 anchors;
   - a fresh `verify:refresh` run COMPLETED with 37 VERIFIED, `chainsComplete` and `outcomesAgree` true, no drift and no unexpected anchors;
   - existing rows unchanged, checked by comparing per-table digests of the recorded rows before and after.
5. **API and portals:** `/api/tenders` lists 5; the M06-B3 detail shows AWARDED, winner `41b59ae1…4917`, 1,650,000,000 cents, and a `LIVE` class. The portal checks in §7 pass in e2e with screenshots.
6. **Privacy:** a scan of the M06-B3 payloads, snapshot and index rows finds no experience or warranty value, nonce, identity secret or vault material.

## 10. Regression tests to add or run

**Add:**
- Unit tests for the source loader: union, class tagging, duplicate contracts refused, M02 manifest untouched.
- A verification test: a live tender plus its anchors gives no `unexpectedAnchors`; anchors for an unknown contract are still flagged.
- An anchor plan test: scenario filter, separate plan file, the recorded keys unchanged.
- A registration test: the M06-B2 shape (no revocation) is refused.
- An import test: a live import leaves recorded rows byte-identical; re-import is a no-op.
- API integration and e2e tests for a `LIVE` tender: badge, counts, `/demo` still recorded-only.

**Run:**
- `pnpm typecheck`, `pnpm lint`, `pnpm test` (all packages), `pnpm test:integration`, `pnpm test:e2e`;
- the M02/M03 offline checks (`local-tests`, `audit-source-tests`, `publication-tests`, `ledger-tests`);
- the golden vectors unchanged; `db:check`.

## 11. Recovery procedures

- **Anchor submission uncertain, rebroadcast uncertain or duplicate detected:** stop. Run `track` only. Never resubmit without review; the idempotency key and the on-chain metadata scan prevent double anchoring. Inputs spent elsewhere: reconcile from the journal.
- **Provider unavailable** (Midnight indexer or node, Koios): scripts exit 3 and change nothing. Retry later. The verification run is persisted as UNAVAILABLE, and the last results are kept.
- **Registration refused:** fix the input or stop. Nothing is written unless `--apply` succeeds, and the import is one transaction.
- **Index damage or mistake:** the index is not authoritative.
  - Restore from the pre-apply `pg_dump`.
  - Or rebuild from chain with `index:setup` (the recorded snapshot) plus `index:register` and a snapshot or verify run. Database volumes are never deleted.
- **Preview or Preprod reset:** the evidence becomes unverifiable live. Keep the tracked claims, the recorded verification result and the anchor journal, and label the evidence historical.
- **Local servers stopped mid-run** (as at 06:08:12Z on 2026-12-10, §20.3): M06-C needs no browser submission. If the portals are demonstrated, check readiness before relying on them.

## 12. Remaining limitations

- **Accepted exceptions:** EX-01/EX-02 remain (`verify-ledger` BLOCKED).
- **What the evidence proves:** Cardano anchors are independent audit records of digests, not proof verification or a trustless bridge, and Midnight stays authoritative. The auditor checks digests, not zero-knowledge proofs.
- **Privacy limits:**
  - experience and warranty are only proven to lie within the published bounds; their exact values are not verifiable by third parties, by design;
  - participation, ordering and timing are public.
- **Open discrepancy:** the 16.530 / 16.535 tDUST fee difference remains unexplained.
- **Network availability:** both networks are public test networks. Provider rate limits make fresh scans slow, about 3 requests per second.
- **Data and lifecycle scope:**
  - one live tender, with synthetic data and a single bid;
  - no multi-bid live tie case was exercised; it is covered locally and by the recorded M02 capacity tender.

## 13. Proposed execution order and approval gates

| Step | Work | Gate |
| --- | --- | --- |
| 1 | C1–C3 plus tests; local regression | Approval to modify code |
| 2 | Commit and push on `feature/m06-live-integration`, CI green | Approval to commit and push |
| 3 | `index:register` dry run; review | — (read-only) |
| 4 | `pg_dump` recovery point, then `index:register --apply --expect … --expect-sha256 …` (pinned to the accepted Step 3 report; Step 4A) | Approval to mutate the index |
| 5 | Anchor `plan`, then `preflight` (no submit); review keys, digests and fee | — (read-only and local signing) |
| 5A | Anchor-plan pin: `run` requires `--expect-plan` / `--expect-sha256` for live sources, compares the fresh plan with the reviewed plan, and enforces 250,000 lovelace per anchor and 1,000,000 in total before signing (M06_EVIDENCE.md §21.15); tests; commit, push, CI | Approval to modify code, then to commit and push |
| 6 | Anchor `run --scenario m06b3 --limit 4 --expect-plan … --expect-sha256 …` (pinned; Step 5A), then `track` to k = 10 | **Approval for 4 Preprod transactions** within the §6 budget. **Done 2026-12-10 (§21.18).** |
| 7 | `evidence:snapshot` / `verify:refresh` (fresh), auditor run, lifecycle verifier, portal e2e and screenshots | — (read-only) **Done 2026-12-10 as approved: `evidence:import` for coordination records, `verify:refresh --cached` (one interrupted attempt §21.19, one controlled retry §21.20, 37 / 37 VERIFIED).** |
| 7A | Five pre-release frontend corrections (F1–F5) with regression tests; additive `covered` field (M06_EVIDENCE.md §21.21) | **Accepted 2026-12-11** |
| 8A | Final review, two commits, feature-branch CI, PR into develop (M06_EVIDENCE.md §21.22) | Approved 2026-12-11 |
| 8A-RB1 | RB-1 resolution: wallet-free reconstruction guide and historical public evidence (M06_EVIDENCE.md §21.23) | Approved 2026-12-11; network reconstruction needs separate approval |
| 8A-RB1-NET | One isolated wallet-free network reconstruction (M06_EVIDENCE.md §21.24) | Approved 2026-12-11; succeeded (37 / 37); **accepted 2026-12-12, RB-1 closed** (§21.25) |
| 8A-RB1-CLOSE | RB-1 documentation closeout: one documentation commit, push, PR description update, CI (§21.25) | **Accepted 2026-12-12** (`a8734ef`; CI 48958567981, 48958569561) |
| 8B | Merge the PR into develop | **Done and accepted 2026-12-12:** merge `5d223dc`, develop CI 48960795235 success (§21.26). **M06 closed.** |
| 8C-A | Final release documentation (`docs/m06-closeout`, documentation PR into develop), then the develop-to-main release PR, CI observed and not merged | **Approved 2026-12-12, in progress** |
| 8C-B | Merge the release PR into main; validate main CI | Separate approval |
| 8C-C | Annotated competition release tag | Separate approval |

Estimated effort: steps 1–2 take about half a day; steps 3–7 about 1–2 hours of wall time, mostly the Preprod confirmation depth and fresh scans.
