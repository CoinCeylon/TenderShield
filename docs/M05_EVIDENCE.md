# M05 evidence — functional frontend portals

Implemented 2026-12-08 on `feature/m05-frontend-portals`, branched from develop at the validated M04 checkpoint `6668af6c26c1c6e8ea07c35c76272f25a65cf26d` (post-merge Foundation CI 48058485665 success).

## Acceptance status — conditionally accepted 2026-12-08

The project architect provisionally accepted M05, and after the final engineering review below it is **conditionally accepted** for the implemented application functionality:

- functional public procurement portals (Auditor, Buyer, Supplier) over the read-only M04 API;
- the Auditor dashboard and evidence inspection;
- Buyer local draft preparation;
- Supplier local bid preparation;
- encrypted bid storage with encrypted backup and restore;
- browser-side evidence digest recomputation (digest matching, not proof verification);
- the recorded demonstration.

M05 does **not** provide live procurement integration. The following requirements remain open and are **transferred to M06** ([M06_HANDOFF.md](M06_HANDOFF.md)):

1. Actual Midnight wallet compatibility (connector discovery and connection, Preview network validation, capability negotiation).
2. Browser transaction building and proving (authoritative commitment computation, application identity derivation, local proving, public artifact retrieval and integrity checking, submission and independent confirmation).
3. Full publication and maintenance verification (deployed configuration and finalized maintenance revocation).
4. Genuine user-initiated Preview procurement operations.
5. Independent security and accessibility review.

Every live write control remains disabled. EX-01 and EX-02 are unchanged.

M05 delivers the React application: an Auditor portal over the M04 read-only API, Buyer and Supplier public-data experiences, an encrypted client-side bid vault, a Midnight wallet compatibility investigation with a capability model, and a guided demonstration of the recorded evidence. **No new Midnight or Cardano transaction was created.** Live wallet-backed transactions are **not** implemented: every write control is disabled with its reason.

## Final engineering review (2026-12-08)

The review covered the source, tests and the 26 screenshots against M05_HANDOFF, M02_ENGINEERING_CONTRACT, M04_EVIDENCE, SECURITY and ARCHITECTURE. Genuine defects were corrected narrowly; there was no redesign.

| Area | Finding | Correction and test |
| --- | --- | --- |
| Vault restore/import | Not atomic: the vault metadata or earlier records could be written before a later record failed; same-key import added records one by one | All records are validated, authenticated and (for restore) re-encrypted in memory first, then written with one atomic `writeBatch` (one IndexedDB readwrite transaction over both stores; any failed add aborts all). Tests: tampered record, malformed record, concurrent writer and locked vault leave storage untouched |
| Hostile backups | No bound on PBKDF2 iterations (a crafted file could hang the tab), file size, record count or salt length; inner records not shape-checked | Limits: iterations 100,000–5,000,000, file ≤ 1 MiB (also checked in the UI before reading), ≤ 1,000 records, 16-byte salt. Every record must have the supported version, a valid `midnight-preview` context and an id bound to that context; duplicates are rejected. Tests for each |
| Vault passphrase | Not Unicode-normalized, so the same passphrase typed differently could fail on another device | NFC normalization before key derivation; test with composed and decomposed characters |
| Vault metadata | A corrupted stored salt or iteration count could throw an untyped error or derive with unsafe parameters | Reported as tampered vault metadata; tests for altered salt, invalid salt and altered key check |
| Historical verdicts | With freshness UNAVAILABLE or STALE, per-event VERIFIED badges kept the success tone and could read as current | `verdictDisplay`: such results are prefixed "Last completed run" / "Last run (stale)" in a neutral tone with "not current confirmation"; RECORDED results are prefixed "Recorded run". Unit test plus a Playwright outage assertion |
| Hardcoded values | "These four tenders", "the 33 procurement audit events" and "All tenders currently indexed are recorded" were fixed text | Replaced with API values or wording conditional on the indexed evidence classes |
| Publication gate wording | "Revocation evidence present" could be read as an authorization | Renamed "Preliminary publication check (action order only)", badge "Order consistent — not a verification"; the result type carries `authorizesWrites: false`; the summary states it does not establish immutability or configuration |
| Missing verification row | Labelled "Verification unavailable", easily confused with the UNAVAILABLE verdict | "No verification result" |
| Local drafts | Loaded from `localStorage` without validation | Malformed entries are dropped; test |
| Accessibility | axe-core found four rule failures (see below) | Fixed |

