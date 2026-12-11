# M06 engineering handoff — integration and security

> **RESUME POINT — 2026-12-11, M06-C Step 8A (authoritative scope after any context loss).**
> - **Accepted:** Steps 1–7 and **Step 7A** (five frontend corrections; M06_EVIDENCE.md §21.21). Step 7A was accepted on 2026-12-11.
> - **Authorized now, Step 8A ONLY:**
>   - a full-branch engineering, security and exclusion review against `develop`, and a clean-checkout reproducibility assessment;
>   - full local validation; documentation;
>   - **two** reviewed commits on `feature/m06-live-integration`:
>     1. `fix: correct verification coverage and procurement UI semantics` (Step 7A source, shared/API, tests, integration script);
>     2. `docs: record M06 live lifecycle and dual-chain verification closeout`;
>   - a fast-forward push of that branch only; feature-branch CI; **creating** the PR into `develop`; observing PR CI.
> - **Not authorized:**
>   - merging the PR (Step 8B), auto-merge, any change to `develop` or `main`, competition release (Step 8C);
>   - blockchain transactions, signing or wallet operations, `verify:refresh`, provider scans, active-database mutations;
>   - new dependencies, features or unapproved fixes; grant activation; private evidence export; history rewrite; force-push.
> - **Baseline before Step 8A:**
>   - **Git:** HEAD and remote `1b107b2bbaf149297d15f5037a212a2f46aafafb`, develop `f85278eb…`, main `2066563a…`, CI 48631713000 success.
>   - **Working tree:** 14 modified files (7 Step 7A sources, `status.test.ts`, `package.json`, 5 docs) plus 3 new test files (`apps/web/src/components/tender.test.ts`, `tests/e2e/m06-verification-semantics.spec.ts`, `tests/integration/verification-coverage.mjs`); nothing staged.
>   - **Active index:** 295 rows (5 tenders, 68 actions, 37 events, 38 anchors, 4 runs including the UNAVAILABLE `cached-4656ebc7…`, 103 verifications, 37 coordination records, cursor 478318).
> - **Remaining after Step 8A:** architect and owner review of the PR; Step 8B (merge) and Step 8C (release into `main`) each need separate approval. Release blockers found in the Step 8A reproducibility review are recorded in M06_EVIDENCE.md §21.22.

> **Update 2026-12-10:** M06-B2 and M06-B3 are accepted; M06-B3 is the first complete live synthetic lifecycle through Lace ([M06_EVIDENCE.md](M06_EVIDENCE.md) §19–§20). The remaining M06 integration work (index registration and Cardano anchoring of that tender) is planned in [M06C_PLAN.md](M06C_PLAN.md). Step 1 (live-source configuration, verification integration, privacy wording) and Step 2 (commit, push, CI; `d7daea9`, run 48557192223 success) were accepted on 2026-12-10, and the Step 3 registration dry run was accepted; the Step 4 backup was accepted, Step 4A/4B added and committed the pre-import evidence pin, Step 4C registered the M06-B3 tender in the local index with the pinned command (accepted), Step 5 reviewed the anchor plan and ran a local, unsubmitted preflight (accepted), Step 5A implemented the anchor-plan pin and LIVE transaction safety (accepted), and Step 5B reviewed, corrected and committed it (accepted), Step 6 anchored the four M06-B3 events on Cardano Preprod, all confirmed (accepted), Step 7 synchronized the index and verified all 37 events (37 / 37 VERIFIED) after one controlled retry of an interrupted verification (accepted), and Step 7A implemented the five pre-release frontend corrections locally ([M06_EVIDENCE.md](M06_EVIDENCE.md) §21.10–§21.21); Step 7A is accepted; Step 8A (review, commits, push, PR into `develop`) is recorded in §21.22, and merge (8B) and release (8C) need separate approval.
>
> **Update 2026-12-09:** M06-A is implemented and reviewed (uncommitted, awaiting owner acceptance). The owner completed the wallet steps below (Lace validated, 5,000 tNIGHT funded, DUST registered). Results, the exact M06-B transaction plan and the funding requirement are in [M06_EVIDENCE.md](M06_EVIDENCE.md). The text below is the original pre-M06 handoff, kept as history.

Prepared 2026-12-08 at the end of M05 (conditionally accepted). **M06 is not authorized.** This document turns the requirements M05 transferred into a concrete plan. Nothing here is implemented unless it says so. Competition deadline: 2026-12-14 12:00 Asia/Colombo, so the plan puts genuine end-to-end functionality first and keeps the recorded demonstration as a clearly labelled fallback.

