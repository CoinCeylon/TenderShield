# TenderShield — Engineering Handoff

## Current project status — 2026-12-13 (M07-UX)

> **RESUME POINT — 2026-12-14, competition README final; `v0.1.1` release PR awaiting main-release approval (authoritative scope after any context loss).**
> - **Released baseline:**
>   - `v0.1.0` (tag object `65266f3`, peels to `main` `eb3238a`, [PR #10](https://github.com/CoinCeylon/TenderShield/pull/10)), unchanged;
>   - the original demonstration video is the fallback.
> - **M07-UX** (frontend presentation refinement) is accepted and **merged into `develop`**:
>   - [PR #11](https://github.com/CoinCeylon/TenderShield/pull/11), head `cdcd7cd`, merge commit **`1d4dfe142ed3473e1654209d87fc636ad5cf27c4`** (2026-12-13, standard merge, head-SHA guarded);
>   - merged tree identical to the accepted feature tree;
>   - post-merge `develop` CI [49113094044](https://github.com/CoinCeylon/TenderShield/actions/runs/49113094044) passed all 21 steps;
>   - not in `main`; no `v0.1.1`.
>   - Details and validation: [STATUS.md](STATUS.md), "Current project status — 2026-12-13".
> - **Competition README:** final, approved 2026-12-14, on `docs/m07-competition-readme` (from `develop` `1d4dfe1`), with 3 screenshots in `docs/screenshots/m07/`. The video is linked from the opening navigation and the Demo video section. Authorized to commit, push, open the documentation PR into `develop`, merge it with a head-SHA guard after CI passes, and prepare the `v0.1.1` release PR into `main`.
> - **Unchanged by M07-UX:**
>   - `apps/web/src/lib/**` (transaction state machine, grant gating, wallet, vault, API client);
>   - contracts, packages, API, schema, dependencies, CI;
>   - submission disabled by default.
> - **Demonstration video:**
>   - final narrator is Zoe (Premium), on device;
>   - candidate rendered from the accepted interface: `tmp/m07/video/TenderShield-UniHack2026-demo-candidate-zoe.mp4` (3:20, ignored by Git);
>   - the original video stays as the fallback;
>   - published by the owner on Google Drive: https://drive.google.com/file/d/1HuNM5LvWnIn3EDpqgsWmno7uccBQKDzN/view?usp=sharing (public without sign-in; 98,101,943 bytes, matching the candidate, checked 2026-12-14). YouTube is preferred by UniHack but not required; nothing was uploaded by the engineering workflow.
> - **Not authorized:** merging the release PR into `main`; `v0.1.1` tag or GitHub Release; application or dependency changes; blockchain transactions; signing; verification refreshes; database mutation; force-push or history rewrite; changing `v0.1.0`.
> - **Next:** owner approval to merge the `v0.1.1` release PR into `main` and create the `v0.1.1` tag (separate authorization); submit before 2026-12-14 12:00 Asia/Colombo.
> - **Fallback if anything is not ready in time:** submit `v0.1.0` with its README and the original video link.

**Resume the M07-UX review locally**
1. Load Node: `source ~/.nvm/nvm.sh && nvm use`.
2. Start the API: `pnpm start:api`.
3. Start the web preview: `pnpm --filter @tendershield/web preview`.

**Validation commands:**
- `pnpm typecheck && pnpm lint && pnpm test && pnpm --filter @tendershield/web build`;
- `pnpm test:integration`;
- `pnpm test:e2e`: stop servers on ports 4000 and 5173 first, since Playwright starts its own.

## Project status checkpoint — 2026-12-12 (historical, superseded by 2026-12-13)

> **RESUME POINT — 2026-12-12, M06 CLOSED; Step 8C-A in progress (authoritative scope after any context loss).**
> - **M06 accepted and closed** as an engineering milestone on 2026-12-12. The competition MVP implementation is functionally frozen.
>   - [PR #8](https://github.com/CoinCeylon/TenderShield/pull/8) was merged into `develop` with a standard merge commit `5d223dce4f8124f665b3c575f456737746105df9`.
>   - Its parents are `f85278eb1d17fe0c762137c8d0943eddda4dc5c4` (develop) and `a8734ef1999ca48b5fded96a2e8f6a2ca3a03fbc` (feature).
>   - Post-merge develop CI [48960795235](https://github.com/CoinCeylon/TenderShield/actions/runs/48960795235) succeeded: 485 unit tests passed with 3 disclosed skips, 26 integration coverage checks and 102 / 102 E2E.
>   - RB-1 is closed. The wallet-free clean-checkout network reconstruction succeeded (M06_EVIDENCE.md §21.24–§21.26).
> - **Authorized and in progress — Step 8C-A:**
>   - final release documentation on `docs/m06-closeout`, through a documentation PR into `develop` (merge commit, head-SHA guard, green CI);
>   - then a competition release PR from `develop` into `main` ("release: TenderShield v0.1.0 competition MVP"), with CI observed and **not merged**.
> - **Not authorized:**
>   - Step 8C-B (merging the release PR into `main`), Step 8C-C (annotated release tag), GitHub Release publication, M07 (competition submission and presentation);
>   - code, dependency, contract, schema or CI changes;
>   - blockchain transactions, signing, wallet operations, provider scans, verification refreshes, reconstruction reruns;
>   - database mutation, grant activation, branch deletion.
> - **Active index (unchanged):** 295 rows; 4 runs including the UNAVAILABLE `cached-4656ebc7…`.
> - **Next:** with the release PR open and green, stop at the gate. The architect decides on Step 8C-B.


This section is current. Every section below it is a dated historical checkpoint, preserved as evidence.

| Milestone | State |
| --- | --- |
| M00 Foundation | Integrated into develop (PR #1, merge `cf4896b`; docs closeout PR #2) |
| M01 Blockchain feasibility | Conditionally accepted with EX-01/EX-02; integrated into develop by PR #3, merge `4fca8c0`, post-merge CI 47744892725 success |
| M02 Procurement contract | Conditionally accepted (competition MVP) with EX-01/EX-02; integrated into develop by [PR #4](https://github.com/CoinCeylon/TenderShield/pull/4), merge `f68a8b9`, post-merge CI 48030988891 success |
| M03 Cardano audit layer | Conditionally accepted 2026-12-08; integrated into develop by [PR #5](https://github.com/CoinCeylon/TenderShield/pull/5), merge `28092b2`, post-merge CI 48048150267 success. 33 / 33 events anchored on Preprod and VERIFIED. Evidence: [M03_EVIDENCE.md](M03_EVIDENCE.md) |
| M04 Backend integration, public index, coordination | Accepted 2026-12-08; integrated into develop by [PR #6](https://github.com/CoinCeylon/TenderShield/pull/6), merge `6668af6`, post-merge CI 48058485665 success. Evidence: [M04_EVIDENCE.md](M04_EVIDENCE.md) |
| M05 Frontend portals, vault, wallet investigation | **Conditionally accepted 2026-12-08** for the implemented application functionality, after the final engineering review; integrated into develop by PR from `feature/m05-frontend-portals` (from `6668af6`). Live wallet integration, browser transaction building and proving, full publication verification, user-initiated Preview operations and independent security/accessibility review are transferred to M06. Evidence: [M05_EVIDENCE.md](M05_EVIDENCE.md); next: [M06_HANDOFF.md](M06_HANDOFF.md) |
| M06 Integration and security | **Accepted and closed 2026-12-12.** Integrated into develop by [PR #8](https://github.com/CoinCeylon/TenderShield/pull/8), merge `5d223dc` (parents `f85278e` develop, `a8734ef` feature), post-merge CI [48960795235](https://github.com/CoinCeylon/TenderShield/actions/runs/48960795235) success (485 unit tests passed + 3 disclosed skips, 26 integration coverage checks, 102 / 102 E2E). RB-1 closed; wallet-free clean-checkout reconstruction succeeded (§21.24–§21.26). History: M06-A accepted and committed (`9a99093`, pushed; CI 48267547704 success). M06-B1 (scoped demonstration grant, Lace submission workflow, transaction safety review) accepted 2026-12-09 and committed on `feature/m06-live-integration` (head `b4367bf`). **M06-B2** (first Lace deploy, 2026-12-09) accepted; its tender expired before revocation and is retained as engineering evidence only. **M06-B3 accepted 2026-12-10:** first complete synthetic lifecycle on Midnight Preview through Lace. It comprises 8 canonical finalized transactions, 6 of them proof-bearing, and ends in phase 4 AWARDED to supplier `41b59ae1…4917` at 1,650,000,000 cents. All 8 verifier keys match the pinned manifest, and an independent scan of 1,573 blocks found no other action. Closeout done: default submission-disabled build restored, verifier and claims preserved. **M06-C Step 1 (live-source configuration, verification integration, privacy wording) and Step 2 (commit, push, CI; run 48557192223 success at `d7daea9`) accepted 2026-12-10; Step 3 registration dry run accepted; Step 4 backup and Step 4A/4B registration evidence pinning accepted (§21.12–§21.13; `65f81de`, CI 48597376235 success); Step 4C pinned registration accepted (5 tenders, 68 actions, 37 events, 34 anchors; §21.14); Step 5 accepted (§21.15); Step 5A accepted at implementation level (§21.16); Step 5B accepted (`1b107b2`, CI 48631713000; §21.17); Step 6 accepted (§21.18); Step 7 accepted (§21.19–§21.20); Step 7A accepted (§21.21); Step 8A authorized (§21.22); merge and release not authorized.** The 4 derived M06-B3 audit events are not Cardano-verified. EX-01/EX-02 unchanged. Evidence: [M06_EVIDENCE.md](M06_EVIDENCE.md) §19–§21; plan: [M06C_PLAN.md](M06C_PLAN.md) |
| M07 Competition submission | Not started; submission and presentation preparation pending. Step 8C-A (release documentation and the develop-to-main release PR) in progress; release into `main` not yet authorized. Deadline 2026-12-14 12:00 Asia/Colombo |

**M06-B3 accepted (2026-12-10).** The owner ran the synthetic demonstration lifecycle manually through Lace at `http://m06b3.localhost:5173` under a 4-hour scoped grant. The run covered deploy, revoke, publish, submit, advance, reveal, evaluate and award on contract `b16b5e1665643a3a47a24191a6bd522d386ba2a17ec4f068ce7436a1713f7612` (scenario `m06b-demo-20261210-376cf0`, blocks 476774–478318). The architect accepted it on the basis of the engineer's independent read-only verification against the Preview node and indexer (M06_EVIDENCE.md §20):
- **Transactions:** 8 canonical, finalized transactions, 6 of them proof-bearing circuit calls, each with exactly the expected action, one DUST fee spend and no token transfer.
- **Contract state:**
  - maintenance authority revoked to an empty committee;
  - one sealed commitment, then a reveal of 1,650,000,000 cents (LKR 16,500,000.00);
  - final phase 4 AWARDED to supplier `41b59ae1a932bfe7d459c95891b1f0330e47e5cfd17ed08a9a3913ea22ed4917`;
  - all 8 verifier keys match the pinned manifest.
- **Independent scan:** a full scan of 1,573 blocks found no other contract action.
- **Fees:** on-chain declared fees 16.535 tDUST, ledger fees 11.309 tDUST, UI-reported 16.530 tDUST. The 0.005 tDUST discrepancy is **unexplained**.
- **Experience and warranty:** checked in the reveal circuit but not disclosed, so they cannot be read independently from chain state. Three demonstration-page strings that imply otherwise were found and are listed for a text-only fix (§20.5); application code was not changed.
- **Server interruption:** the local preview and API servers were stopped by the desktop app at 06:08:12Z (between submit and advance). Advance failed safely with `ArtifactUnavailableError`. The servers were restarted unchanged at 07:41Z and the run completed, with reveal included 5.5 minutes before `revealEnd`.
- **Closeout:**
  - a sanitized, paced verifier (`packages/contracts/midnight/src/procurement/m06-lifecycle-verify.mjs`) and public claims and results (`packages/contracts/midnight/evidence/`) are preserved, 21 / 21 checks passing;
  - the default submission-disabled build is restored and was verified ("Public submission is disabled in this build");
  - the temporary servers are stopped; browser storage, vaults, backups, database volumes and proving artifacts are untouched.

During the M06-B3 run and its closeout no Cardano anchor was created, nothing was registered in the public index, and nothing was committed; the closeout was later committed as `9a153cc` in M06-C Step 2. **M06-C** (end-to-end dual-chain integration of this tender) is planned in [M06C_PLAN.md](M06C_PLAN.md): 4 Preprod anchors (about 0.72 tADA), registration as `LIVE`, and source-list changes so that the anchoring and verification tools cover live tenders.

**M06-C Step 1 (C1–C3) and Step 2 (commit, push, CI) accepted (2026-12-10); Step 3 (registration dry run) and the Step 4 backup accepted; Step 4A (registration evidence pinning) accepted and committed in Step 4B; Step 4C pinned registration accepted; Steps 6, 7 and 7A accepted; Step 8A (review, commits, push, PR into develop) authorized (§21.22); merge and release not authorized.** Under the architect's Step 1 approval:
- an approved live-source configuration (`packages/blockchain/cardano/evidence/m06-live-sources.json`, M06-B3 only, M06-B2 excluded) with strict validation and contract/tender binding, plus one shared collector used by the anchor, verification, snapshot, sync and registration tools;
- verification that covers recorded and live sources, with ordered-chain and digest-determinism checks and anchor states (missing, pending, invalid, conflicting) in the run summary;
- corrected privacy wording on the live demonstration page (experience and warranty are never disclosed on-chain);
- `Retry-After`-aware, fail-closed provider handling.

Step 1 local checks passed: typecheck, lint, unit, integration, e2e 60 / 60 and the offline contract tests. Separately, a pre-existing, time-dependent 320 px overflow on `/auditor` when the local index is stale is recorded in M06_EVIDENCE.md §21.5 and §21.9 as a **required pre-release correction before final M06 acceptance**. It is corrected in Step 7A (F1, accepted; M06_EVIDENCE.md §21.21), with deterministic 320 px regression tests, committed in Step 8A.

Step 2: commits `9a153cc` (M06-B3 closeout) and `e559d69` (Step 1) were pushed. CI run 48553355565 on `e559d69` **failed** at integration, because the coordinator helpers needed the git-ignored generated contract. The fix `d7daea9` loads the collector lazily and adds a regression test; CI run 48557192223 on `d7daea9` **passed every step**, including integration and e2e. The architect accepted Step 2 (§21.9).

Step 3: a fresh, read-only `index:register` dry run (2026-12-10 13:47–13:55Z, exit 0, nothing imported) verified the 8 M06-B3 actions, phase AWARDED, winner `41b59ae1…4917` at 1,650,000,000 cents, and the 4 audit events, with no discrepancy against the accepted claims ([M06_EVIDENCE.md](M06_EVIDENCE.md) §21.10). At that point the public index was unchanged (4 tenders, 60 actions, 33 events, 34 anchors, verified by full table content fingerprints). Step 3 was accepted. In Step 4 the recovery backup was created and validated (`tmp/m06/pre-register-m06b3.dump`, restore-tested in a temporary database), but the registration was **not executed**: `index:register --apply` does not check the collection against the accepted Step 3 evidence before writing, which the Step 4 conditions require. The architect accepted the backup and the halt. **Step 4A** (§21.12; accepted; committed in Step 4B, §21.13) makes `--apply` require `--expect <accepted report> --expect-sha256 <sha256>`. It requires a complete terminal chain, compares every deterministic field of the fresh collection with the accepted report (only the collection time and a newer finalized head may differ), and refuses with exit 2 before any database access on any difference. Tests: 39 new, coordinator 80 / 80; typecheck, lint, build, db:check and integration all pass. Step 4B committed it as `65f81de` (CI run 48597376235 success, all 39 tests executed).

**Step 4C (2026-12-10 17:25–17:36Z): the M06-B3 tender is registered in the local public index** with the pinned command (exit 0). The fresh collection was identical to the accepted report in every deterministic field. One transaction inserted 1 LIVE tender labelled synthetic, 8 actions and 4 audit events, and moved the cursor from 437001 to 478318. The index now holds 5 tenders, 68 actions, 37 events and 34 anchors; all 234 other rows are byte-identical. The 4 M06-B3 audit events are **not anchored and not Cardano-verified**: there is no anchor, journal record or verification record for them, and the portal shows them as unverified. Step 4C was accepted. **Step 5 (2026-12-10 17:56–18:23Z): anchor plan and local preflight only; nothing was submitted.** An independent Koios search of the anchoring address found no Preprod anchor for any of the 4 M06-B3 keys, digests or source transactions. The plan (`tmp/m06/anchor-plan-m06b3.json`, exit 0) has exactly TENDER_CREATED, BID_COMMITTED, TENDER_CLOSED and TENDER_AWARDED, equal in every key, digest, source and payload to the accepted report and the indexed rows. The reviewed bytes are kept read-only as `tmp/m06/anchor-plan-m06b3.reviewed-968a482f.json` (SHA-256 `968a482f…beef`), because the preflight run rewrote the working plan file with a newer finalized height. One TENDER_CREATED transaction was built and signed locally and never submitted. Decoded independently, it has fee 181,121 lovelace (the protocol minimum), one lovelace-only output back to the anchoring address, label 65536 with the planned metadata, and no mint, withdrawal, certificate or script. The projected 4-anchor total is 724,396 lovelace, within the approved caps of 250,000 per anchor and 1,000,000 in total. The index, the 33 journal records, the wallet files and the evidence are unchanged. **The M06-B3 events remain unanchored and not Cardano-verified.** Step 5A (pinning `run` to the reviewed plan, with the approved fee caps) is designed but not implemented. ([M06_EVIDENCE.md](M06_EVIDENCE.md) §21.15). **Step 5 was accepted. Step 5A (the anchor-plan pin and LIVE transaction safety) was accepted at implementation level on 2026-12-11. Step 5B made the final review, added narrow corrections (anchor-history completeness guard, LIVE recovered-attempt binding, no rebroadcast in LIVE track, pinned LIVE preflight) and committed and pushed the result as `1b107b2` (CI 48631713000 success); Step 5B was accepted ([M06_EVIDENCE.md](M06_EVIDENCE.md) §21.17).** **Step 6 (2026-12-10 20:27–20:46Z): the four M06-B3 audit events are anchored on Cardano Preprod and confirmed.** The exact pinned `run` exited 0. Fresh verified evidence was identical to the reviewed plan, and 4 transactions were submitted (`7229c905…`, `85237c95…`, `b54b12c0…`, `ab605dba…`) at a total fee of 724,396 lovelace. Submission-disabled `track` exited 0 with all four CONFIRMED at depths 25–30. An independent read-only check verified on-chain bytes = journalled bytes, the exact plan metadata and one canonical anchor per key. The public index, the original 33 journal records, wallet credentials and evidence are unchanged; the journal gained exactly 4 records ([M06_EVIDENCE.md](M06_EVIDENCE.md) §21.18). Dual-chain verification in the index is **not** done yet. **Step 7 accepted (2026-12-11).** The first attempt (§21.19) imported the 4 coordination records, then stopped on a Midnight Preview transport outage, recording one UNAVAILABLE run. The single authorized retry of `pnpm verify:refresh --cached` (2026-12-10 22:20–22:33Z, exit 0) completed with **37 / 37 VERIFIED**. The four M06-B3 events are bound to the Step 6 Cardano transactions. Index: 295 rows (38 anchors, 4 runs, 103 verifications, 37 coordination records, cursor 478318). The independent M03 auditor (37 / 37), the lifecycle verifier (21 / 21), API and portal checks passed (§21.20). **Step 7A (five pre-release frontend corrections) accepted 2026-12-11:** 320 px overflow, coverage wording, the "Indexed tenders" heading, lifecycle labels, and event coverage and timestamps (an additive optional `covered` field on event verification results). Each correction has deterministic regression tests that fail on the previous build and pass now; the full local suite passes (e2e 102 / 102). **Step 8A** (final engineering, security and reproducibility review; two commits; feature-branch push and CI; PR into `develop`) is authorized and recorded in §21.22. **Release blocker RB-1:** a clean checkout cannot reproduce the five-tender 37 / 37 verification view offline (§21.22.4). Step 8A was accepted and PR #8 is open, unmerged. **Step 8A-RB1** (§21.23) adds a wallet-free reconstruction guide ([DEMONSTRATION_REPRODUCTION.md](DEMONSTRATION_REPRODUCTION.md)) and sanitized historical public evidence ([evidence/m06b3/](evidence/m06b3/README.md)). Step 8A-RB1 was accepted. **Step 8A-RB1-NET** (§21.24): one wallet-free network reconstruction from an isolated fresh clone succeeded, with 5 tenders, 68 actions, 37 events, 38 anchors and a newly obtained **37 / 37 VERIFIED**. The M06-B3 bindings equal the Step 6 transactions, and the original environment is unchanged. The architect accepted the reconstruction on 2026-12-12 and **formally closed release blocker RB-1** (§21.25). Limitations: the scripted compiler install is macOS ARM64 only, and provider availability is required. The closeout is recorded in the commit "docs: close M06 reproducibility blocker with verified reconstruction". Step 8B was later authorized and merged (§21.26). Merge (8B) and release into `main` (8C) need separate approval ([M06_EVIDENCE.md](M06_EVIDENCE.md) §21.21–§21.22). A LIVE `audit-anchor.mjs run` now requires `--expect-plan` and `--expect-sha256`. The reviewed plan is hashed before it is parsed, every key and digest is recomputed, and the fresh verified collection must equal it in every deterministic field (only a newer `midnightFinalizedHeight` may differ) before the Cardano side is touched. LIVE transactions are decoded independently, before and after signing: only inputs, outputs, fee, TTL and the auxiliary-data hash; label 65536 only; one lovelace-only change output to the anchoring address; one valid witness from the anchoring wallet's payment key. Fees are capped at 250,000 lovelace per anchor and 1,000,000 in total, with conservative accounting from the durable journal and chain observations. Plan files are no longer rewritten. Tests: cardano 146 (79 new), coordinator 81 (1 new); typecheck, lint, build, db:check and integration pass; E2E 59 / 60 with only the disclosed stale-index `/auditor` 320 px failure. No transaction was built with the real wallet, signed or submitted, and the index, journal, wallet files and evidence are unchanged ([M06_EVIDENCE.md](M06_EVIDENCE.md) §21.16–§21.17). Steps 6–8 are not authorized. **Mandatory pre-release corrections (frontend, not changed in M06-C so far):** the 320 px `/auditor` overflow when the local index is stale; "No events" shown for events that have no verdicts; the "Recorded tenders" heading including LIVE tenders; the ambiguous "Recorded" lifecycle labels; and last-run timestamps shown on events that run never covered (§21.14–§21.15).

**Resuming after M06-C Step 3 (engineering state, 2026-12-10):**
- `feature/m06-live-integration` carries the Step 4B commit `feat: pin LIVE registration imports to accepted evidence` on top of `d7daea9` (CI run 48557192223 success); this is `65f81de`, equal to its remote; CI run 48597376235 success (M06_EVIDENCE.md §21.13). This note is uncommitted. Develop and main are unchanged.
- `apps/web/dist` is the default build (grants disabled).
- No preview or API process is running. PostgreSQL and the proof server run in Docker.
- The Step 3 dry-run report is in the ignored `tmp/m06/registrations/` ([M06_EVIDENCE.md](M06_EVIDENCE.md) §21.10 gives its path and SHA-256).
- To rerun the lifecycle verification: `node packages/contracts/midnight/src/procurement/m06-lifecycle-verify.mjs`, at the default pacing only (the Preview load balancer returned HTTP 403 after faster scans on 2026-12-10; its cause is unconfirmed).
- Offline checks: `node packages/contracts/midnight/src/procurement/audit-sources-tests.mjs` and the coordinator's `pnpm test`; anchor states appear in `verify` output and in the run summary.
- Recovery dump `tmp/m06/pre-register-m06b3.dump` (SHA-256 `a3de5e40…b7d4`) exists and was restore-tested. Step 4A added the `--expect` / `--expect-sha256` pin (accepted; committed in Step 4B; M06_EVIDENCE.md §21.12–§21.13). The accepted Step 3 report and the dump are read-only on disk. Step 4C registered M06-B3 (§21.14); restoring the dump would undo it and needs separate approval. Step 5 (anchor plan and preflight, no submission) is done (§21.15). The reviewed plan is `tmp/m06/anchor-plan-m06b3.reviewed-968a482f.json` (read-only); `tmp/m06/anchor-plan-m06b3.json` is a working file that every `audit-anchor.mjs` mode rewrites. Step 5A (the anchor-plan pin and LIVE transaction safety) is accepted and Step 5B committed it with narrow corrections (§21.16–§21.17). A LIVE `run` or `preflight` refuses without the pin, and LIVE `track` only observes and reconciles. **Resume point:** Step 6 is done: the 4 M06-B3 anchors are confirmed and recorded in the ignored runtime journal (37 records), but **not yet in the public index** (still 34 anchors, 2 verification runs). Step 7 is **accepted** (M06_EVIDENCE.md §21.19 interrupted attempt; §21.20 controlled retry and remaining checks). The index holds 295 rows; the latest completed run `cached-13d9f7a0…` verified 37 / 37. **Step 7A** (the five pre-release frontend corrections, §21.21) is accepted. **Step 8A** (review, two commits, push, PR into `develop`) is recorded in §21.22; merging the PR (8B) and releasing into `main` (8C) need separate approval, and release blocker RB-1 (§21.22.4) must be resolved first. Note: the index's last completed run (2026-12-10 22:32Z) becomes STALE after 2026-12-11 22:32Z; with Step 7A the 320 px layout no longer depends on freshness, and no new `verify:refresh` is authorized. Do not run `verify:refresh`, `evidence:import`, `index:sync`, `audit-anchor.mjs` or any signing without authorization, and do not delete the UNAVAILABLE run `cached-4656ebc7…`. Recovery point: `tmp/m06/pre-step7-m06b3.dump` (SHA-256 `ab1b6d63…dbd1`, restore-tested); restoring it would undo Step 7 and needs approval. Step 6–7 documentation changes are uncommitted.

**M05 conditionally accepted (2026-12-08).** The functional frontend in `apps/web` adds:
- a navy/teal design system and application shell (`Private bids. Transparent decisions.`), with responsive layouts at 1440, 390/375 and 320 px;
- a typed API client that validates every M04 response with the shared zod schemas and handles network, schema, HTTP 400/404/405/500/503, cancellation, stale responses and pagination;
- the Auditor portal: overview (totals, verdicts, providers, freshness, the separate M01 anchor), tender list, tender detail with the contract outcome beside the reference evaluation, and an audit timeline using the supplied Cardano explorer URLs;
- browser-side evidence digest matching against 33 golden vectors (evidence digest matching, not ZK proof verification);
- Buyer public views and a local draft form (no deployment);
- Supplier discovery, LKR-to-cents bid preparation, the encrypted IndexedDB vault (PBKDF2-SHA-256 + AES-GCM-256, AAD-bound records, encrypted backup/restore) and reveal preparation;
- a wallet capability model from the official DApp connector API 4.1.0 declarations, a transaction progress model, and an 8-step recorded demonstration of the four M02 tenders.

Write controls are disabled: no wallet was available to validate, and no browser transaction is built, proved or submitted. The final engineering review made the vault restore and import atomic, bounded hostile backups, labelled historical verdicts during outages, removed hardcoded counts, clarified the preliminary publication check and fixed four axe-core accessibility rule failures (0 remaining on 50 page states). No new transactions, scans or refreshes were run for M05. Regression (2026-12-08, local): install, typecheck, lint, build, `db:check` and integration pass; unit tests shared 23, api 17, web 65, cardano 36, coordinator 31; e2e 54; M02/M03 offline checks unchanged; `verify-ledger` still BLOCKED (EX-01); public index row counts unchanged.

**M04 implemented (2026-12-08, awaiting review).** The M04 build adds:
- strict public API contracts in `packages/shared/src/public-api.ts`;
- an additive Prisma migration, applied without a reset, for the public index, verification runs and the coordination journal;
- `packages/blockchain/coordinator`: snapshot validation that rebuilds every payload with the M03 code, an idempotent import, a forward-only cursor, `PrismaCoordinationStore` (signed bytes kept in an ignored 0700 vault, never in PostgreSQL) and persisted verification runs;
- operator scripts reusing the unchanged M03 source adapter;
- five read-only GET endpoints (`/api/tenders`, `/api/tenders/:contract`, `…/events`, `…/verification`, `/api/audit/summary`).

There is no background worker and no write endpoint. PostgreSQL never decides an outcome.

The final engineering review corrected four defects, each with regression tests (see M04_EVIDENCE.md):
- tender fields bound to the anchored evidence;
- an offline index-integrity check in verification;
- a `RECORDED` freshness status so recorded evidence never reads as `FRESH`;
- lease-fenced coordination writes that keep signed-bytes references.

Genuine read-only results on the local database:
- the recorded snapshot (4 tenders, 60 actions, 33 events, 34 anchors) and the 33 M03 coordination records were imported idempotently, with no resubmission;
- the live sync re-checked all 60 actions as canonical at height 451677;
- the **fresh verification refresh found 33 / 33 VERIFIED** at Midnight finalized height 451682 (602 blocks fetched live) and Cardano tip 5504853, with audit-anchor depth 194–273.

During M04:
- no new transactions were created;
- no HTTP 403 occurred;
- one test-isolation defect briefly wrote the public snapshot into the development schema; it is fixed and documented in M04_EVIDENCE.md.

M04 regression (2026-12-08, local):
- frozen install, typecheck, lint, build, `db:check`, integration (compiled API plus the offline public-index test) and 12 e2e all pass;
- unit tests: shared 23, web 3, api 17, cardano 36, coordinator 31 (isolated PostgreSQL schemas);
- M02 checks: 86 / 19, address gate supported with the spoof rejected, ledger 49 checks with 41 proofs (proof server started and stopped);
- M03 source adapter: 41 / 41;
- `verify:ledger` exits 2 (EX-01 unchanged).

**M03 delivered (2026-12-08, conditionally accepted).** The Cardano audit layer is in `packages/blockchain/cardano/src/audit/`, with the Midnight adapter and CLIs in `packages/contracts/midnight/src/procurement/audit-*.mjs`. It includes:
- deterministic, domain-separated `TenderShield.audit.v1` payloads with golden vectors for all five events, built only from finalized, canonical, live-bound, transition- and continuity-checked Midnight Preview evidence;
- strict label-65536 metadata;
- a single-worker coordinator with a **file-based** durable journal (PostgreSQL is not used yet), signed-transaction inspection, duplicate prevention and adoption, conflicting-input expiry replacement, uncertain-submission reconciliation, rollback detection and k = 10 depth tracking;
- a read-only auditor that is fresh by default.

Results:
- 33 genuine Preprod anchors, each on its first attempt, in blocks 5504580–5504659;
- total fees 5,975,981 lovelace, from the existing disposable wallet;
- final fresh audit at Midnight finalized height 451266: 33 / 33 VERIFIED, all four chains complete, all outcomes agreeing with the reference evaluator, depths 86–165 (provider-observed, not finality);
- no new Midnight transactions.

The final review fixed two coordinator edge cases (expiry replacement now spends the same inputs; an expired attempt found on chain is adopted). It also hardened source independence (verified block cache, live state binding, continuity checks, bounded backoff and pacing for the indexer HTTP 403 episodes, whose cause the provider did not state).

Final regression:
- install, typecheck, lint, build, database, integration and 12 e2e all pass;
- unit tests: shared 18, web 3, api 6, cardano 36;
- M02 checks: 86 / 19, address gate, ledger 49 checks with 41 proofs;
- M03 source adapter: 41 / 41;
- the M01 `verify:ledger` diagnostic exits 2 (EX-01 unchanged).

**M02 delivered.** The `procurement.compact` contract has one tender per contract and eight circuits. Key properties:
- immutable rules and a frozen test registry of up to 16 suppliers;
- v2 commitments bound to the contract's own `kernel.self` address;
- authorization by secret possession;
- ledger-time deadlines;
- deterministic 16-slot evaluation that picks the lowest eligible revealed bid, ties broken by earliest accepted index;
- a bigint TypeScript reference evaluator that agrees with the contract.

Local validation: 86 generated-contract checks, 49 ledger checks with 41 genuine proofs, 19 publication checks, and an address-binding positive and spoof negative.

**Public evidence.** There are 60 finalized `SucceedEntirely` Preview transactions across four scenarios:
- primary laptops: B awarded at 1650000000 LKR cents;
- 16-supplier tie: index 3 won;
- empty: NO_AWARD;
- withheld: NO_AWARD.

Maintenance authority is revoked on all four contracts (zero members, threshold one). These results were independently re-audited at finalized height 450012. Details and hashes are in [M02_EVIDENCE.md](M02_EVIDENCE.md).

**Closeout validation (2026-12-08, local).** All passed:
- frozen install, typecheck, lint and build;
- 34 unit tests and 12 Playwright tests;
- database/schema check and compiled API integration;
- 86 generated-contract checks and 19 publication checks;
- address gate (positive plus spoof rejected);
- 49 ledger checks with 41 genuine proofs, including full 16-slot capacity.

No public transactions were sent for this closeout.

**Preserved exceptions and limitations:**
- **EX-01:** standalone mutated-proof verification still exits 2; network execution is accepted, standalone cryptographic verification is not.
- **EX-02:** the original delayed public rejection reason is unresolved. M02 deadline negatives are local-ledger and client-over-public-state checks, not public-node rejections.
- `cancel` and `advance` are tested locally only.
- Supplier enrollment and credentials are a manually trusted test registry; enrollment challenge signing is not implemented.
- Suppliers can withhold reveals.
- Awarding depends on buyer acknowledgment.
- Ledger time is approximate.
- The local prover is trusted.
- The authenticated encrypted vault and backup are implemented in the browser (M05, conditionally accepted) but not independently reviewed; M02 test inputs remain restricted plaintext fixtures.
- Publication is a client-side gate.
- Immutable contracts cannot be migrated.
- The pinned toolchain (compiler 0.36.1, Midnight.js 5.0.1) predates the 2026-12-04 support matrix.
- Cardano depth is provider-observed through Koios (single provider), not absolute finality. Anchors prove publication of evidence digests only.
- No production security audit has been performed.

Since M05 (conditionally accepted), the portals consume the read-only M04 API and the Supplier vault stores bid material encrypted in the browser. No portal connects to a live wallet or submits transactions; see [M05_EVIDENCE.md](M05_EVIDENCE.md) and [M06_HANDOFF.md](M06_HANDOFF.md).

**Next work.** M06 needs separate authorization; read [M06_HANDOFF.md](M06_HANDOFF.md), which lists the transferred requirements, the official Lace wallet setup information and the exact owner actions. Wallet validation requires the owner to install Lace in a separate test Chrome profile and create a new test wallet, which itself needs M06 authorization. Locally: `pnpm db:up`, `pnpm index:setup`, `pnpm dev`. `pnpm index:sync` and `pnpm verify:refresh` are read-only, provider-dependent operator commands.

Do not rerun `audit-anchor.mjs run`: all 33 anchors are confirmed. The journal in the ignored `wallets/m01-cardano-preprod/audit/` and the on-chain idempotency check stop any duplicate.

Read-only re-verification (after `pnpm --filter @tendershield/cardano-feasibility build`):
- `node packages/contracts/midnight/src/procurement/audit-verify.mjs` runs fresh. It makes about 700 paced indexer requests, so avoid repeated runs.
- `--cached` uses the verified block cache.

## M02-C public validation checkpoint — 2026-12-08

The authorized M02-C run on Midnight Preview completed on 2026-12-07 with the existing disposable wallet. It produced **60 public transactions, all `SucceedEntirely`**, across four scenarios. On 2026-12-08 the read-only `preview-audit.mjs` re-checked every one against canonical finalized blocks at height 450012. It also confirmed revoked maintenance authority, locked operations, on-chain rules, and agreement with the bigint reference.

- **Primary laptops** (`4d0f438a…28b6`): AWARDED to **B at 1650000000 LKR cents**. The ineligible lower-priced C was rejected by client controls over the retrieved state and never revealed.
- **16-supplier capacity** (`784afaec…1d62`): equal lowest bids at indices 3 and 9, revealed in reverse order. **Index 3 won.**
- **Empty** (`dfa752e0…979a`) and **withheld** (`9fb39772…5630`): both reached NO_AWARD.
- Private-encoding scan of all transactions and final states: 0 matches.

Negative controls (late, duplicate, altered opening, cross-contract replay, unauthorized, terminal-state) ran as generated-client checks over real public state. They are not public-node rejections. EX-01/EX-02 are unchanged.

On 2026-12-08, typecheck, lint, unit tests (34), 86 generated-contract checks and 19 publication checks passed again. Full hashes, timings and limitations are in [M02_EVIDENCE.md](M02_EVIDENCE.md) under "M02-C public results".

At the time of this checkpoint, M02 was functionally complete pending owner/architect acceptance review. It was then committed as `f2c3534` and `45bdf47`, and pushed in PR #4. The following have not started: Cardano audit anchoring of procurement events (M03), procurement APIs (M04), wallet/portal UI (M05), integration (M06) and submission materials (M07). The UniHack submission deadline is 2026-12-14 12:00 Asia/Colombo.

The M02 local checkpoint below is historical; its "no M02 public deployment/transaction" statement is superseded by this section.

## M02 local implementation checkpoint — 2026-12-07

M01 integrated develop `4fca8c0c96145d6bb7b922e9edf1214e7b67fb79` and post-merge CI 47744892725 were verified successful. The owner subsequently authorized M02 local implementation on `feature/m02-procurement-contract`, without commits, pushes, public transactions or later milestones; this supersedes earlier no-M02 authorization statements below.

The separate procurement contract implements immutable rules/frozen registry, authoritative kernel.self address-bound v2 commitments, secret-possession authorization, full lifecycle, deadline predicates, accepted-order slots and deterministic evaluation. Eight circuits compiled. Local validation: 86 generated-contract checks, 49 ledger execution checks with 41 genuine proofs, 19 publication/preparation checks, and address-context positive/spoof rejection. Primary laptop demo selects B at 1650000000 LKR cents; separate ties and full 16-slot evaluation agree with the bigint reference. Full evaluation proof took 588 ms / 3852 bytes in the recorded local run.

All eight application regression commands passed (34 unit tests, 12 browser tests). Original M01 diagnostics remain operational; standalone mutated-proof verification still exits 2 and two direct VM cases remain blocked. No M02 public deployment/transaction occurred. EX-01/EX-02 remain unchanged; M02 acceptance requires subsequent genuine public-network validation. Private encrypted persistence is specified via interfaces/requirements, not delivered or represented as secure storage. Publication remains an explicitly tested client trust boundary.

Read [M02_EVIDENCE.md](M02_EVIDENCE.md) and packages/contracts/midnight/src/procurement/README.md for commands, complete measurements, limitations and the proposed public validation plan. Work remains unstaged/uncommitted; no M03+ work is authorized. The next assignment should separately authorize reviewed M02 public validation using the existing disposable wallet, not new wallets or Cardano execution.

## Final conditional M01 acceptance — 2026-12-06

The owner approved conditional competition MVP acceptance, subject to successful final repository validation and integration into develop. EX-01 accepts genuine proof generation/public-network execution while standalone completed-proof verification remains failed/unsupported. EX-02 provisionally accepts the ledger-time mechanism while the original delayed public rejection reason remains unresolved; contract-specific M02 validation is required. Individual experimental classifications are unchanged.

Authoritative documents: [M01_ACCEPTANCE_EXCEPTIONS.md](M01_ACCEPTANCE_EXCEPTIONS.md), [M02_ENGINEERING_CONTRACT.md](M02_ENGINEERING_CONTRACT.md), and [M02_HANDOFF.md](M02_HANDOFF.md). The owner approved the explicit immediate-reveal privacy amendment, frozen 16-supplier test registry, v2 commitment, deterministic evaluation and verified client publication gate. M02 has not started. Historical proposals/checkpoints below are preserved, superseded where inconsistent with this acceptance.

Final local validation passed all eight required commands (28 unit tests, 12 E2E tests), plus applicable local security controls. Two VM diagnostics remain blocked and standalone verification retains exit 2. Exact new-commit remote CI and integration remain separate pending observations.

Current authorization permits two final checkpoint commits, push of feature/m01-blockchain and a PR targeting develop only after successful feature CI. No merge, main/develop mutation or M02 implementation is authorized. Final merged develop SHA will be established by later authorized integration, not invented in these documents.

Updated 2026-12-06 (Asia/Colombo).

## M01-E targeted closure — 2026-12-06

Recovered signed intent TTLs show the delayed attempt failed before transaction expiry; exact node receipt/rejection remains unresolved. Local LedgerState.apply controls reject prepared transactions at/after the deadline with a time-read mismatch and accept the before-deadline control. Revoked Preview authority remains zero members / threshold one / counter three; all four keys match. Former-key restoration fails locally. Ten prior public transactions were rechecked at finalized height 424385; no new public transactions were sent.

Standalone mutated-proof verification still fails (exit 2). Review [M01_ACCEPTANCE_EXCEPTIONS_PROPOSED.md](M01_ACCEPTANCE_EXCEPTIONS_PROPOSED.md), [M01_D_MATRIX.md](M01_D_MATRIX.md) and the concrete [M02 engineering proposal](M02_ENGINEERING_CONTRACT_PROPOSED.md). Acceptance exceptions and the immediate-reveal disclosure requirement amendment require explicit owner/architect approval. M01 is provisionally supported, not fully accepted; M02 has not started. No Git mutations are authorized. Historical checkpoint sections below remain unchanged.

## M01-D feasibility checkpoint — 2026-12-06

The isolated security fixture demonstrated public buyer authorization, two supplier commitments with indices 0/1, a matching reveal preserving index 0, and post-deadline finalization. A separate expired fixture demonstrated verifier-key removal/restoration and maintenance revocation to an empty committee with threshold one. The original arithmetic contract and Cardano anchor remain unchanged.

Local Compact/proving checks passed 24 cases; five supported ledger time/concurrency cases and three maintenance cases passed separately. Two direct VM diagnostics remain blocked and are superseded for state/time semantics by the supported ledger tests. Full application regressions passed (28 unit tests, 12 browser tests). The standalone mutated-proof diagnostic still exits 2 and is not accepted cryptographic verification. The delayed public submission failed at the provider, but its exact consensus rejection reason is unresolved; no retry was made.

Read [M01_D_MATRIX.md](M01_D_MATRIX.md), the new M01-D section in [M01_EVIDENCE.md](M01_EVIDENCE.md), and [M02_ENGINEERING_CONTRACT_PROPOSED.md](M02_ENGINEERING_CONTRACT_PROPOSED.md). Full M01 acceptance requires architect review, including deadline evidence, enrollment/credential trust, reveal disclosure timing and maintenance/migration policy. No M02 work or Git checkpoint action is authorized. Changes remain unstaged on feature/m01-blockchain at b383268bd581b3f903e8bc3d5baae1ebbf9cb0dc. Historical sections below describe earlier checkpoints.


## M01-C genuine Cardano anchor confirmed — 2026-12-04

The existing disposable Preprod wallet received 10,000 test ADA from faucet transaction `5629c75c69a38f5a2b5946954356bd10ffe2523c04aacfbe4f585522fc45054f`. Exactly one genuine metadata anchor was submitted: `4605cc49cc974f8b2b601ec0a672a90cc7766abfe4a196d5944f2c8835bc080a`. Independently queried transaction/block membership and metadata confirm inclusion in block 5489707 and exact label-65536 digest matching. Actual fee: 176501 lovelace. At 2026-12-04T15:46:39.200Z, observed tip 5489710 was 3 blocks after inclusion. This is provider-observed confirmation, not absolute finality or independent node validation.

All required regressions passed (28 unit tests, 12 browser tests). See [M01_EVIDENCE.md](M01_EVIDENCE.md) for complete public evidence, versions, limitations and proposed commit groupings. The standalone Midnight cryptographic-verification limitation is unchanged. Full M01 acceptance is not claimed; no procurement experiments or M02 work began. All 31 prospective files remain unstaged on `feature/m01-blockchain`; main/develop remain unchanged. Next step: architect review and separate Git checkpoint authorization. Earlier funding blockers below are historical.


## M01-C Cardano preparation — 2026-12-04

Cardano Preprod tooling, deterministic public evidence hashing and seven integrity tests are implemented in `packages/blockchain/cardano`. Mesh 2.0.0 passed live Koios network/protocol/UTxO reads and local synthetic metadata construction/signing. One disposable wallet exists in ignored restricted storage; live balance is zero. **Manual Preprod faucet funding is the external prerequisite. No genuine Cardano transaction has been submitted.** Genuine UTxO selection, fee/output validation, submission, independent inclusion/depth and metadata retrieval remain pending.

See [M01_EVIDENCE.md](M01_EVIDENCE.md) for the public funding address, exact digest, provider lifecycle findings and commands. All required regression commands passed: 28 unit tests and 12 browser tests. Midnight source evidence was revalidated without redeployment or spending; the standalone cryptographic verification limitation remains unresolved. Full M01 is not accepted and M02 has not started. Preserve all unstaged work on `feature/m01-blockchain`; no staging, commits, pushes or main/develop changes are authorized.

After the owner funds the existing wallet, resume the narrowly scoped M01-C genuine anchor flow. Do not create another wallet or treat synthetic signing as consensus validation. Earlier milestone sections below are historical checkpoints.


## M01-B public execution confirmed — 2026-12-03

The existing disposable Preview wallet received 5,000 tNIGHT, independently verified by the indexer and synchronized wallet. DUST registration, minimal contract deployment and a genuine proof-bearing invocation all succeeded. Independently retrieved historical states confirm `accepted: 0 → 1`; all three blocks matched the node's canonical hashes and were below finalized height 380620. The retrieved invocation contains a 3,852-byte proof, and the deployed verifier key matches the compiled key.

Contract: `6473edc4cfb43467f9f1a67bbacdabb918dc010be6e5a748e64294fcd6952a2c`. Deployment hash: `4fc5a9d1995b0297d1f3c72f0e5978a3d2d34eb931671a137ca9a843765c51e6`; invocation hash: `3d2095212db933077f95704268b8eb4f021a3488844d473c4b501e77a4f54ef7`. See [M01_EVIDENCE.md](M01_EVIDENCE.md) for identifiers, fees, block hashes, reproducible commands and limitations.

The bounded public-byte witness scan found no tested direct encoding; this is not a confidentiality proof or procurement implementation. The standalone/WASM verification limitation remains unchanged. All M00 regressions passed. The proof service is stopped after verification. Work remains uncommitted on `feature/m01-blockchain` at `650c62aa027839e9b5d7df6db6eaff1e578788f5`; main/develop are unchanged. Do not repeat deployment/invocation by deleting journals. No Cardano execution or M02 work occurred. Full M01 is not complete; next work requires the separately scoped Cardano and remaining enforcement/privacy feasibility tasks.

Earlier checkpoint statements below, including the faucet blocker, are historical.

## M01-B pre-funding checkpoint — 2026-12-03

Continued authorized uncommitted work on `feature/m01-blockchain` at `650c62aa027839e9b5d7df6db6eaff1e578788f5`. Local genuine transaction proof construction and reference-ledger counter application work, but the altered-proof negative was accepted by WASM `wellFormed`; independent cryptographic verification is **not passed**. The diagnostic exits 2. Upstream feature-gated verifier source and exact experiments are recorded in [M01_EVIDENCE.md](M01_EVIDENCE.md).

Preview RPC identity, indexer HTTP and WebSocket were checked. A disposable Preview wallet exists only in ignored restricted local storage; no funding, DUST registration, deployment or public transaction occurred. The faucet requires manual CAPTCHA completion. Owner instructions and the public address are in the evidence record. Stop at that prerequisite; the public deployment/provider harness remains incomplete. All M00 regression commands passed again. No stage, commit, push or branch-ref changes; M01 remains incomplete and M02 has not started. The proof service is stopped after validation.

The M01-A and M00 sections below are historical checkpoints, including their earlier authorization and no-wallet statements.

## M01-A historical checkpoint — 2026-12-02

The owner authorized local M01-A implementation on `feature/m01-blockchain`, based on validated develop `650c62aa027839e9b5d7df6db6eaff1e578788f5`. Native ARM64 Compact compilation/key generation and genuine local proof generation passed; invalid-input checks passed. Independent completed-proof verification remains outstanding. All M00 regression commands passed anew, including 21 unit tests, 12 browser tests and both API integration scenarios. No wallet creation, deployment or public-network transaction occurred. No files were staged, committed or pushed.

See [M01_EVIDENCE.md](M01_EVIDENCE.md) for exact versions, artifact provenance, reproducible commands, measured results, public-network prerequisites and limitations. The optional proof service is stopped. Next: review the verification limitation and authorize the next feasibility experiment; M01 is not complete and M02 has not started.

The M00 sections below preserve the previous integration handoff; their immediate-task/branch authorizations describe that earlier checkpoint.

## Current checkpoint

M00 — Project Foundation.

M00 is integrated into `develop` and validated. [PR #1](https://github.com/CoinCeylon/TenderShield/pull/1) was merged on 2026-12-02 at 04:45 UTC using a regular merge commit, `cf4896b5d03128141287257fd20d856c51e0d81c`. All three feature commits are preserved. At the implementation integration checkpoint, local develop matched origin/develop and the working tree was clean. The feature branch remains at `6df25c767473b576e5f53ca2875d379b21a13f55`. Main remains unchanged at `2066563afefddb33a202f3ebbe144e8f41ae689f`.

| Evidence | Exact commit | Foundation CI result |
| --- | --- | --- |
| Implementation push | `2378cbf333eb8cf961443a35a515b93332286b42` | [46720150778](https://github.com/CoinCeylon/TenderShield/actions/runs/46720150778), completed / success |
| Documentation push | `6df25c767473b576e5f53ca2875d379b21a13f55` | [46811286349](https://github.com/CoinCeylon/TenderShield/actions/runs/46811286349), completed / success |
| PR #1 | `6df25c767473b576e5f53ca2875d379b21a13f55` | [46811769258](https://github.com/CoinCeylon/TenderShield/actions/runs/46811769258), completed / success |
| Integrated develop push | `cf4896b5d03128141287257fd20d856c51e0d81c` | [46812091835](https://github.com/CoinCeylon/TenderShield/actions/runs/46812091835), completed / success |

Integrated CI job `verify` (143224593119) passed every step, including frozen installation, environment initialization, PostgreSQL readiness, migration, type checking, lint, unit tests, builds, database query, compiled API integration, Chromium installation, E2E and cleanup. This is evidence for the merge commit itself, not an inference from feature CI.

M01 has not started. The implementation integration closeout made no additional documentation commit. The owner subsequently authorized this documentation-only closeout through `docs/m00-closeout` and a PR into develop, conditional on successful checks. No main promotion, branch deletion or application change is authorized.

Read AGENTS.md, STATUS.md, ROADMAP.md, ARCHITECTURE.md,
REQUIREMENTS.md, SECURITY.md, DECISIONS.md and M00_VERIFICATION.md
before further work.

## Resume locally

From the repository root:

```sh
source "$HOME/.nvm/nvm.sh"
nvm use
pnpm install --frozen-lockfile
pnpm env:init
pnpm db:up
pnpm db:migrate
pnpm dev
```

The environment initialization script preserves an existing .env.

The current development machine uses PostgreSQL port 5433 because
port 5432 is occupied. Fresh installations default to 5432.

Frontend: http://127.0.0.1:5173
API: http://127.0.0.1:4000

## Verification commands

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm db:check
pnpm test:integration
pnpm exec playwright install chromium
pnpm test:e2e
```

All listed commands passed locally during M00 acceptance.
Unit tests: 21/21.
Browser E2E: 12/12.
Both compiled API integration scenarios passed.

## Immediate task

Integrate this documentation through the authorized docs/m00-closeout PR after successful checks; no direct develop commit or push is authorized. See M01_HANDOFF.md for the complete next-milestone handoff. M01 remains unstarted.

## Next milestone: M01 — Blockchain Feasibility

After M00 integration and explicit owner authorization:

1. Create feature/m01-blockchain from updated develop.
2. Verify official Midnight and Cardano documentation.
3. Establish a compatible Apple Silicon development environment.
4. Pin compatible compiler, SDK, proof server and network versions.
5. Compile a minimal Compact contract.
6. Generate a genuine zero-knowledge proof.
7. Deploy and execute the contract on a supported test network.
8. Submit and independently verify a genuine Cardano metadata transaction.
9. Investigate contract deadline and authorization capabilities.
10. Record actual evidence, technical limitations and reproducible commands.

M01 is a feasibility milestone, not full TenderShield contract
implementation.

## Restrictions

- Test networks only.
- Never expose private keys, seed phrases, API credentials or bid secrets.
- Never fabricate proofs, transactions or test results.
- Do not introduce paid resources or production deployments.
- Do not begin M02 until M01 feasibility has been reviewed.
- Do not stage, commit, push, create/merge PRs or delete branches without owner authorization.
- Preserve the approved architecture unless a documented feasibility
  result requires a reviewed change.

No blockchain functionality has been validated yet.