Confirmed without change: the browser never decides an outcome (the contract outcome is shown as authoritative, the browser reference evaluation is informational); events and verification rows are both ordered by sequence with the same page window, so the timeline join is correct; recorded supplier and buyer identities are never presented as the user's; reveal preparation and bid preparation never claim a submission; all Buyer and Supplier write controls and the wallet "ready" state remain unreachable.

## Architecture

```
apps/web (React 19, react-router 7, Tailwind 4 + a small CSS design system; no UI framework added)
 ├─ lib/api.ts        typed GET-only client for the five M04 endpoints; every body parsed by the shared strict zod schemas
 ├─ lib/useApi.ts     AbortController per request; stale responses cannot overwrite newer ones
 ├─ lib/digest.ts     browser port of the M03 canonical encoding + WebCrypto SHA-256
 ├─ lib/status.ts     text/tone/explanation for every freshness, verdict, provider, phase and coordination value;
 │                    browser re-run of the shared bigint evaluateReference (informational)
 ├─ lib/vault/        EncryptedBidStore implementation: IndexedDB + WebCrypto PBKDF2 → AES-GCM
 ├─ lib/wallet.ts     DApp connector discovery (window.midnight) and capability states
 ├─ lib/transaction.ts transaction progress model (never final from a submission response)
 ├─ lib/gate.ts       client publication-gate evidence check over the public action order
 └─ lib/draft.ts      local tender draft validation (integer cents, Unix seconds, padded Bytes<32>)
```

Private bid material never leaves the browser: the API client sends only fixed paths, a validated 64-hex contract and numeric pagination. No new `VITE_` variable was added; the only one remains the public API origin.

## Routes and screens

| Route | Screen |
| --- | --- |
| `/` | Overview: purpose, how a tender works, the three portals, live summary statistics from `/api/audit/summary` |
| `/auditor` | Audit overview: tenders, events, indexed Midnight actions (summed from detail views), anchors, freshness, verdict breakdown, provider status, M01 feasibility anchor (separate), trust model with EX-01/EX-02 |
| `/auditor/tenders` | Paginated tender list with client-side search and lifecycle filter over retrieved data |
| `/auditor/tenders/:contract` | Tender detail: lifecycle stepper; rules and registry; bids; outcome verification; audit evidence timeline with browser digest recomputation; Midnight actions |
| `/buyer`, `/buyer/tenders/:contract` | Buyer workspace and tender view with disabled, explained buyer actions and the publication-gate check |
| `/buyer/drafts/new` | Local tender draft preparation with validation and a contract configuration preview |
| `/supplier`, `/supplier/tenders/:contract` | Supplier workspace, discovery and tender view with disabled supplier actions |
| `/supplier/vault` | Encrypted vault: create/unlock/lock, bid preparation, prepared bids, reveal preparation, encrypted backup and restore |
| `/demo` | Guided demonstration of the recorded tenders (8 steps), primary scenario by default |
| `/wallet` | Connector discovery, capability state, transaction progress model and compatibility findings |

The shell provides branding (an original shield mark in SVG), responsive navigation with a mobile menu, Midnight Preview / Cardano Preprod network indicators, the API connectivity status, a persistent "public read-only data, no sign-in" context bar, breadcrumbs, and loading, empty, unavailable and error states. Choosing a portal does not authenticate anyone.

## Design system

Light surfaces (`#F1F5F9`, white panels), restrained navy navigation (`#0F172A`), teal accent (`#0D9488`/`#0F766E`), blue for information and focus (`#2563EB`). One type scale, 6 px radius, tabular numerals for amounts, monospace hashes abbreviated visually only (full value in the title, `data-full`, assistive label and copy control). Status badges always carry text. Tables collapse to labelled cards below 860 px. No gradients or decorative animation (the loading skeleton shimmer is disabled under `prefers-reduced-motion`).

## API integration (genuine)

Verified against the populated local index (`pnpm db:up`, `pnpm index:setup`, `pnpm dev`): the import reported 4 tenders, 60 actions and 33 events unchanged, and the journal 33 records CONFIRMED. The application displayed:

- four recorded demonstration tenders (2 awarded, 2 no award), 0 live;
- 33 audit events (4 created, 21 bid committed, 4 closed, 2 awarded, 2 no award) and 60 indexed Midnight actions;
- 34 Cardano anchors, with the M01 feasibility anchor `4605cc49…bc080a` shown separately;
- 33 / 33 VERIFIED from the last completed run (live, 2026-12-08 11:53 UTC, Midnight finalized height 451682, Cardano tip 5504853), freshness FRESH at the time of capture;
- the primary contract outcome: bid #1, LKR 16,500,000.00, with browser reference agreement; slot #2 shown as "Private (not revealed)".

Errors are typed (`network`, `invalid-response`, `http` with status/code/request id, `aborted`) and rendered as explicit states. HTTP 400/404/405/500/503 have specific messages; a schema failure is "Response rejected" and nothing is shown in place of the data. No request triggers a chain scan.

## Freshness and verification behaviour

All five freshness statuses and all five verdicts render with text labels and explanations. RECORDED is never labelled live. UNAVAILABLE is a prominent alert stating the failed attempt time and the earlier completed run's own timestamp ("not current confirmation"). A verdict of UNAVAILABLE is never shown as "not found". Provider refusals are "provider unavailable"; no HTTP 403 is called rate limiting. Cardano depth is always "observed … not absolute finality". EX-01 and EX-02 are stated in the trust panel.

## Browser-side digest recomputation

`lib/digest.ts` ports `canonical` from `packages/blockchain/cardano/src/anchor.ts` with identical semantics (strings via `JSON.stringify`, safe integers only, arrays in order, plain objects with code-unit-sorted keys; booleans, null and non-integers rejected) and hashes with WebCrypto SHA-256. The Auditor's "Recompute digests in this browser" compares the result with the event digest, the verifier's expected digest and every anchor's metadata digest. It is labelled evidence digest matching, not zero-knowledge proof verification.

- Golden vectors: `apps/web/src/lib/fixtures/audit-golden-vectors.json` holds 33 `{payload, digest}` pairs generated once by the M03 `buildPayload` from `recorded-snapshot.v1.json`. The browser implementation reproduces all 33.
- Real stack: 7 / 7 events of the primary tender matched in the browser.
- A tampered payload, an altered recorded digest (all 33 vectors) and a digest from a different event are reported as mismatches; field order does not change the result; keys sort by UTF-16 code unit as in M03; plain `JSON.stringify` renderings do not reproduce the digest; booleans, null, undefined, bigint, NaN, non-integers, Dates and Maps are rejected (unit and Playwright tests).

## Buyer and Supplier capabilities

**Buyer:** workspace statistics, tender list and detail (rules, deadlines, registry, bids, outcome, evidence), lifecycle stepper, and a local draft form. The form separates off-chain labels (title, description) from contract-enforced fields (budget, deadlines, minima, registry), converts LKR to integer cents without floating point, converts deadlines to Unix seconds, encodes organisation and attestation references as zero-padded `Bytes<32>`, rejects duplicate identities/organisations, ceilings below minima, reveal ≤ submission and a submission deadline under 15 minutes away (a UI margin, not a contract rule). Drafts are public configuration in `localStorage`; saving deploys nothing. Publish, advance, evaluate, award and cancel controls are disabled with reasons. There is no winner override and no editing of published rules.

**Supplier:** discovery, eligibility requirements and windows, public participation, recorded results, and the vault workflow. Bid preparation checks the amount against the budget, claims against the minima and the identity's approved registry ceilings, and that the identity is in the registry. It generates a fresh 32-byte nonce (shared `newPrivateBid`) and can generate a 32-byte application secret locally. Preparing a bid stores it encrypted and is labelled "not submitted; no blockchain commitment exists". Recorded supplier identities are never presented as the user's.

Commitment computation itself is not done in the browser: the v2 commitment uses Compact `persistentCommit` from the compiled contract runtime, which is not validated in the browser in M05. Likewise the browser does not derive the supplier identity from the secret; proving would check that binding.

## Encrypted private-state vault

`BrowserBidVault` implements the shared `EncryptedBidStore` interface plus initialize/unlock/lock/list/remove/restore.