Read first: AGENTS.md, STATUS.md, HANDOFF.md, [M05_EVIDENCE.md](M05_EVIDENCE.md), [M04_EVIDENCE.md](M04_EVIDENCE.md), [M02_ENGINEERING_CONTRACT.md](M02_ENGINEERING_CONTRACT.md), [M01_ACCEPTANCE_EXCEPTIONS.md](M01_ACCEPTANCE_EXCEPTIONS.md) and SECURITY.md.

## Starting point

- M05 is integrated into develop through its PR (see STATUS.md for the merge commit and CI run). Start M06 on a new `feature/m06-…` branch from that develop commit, only after authorization.
- `.claude/` in the working tree is local tool configuration; it is not gitignored and must never be committed.

## Requirements transferred from M05

| # | Requirement | State at the end of M05 |
| --- | --- | --- |
| 1 | Actual Midnight wallet compatibility | Capability model from connector API 4.1.0 declarations only; no wallet installed or connected |
| 2 | Browser transaction building and proving | Not implemented; progress model only (`lib/transaction.ts`) |
| 3 | Full publication and maintenance verification | Browser check is preliminary (action order only); full verifier exists only in Node (`publication.mjs`, M02) |
| 4 | Genuine user-initiated Preview procurement operations | None; every write control disabled |
| 5 | Independent security and accessibility review | Internal review only; axe-core automated rules pass (M05) |

The exact missing functionality: genuine connector discovery and connection; Preview network validation; wallet capability negotiation; actual browser transaction construction; authoritative commitment computation; application identity derivation; local proving; public artifact retrieval and integrity checking; full deployed configuration verification; finalized maintenance revocation verification; transaction submission and independent confirmation.

## Verified official information (docs.midnight.network, read 2026-12-08)

These statements come from the official documentation pages named; they were read, not tested.

- Wallet: the getting-started guide says to install the **Lace** wallet; prerequisites name Google Chrome. The only store listing found is the Chrome Web Store entry linked from the token guide (`chromewebstore.google.com/detail/lace/gafhhkghbfjjkeiendhlofajokpaflmk`). No other browser is named. (getting-started, getting-started/installation, guides/acquire-tokens)
- Proof server: Lace's proof-server setting is under Settings » Midnight, "Local (http://localhost:6300)", described as the only option currently supported in Lace. The documented image is `midnightntwrk/proof-server:9.0.2` on port 6300, which matches this repository's `infrastructure/compose.midnight.yaml`. (guides/acquire-tokens, guides/networks-and-environments)
- Test tokens: the Preview faucet is `https://faucet.preview.midnight.network/` (an alternative operator faucet is also listed); request to the unshielded `mn_addr_…` address; requests are rate limited. DUST is generated in Lace with "Generate tDUST" after registering tNIGHT, on test networks only. (guides/acquire-tokens)
- Network ids: the networks guide lists `preview`, `preprod`, `mainnet` and `undeployed`. Preview endpoints: node `https://rpc.preview.midnight.network`, indexer `https://indexer.preview.midnight.network/api/v4/graphql`. Preview was relaunched as a new chain on 2026-11-07. (guides/networks-and-environments)
- Connector API: the reference page is headed `@midnight-ntwrk/dapp-connector-api v4.0.1`; the release notes list **4.1.0** as latest (2026-11-05), published under the `@midnightntwrk` scope with the old scope as a transitional alias. Wallets report their own `apiVersion` and DApps should semver-check it. (api-reference/dapp-connector, relnotes/dapp-connector-api)
- Toolchain: the installation page lists tested versions "since 4 December 2026" as Compact toolchain 0.37.0, Midnight.js 6.0.0 and proof server 9.0.2. This repository pins compiler 0.36.1, Midnight.js 5.0.1 and proof server 9.0.2.

**Not documented (unknown until tested):** the connector `apiVersion` Lace reports; the exact string Lace accepts in `connect()` for Preview (the documented network id is `preview`; M05 uses it); a Lace create/restore or network-selection walkthrough; whether Lace's current release works with DApps built on Midnight.js 5.0.1.

## Exact owner actions for wallet validation (need M06 authorization)

Creating a wallet is not authorized under M05. Once M06 authorizes it:

1. Create a **separate Chrome profile** used only for testing. Do not import, reuse or expose the existing disposable M01–M03 wallet or any of its secrets.
2. In that profile, install Lace from the Chrome Web Store listing above. Check that the publisher and listing are the ones linked from docs.midnight.network.
3. Create a **new** test wallet in Lace. Record the recovery phrase offline yourself; never paste it into chat, the repository, the application or any file.
4. In Lace, select the Midnight **Preview** network (menu wording unverified), and set Settings » Midnight » proof server to Local `http://localhost:6300`.
5. Start the local proof server: `docker compose --env-file .env -f infrastructure/compose.midnight.yaml up -d --wait`.
6. Request tNIGHT from the Preview faucet for the wallet's unshielded `mn_addr_…` address (the faucet may need a manual CAPTCHA). Then use "Generate tDUST" in Lace. Test tokens only; no real funds.
7. Start the application (`pnpm db:up`, `pnpm index:setup`, `pnpm dev`), open `/wallet`, and press "Connect (read-only)". Report the detected name, `rdns`, `apiVersion`, the connection status and network id shown, and any error code.
8. Live Preview transactions (step B below) need a separate, explicit authorization.

## Implementation plan (recommended order)

### A. Wallet connection (requirement 1). Small; do first.
- Record the real `apiVersion`, `getConnectionStatus()` result and `getConfiguration()` (indexer, node, network id) from Lace. Adjust `EXPECTED_NETWORK_ID` and `SUPPORTED_CONNECTOR_MAJOR` only on evidence.
- Add `@midnightntwrk/dapp-connector-api` as a pinned dev/type dependency only if it is needed for types; the repository uses Midnight.js 5.0.1, whose connector proof provider pins 4.1.0. Do not upgrade to Midnight.js 6 unless 5.0.1 is shown to be incompatible with Lace.
- Tests: discovery, version gating, wrong-network refusal and APIError codes, using a connector double **only in tests**.

### B. Browser transaction building and proving (requirements 2 and 4)
- Serve the compiled procurement contract's prover keys, verifier keys and ZKIR as static public artifacts. Pin their SHA-256 digests in source, and verify each download against them before use (public artifact retrieval and integrity checking).
- Implement a `KeyMaterialProvider` over those artifacts and obtain the proving provider with `getProvingProvider(keyMaterialProvider)`. Proving runs through the local proof server configured in Lace.
- Compute the v2 commitment and the supplier/buyer application identity in the browser with the compiled contract runtime (`@midnight-ntwrk/compact-runtime` matching the pinned compiler). Add golden-vector tests that reproduce the M02 Node vectors exactly **before** any network use.
- Build the calls (supplier `submit`/`reveal`; buyer `publish`, `evaluate`, `award`/`noAward`) with Midnight.js 5.0.1, balance and submit through the connector, and drive `lib/transaction.ts`. Mark FINALIZED only after the Preview indexer independently shows the transaction in a finalized block with the expected contract state; keep the refusal to finalize a different hash.
- Load opening material only from the M05 vault; never send it to the API. Keep the production path free of mock-success fallbacks.
- Minimum genuine end-to-end target for the competition: one new Preview tender (buyer), one supplier commitment and reveal, evaluation, then anchoring by the existing operator flow. Every one of these steps needs authorization.

### C. Full publication and maintenance verification (requirement 3)
- Port the M02 Node publication verifier to the browser, or serve its result from a reviewed verifier: read the deployed contract state from the Preview indexer and check the constructor configuration (rules digest, registry, deadlines), the expected verifier keys, the finalized `ContractUpdate` that revoked maintenance (empty committee), and that no later maintenance action exists.
- Replace the M05 preliminary check as the gate for every write control. Keep it fail-closed: missing evidence or provider failure means refuse.

### D. Security and accessibility review (requirement 5)
- Content Security Policy and security headers (no inline script; `connect-src` limited to the API, the Preview indexer/node and the local proof server).
- Dependency review: M05's `pnpm audit` found no advisory in the web app tree; 26 advisories sit in transitive dependencies of the Cardano (`@meshsdk` → `undici`, `ip-address`, `@fastify/busboy`), Midnight (`@effect/platform`) and database (`prisma` → `effect`) packages, which run in operator tooling, not in the browser. Assess them; do not upgrade blindly.
- Independent review of the vault (KDF parameters, AAD scheme, backup limits, IndexedDB atomicity) and of the new transaction code.
- Manual assistive-technology pass (keyboard plus a screen reader) on the write flows; rerun axe-core.

### E. Operations and demonstration (feeds M07)
- Before a demonstration, an operator runs `pnpm index:sync` and `pnpm verify:refresh` so the Auditor shows a recent FRESH run; the UI never triggers scans.
- Demo script: Home → Auditor overview → primary tender (outcome beside reference, timeline, digest recomputation) → withheld tender (unrevealed bid, no award) → Supplier vault (synthetic bid, encrypted backup) → live flow if B is complete, otherwise the recorded demonstration explicitly labelled as recorded → Wallet page.
- Refresh `docs/screenshots/m05/` after any change to timestamps or UI. State EX-01 and EX-02 and "depth is not finality" plainly.

## Constraints that still apply

Test networks only; no mainnet, no real funds or paid resources. New wallets and new public transactions only with explicit authorization. Midnight decides outcomes; PostgreSQL and the browser never select a winner. No private witnesses or opening material in the backend. No automatic Cardano anchor submission. No commits, pushes or PRs without explicit owner approval.