- Key derivation: PBKDF2-HMAC-SHA-256 over the NFC-normalized passphrase, 600,000 iterations by default (accepted range 100,000–5,000,000 for tests and imported backups), 16-byte random salt, non-extractable AES-GCM-256 `CryptoKey` held only in memory while unlocked.
- Records: format `TenderShield.bid-record.v1`, fresh random 12-byte IV per encryption, AAD = canonical `{format, id, context}` where context is network, contract, tender and supplier identity. Record id = SHA-256 of the canonical context. Existing records are never overwritten (one commitment per identity).
- Wrong passphrase: detected with an encrypted key-check value.
- Backup: `TenderShield.vault-backup.v1` = KDF parameters + key check + all records re-encrypted with a separate IV and AAD. Restore needs the passphrase; on a fresh profile it adopts the backup's KDF parameters, into an existing vault it re-encrypts under the current key and skips records already present. Restore and import are all-or-nothing (one atomic write after every record is validated and authenticated). Untrusted backups are bounded: ≤ 1 MiB, ≤ 1,000 records, iterations ≤ 5,000,000, 16-byte salt, supported record version, context-bound ids, no duplicates.
- Persisted: ciphertext, IVs, salt, iteration count and the public context. Never persisted: the passphrase, derived key, amounts, claims, nonces or secrets — not in localStorage, sessionStorage, URLs, API requests, logs or telemetry (the app has none).

Limits: JavaScript cannot guarantee memory erasure (decrypted bytes are zero-filled where practical and references dropped on lock/hide). Encryption does not protect against malicious extensions, compromised application code or an untrusted prover. The context (contract, tender, supplier identity) is stored in clear as authenticated data, so a local attacker can see which tenders a browser prepared bids for. No security certification is claimed.

Tests (`vault.test.ts`, 17 tests, synthetic material only): round trip; only ciphertext stored (amount, nonce, secret and passphrase absent); unique salts and IVs; wrong passphrase; locked access; tampered ciphertext, IV and authenticated context; tampered vault metadata; another vault's record rejected; record isolation and no overwrite; NFC passphrase; backup export and restore on a fresh profile; wrong backup passphrase; restore into a different-key vault keeping existing records; same-key import with added/skipped counts; corrupted, weak-KDF, excessive-KDF, oversized, wrong-version and non-JSON backups; unsupported record version, unbound id, invalid context, non-Preview network and duplicate records; a tampered record, a locked vault and a concurrent writer each leave storage untouched; `fetch` never called. The IndexedDB `writeBatch` itself runs only in the browser and is exercised by the Playwright vault test; its abort-on-error atomicity relies on IndexedDB transaction semantics. Playwright additionally inspects localStorage, sessionStorage, cookies, the URL and both IndexedDB stores after preparing a bid, and every request URL and body.

## Wallet compatibility findings

Sources: npm registry metadata and the published declaration files of `@midnightntwrk/dapp-connector-api@4.1.0` (`dist/api.d.ts`, `dist/globals.d.ts`, `dist/errors.d.ts`, README) and `@midnight-ntwrk/midnight-js-dapp-connector-proof-provider@5.0.1` (`dist/index.d.ts`), read on 2026-12-08.

- `midnight-js-dapp-connector-proof-provider@5.0.1` depends on `@midnightntwrk/dapp-connector-api` **4.1.0** (note the `@midnightntwrk` scope), together with `midnight-js-types`, `-utils` and `-protocol` 5.0.1. This is the connector version compatible with the pinned Midnight.js 5.0.1. Neither package is installed in the repository; no dependency was added or upgraded.
- Discovery: `window.midnight` is a record of `InitialAPI` objects `{ rdns, name, icon, apiVersion, connect(networkId: string) }`.
- `ConnectedAPI` declares balances, addresses, `getTxHistory`, `balanceUnsealedTransaction`, `balanceSealedTransaction`, `makeTransfer`, `makeIntent`, `signData`, `submitTransaction`, `getProvingProvider(keyMaterialProvider)`, `getConfiguration()`, `getConnectionStatus()` and `hintUsage`. `Configuration.proverServerUri` is deprecated in favour of `getProvingProvider`. Errors are `APIError` with `type: 'DAppConnectorAPIError'` and codes InternalError, Rejected, InvalidRequest, PermissionRejected, Disconnected, InsufficientFunds.
- The declarations do not enumerate network ids beyond the `'mainnet'` example, and the README names no wallet. The app expects `'preview'`, the id used by the pinned SDK configuration (`preview-wallet.mjs`); this is not confirmed by connector documentation.
- No Midnight wallet extension was available in this environment, so connection, network reporting and wallet proving were **not** validated. The Wallet page uses only `connect`, `getConnectionStatus` and the presence of `getProvingProvider`.
- Capability states: wallet unavailable, unsupported connector (missing `connect` or API major ≠ 4), disconnected, wrong network, prover unavailable, connected (read-only), ready. `TRANSACTION_BUILDER_VALIDATED` is `false`, so "ready" is unreachable in this build.

## Transaction preparation

Not implemented beyond the model. Preparing procurement transactions in the browser needs the compiled contract circuits, prover/verifier keys and ZKIR served to the wallet's `KeyMaterialProvider`, the v2 commitment encoding through the compact runtime, the M02 client publication verifier, and deadline/lifecycle checks — all validated only in Node (M02). Doing so also requires new Preview transactions, which were not authorized. What exists: the progress model (preparing → proving → awaiting approval → submitted → pending finalization → finalized / failed), which refuses to finalize from a submission response or for a different transaction hash; and the browser publication-gate evidence check, which flags a missing or mis-ordered maintenance update and never claims verification. There is no mock-success path in the application; the only connector double lives in a Playwright test.

## Recorded demonstration versus live

`/demo` walks the four recorded tenders (primary by default) through publication, commitments, submission deadline, reveal, eligibility, evaluation, award and Cardano anchoring, using the real actions, slots, outcome and anchors from the API. It states that the transactions were created on 2026-12-07 by the project's disposable test identities and not by this browser or a connected wallet. It reads the local index, so it keeps working when public providers are unavailable; it needs the local API. Every tender page shows the recorded-evidence banner; the evidence class and observation kind are shown separately (the recorded tenders were last observed live by `index:sync`).

## Responsive and accessibility review

Playwright runs every spec at 1440×1000 (desktop), 375×812 (mobile, touch) and 320×740 (narrow). Screenshots of the real stack were taken at 1440 and 390 px and reviewed. Findings fixed during review: the guided demonstration's inline two-column grid and unwrapped tables overflowed on mobile (moved to a responsive class and scroll wrappers); the sticky header consumed mobile height (static below 860 px); mono inputs were taller than other inputs. Checks: no horizontal overflow on ten routes at all sizes, mobile menu with `aria-expanded`, skip link, focus outlines, labelled inputs with `aria-invalid`/`aria-describedby` errors, roving-tabindex tabs with arrow keys, `role="status"`/`role="alert"` messages, text on every status badge, WCAG-AA-oriented colour pairs (dark text on light tints). The only dialog is the native confirm for deleting a prepared bid.

Automated check (final review): axe-core 4.14.1 (WCAG 2.0/2.1 A and AA rules), run once from a scratch directory (not added to the project) against the real local stack at 1440×1000 and 375×812, on 50 page states (all routes, every tender-detail tab of the primary tender in each portal, not-found). Initial result: 68 violation instances of four rules — `label-content-name-mismatch` (brand link's accessible name omitted its visible text), `color-contrast` (white on `#0D9488` in the hero button, 3.74:1), `definition-list` (Stat notes as `div` inside `dl`), `link-in-text-block` (callout links distinguished by colour alone). After fixes: **0 violations on all 50 states**. Automated rules cover only part of WCAG; this is not a claim of full compliance, and no manual screen-reader audit was performed.

## Screenshots

Recaptured after the final review fixes. Real local stack, public data only, no vault material (the vault is shown before creation); reviewed for content and layout. `docs/screenshots/m05/` (quantized PNG, desktop and mobile): `home`, `auditor-overview`, `auditor-tenders`, `tender-rules`, `tender-bids`, `tender-outcome`, `tender-evidence` (after browser recomputation, 7 / 7 match), `buyer`, `buyer-draft`, `supplier`, `supplier-vault`, `demo-evaluation`, `wallet`. Regenerate with `node scripts/capture-screenshots.mjs` while `pnpm dev` runs.

## Local startup

```bash
source ~/.nvm/nvm.sh && nvm use
pnpm db:up
pnpm index:setup
pnpm dev            # web http://127.0.0.1:5173 (proxies /api), API http://127.0.0.1:4000
```

If a process manager exports `PORT`, unset it first: the API reads `PORT` and would collide with Vite on 5173.

## Tests and regression

New and updated tests:

- web unit (Vitest): `api.test.ts` (real captured responses, schema rejection incl. an unrevealed amount and an extra private field, 400/404/405/500/503, network/abort, no request for a malformed contract or pagination), `format.test.ts`, `digest.test.ts` (33 golden vectors, captured API events, node:crypto parity, mismatch, rejected values), `status.test.ts` (all states, recorded/unavailable wording, reference agreement, tie, mismatch, withheld bid, publication gate), `vault.test.ts`, `wallet.test.ts` (capability states, transaction model, draft validation).
- Playwright: `foundation.spec.ts` updated for the new shell (connectivity, navigation with refresh/back, not-found, skip link, health outage); new `m05-portals.spec.ts` (Auditor overview, list filter, detail tabs and keyboard, timeline and digest recomputation, tamper mismatch, provider outage, every freshness/verdict, loading/empty/404/503/invalid/network, Buyer controls and draft, Supplier vault end to end with persistence and network inspection, guided demonstration, wallet states, responsive overflow and mobile menu). Fixtures come from `docs/api-examples`; CI needs no provider, wallet, faucet or transaction.

Final regression after the engineering review, 2026-12-08 (Node 22.23.5, pnpm 10.34.9). A first rerun caught a TypeScript error in the review's own vault change (an `EncryptedBidStore` return type); it was fixed and the whole suite rerun:

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | Pass (lockfile adds only `zod 4.6.7` as a direct web dependency, already in the lockfile via shared) |
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | Pass |
| `pnpm test` | Pass: shared 23, api 17, **web 65** (3 before M05; 51 before the final review), cardano 36, coordinator 31 |
| `pnpm db:check` | Pass |
| `pnpm test:integration` | Pass (compiled API; public index RECORDED → FRESH → UNAVAILABLE) |
| `pnpm test:e2e` | Pass: **54** (18 tests × desktop, mobile, narrow; was 12), including the historical-verdict outage assertion |
| M02/M03 offline checks (unchanged code; run during the M05 build, `packages/` unchanged since) | `audit-source-tests` 41 / 41; `local-tests` 86 (primary winner B, LKR 16,500,000.00); `ledger-tests` 49 checks, 41 proofs (local proof server 9.0.2 started for the run, then stopped) |
| EX-01 | `verify-ledger.mjs` still prints BLOCKED (altered proof accepted by WASM `wellFormed`) |
| Dependency audit | `pnpm audit`: 26 advisories (3 low, 15 moderate, 8 high, 0 critical), all transitive in operator/back-end packages (`@meshsdk` → `undici`, `ip-address`, `@fastify/busboy`; `@effect/platform`; `prisma` → `effect`); none in the web app tree. The only dependency change is `zod 4.6.7` as a direct web dependency (already locked via shared). Not upgraded; recorded for M06 |
| Accessibility | axe-core 4.14.1: 0 violations on 50 page states after fixes |
| Live stack | API on the populated index: 4 tenders (2 awarded, 2 no award), 60 actions, 33 events, 34 anchors, 33 / 33 VERIFIED, FRESH (live run 2026-12-08 11:53 UTC); primary outcome bid #1, 1650000000 cents; reference agreement on all four |
| Public index isolation | Row counts identical before and after the full run: Tender 4, ContractAction 60, AuditEvent 33, CardanoAnchor 34, EventVerification 66, VerificationRun 2, AnchorCoordination 33, IndexerCursor 1, WorkerLock 0; no `ts_test_*` schema left |

No public scan, sync, verification refresh or transaction was run for M05. `packages/` is unchanged.

## Remaining limitations

- No live wallet integration or browser transaction preparation; write controls are disabled. Commitments, identities and proofs are not computed in the browser.
- Wallet connection, Preview network id and wallet proving are unverified without an installed wallet.
- The browser publication check is preliminary (action order only); it does not establish immutability, the deployed configuration or the revocation contents, and never enables writes.
- Vault limits as above; no hardware-backed keys, no server recovery by design.
- Local drafts live in `localStorage` (public configuration only) and are per-browser.
- Freshness is as of the last operator `verify:refresh`; the UI never triggers scans.
- Accessibility: axe-core automated rules pass; no manual assistive-technology audit or independent review.
- EX-01 and EX-02 unchanged. No production security certification.
