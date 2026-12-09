# M06-A evidence — live browser integration and procurement transaction construction

Branch `feature/m06-live-integration` (from develop `f85278e`). Uncommitted, awaiting review. Implementation 2026-12-08; final review 2026-12-09 (Asia/Colombo). **No public procurement transaction was submitted and no Cardano anchor was created.** The owner (not the engineer) created a disposable Lace wallet in a separate Chrome profile, validated it against TenderShield, obtained 5,000 tNIGHT from the Preview faucet and registered it for tDUST generation (§15); no recovery phrase, password or key was shared or stored. Everything below is either a genuine local result or a genuine read-only observation of public Midnight Preview data, labelled as such.

## 1. Summary

| Area | State | Evidence |
| --- | --- | --- |
| Wallet compatibility layer | Implemented against `@midnightntwrk/dapp-connector-api` 4.1.0. **Validated by the owner with the official Lace wallet** (`io.lace.wallet`, connector `4.1.0-canary.20260819082604-3b622cb`, Preview, all six methods present). Balancing, signing and submission through Lace remain untested (not authorized). | `apps/web/src/lib/wallet.ts`, `wallet.test.ts`, e2e wallet tests |
| Public artifact trust chain | Pinned manifest (SHA-256 `a0edb75d…a4d6bd`) of the M02 compiler output; every artifact verified before use; fail closed | `scripts/m06-artifacts.mjs`, `lib/midnight/artifacts.ts` (+12 tests) |
| Browser computation | Identity, nonce, v2 commitment through the generated Compact module only; 5 identities + 11 commitments identical to the Node reference, in Node tests **and in the browser** | `lib/midnight/procurement.ts`, `selftest.ts`, `fixtures/procurement-golden-vectors.json` |
| Transaction builder | All 10 operations constructed and applied to a reference ledger. The 8 circuit calls carry genuine zero-knowledge proofs (exactly one prover request each, counted); deploy and maintenance revocation carry none | `procurement.ts`, `rehearsal.ts`, `proving.integration.test.ts` |
| Full publication verification | Replaces the preliminary order check; 9 checks against live Preview; 4 / 4 recorded contracts verified, negative controls fail closed | `publication.ts`, `publication.live.test.ts`, tender pages |
| Operation-specific authorization | Per operation; no global write flag; deadlines advisory | `authorization.ts` (+12 tests) |
| Transaction state model | 13 stages; finalization only by independent observation of the exact tx | `transaction.ts`, `runner.ts` |
| Portals | Buyer steps 1–9 and Supplier steps 1–10 wired; submission controls disabled with reasons; no mock success; recorded demo kept | `pages/*`, `components/operations*.tsx`, `components/workflow.tsx` |
| Index registration | `pnpm index:register` (dry run by default) for new contracts after full verified collection | `packages/blockchain/coordinator/src/registration.ts`, `scripts/register.mjs` |
| Security | CSP without wildcards/unsafe-inline/unsafe-eval (`'wasm-unsafe-eval'` only), hardening headers, 26 advisories assessed (none runtime-reachable), exact-secret screening clean | `apps/web/security-headers.ts`, §11 |
| Funding (owner) | 5,000 tNIGHT received and registered for DUST; both transactions independently confirmed on the public indexer; 1 tDUST = 10^15 SPECK confirmed | §15 |

## 2. Wallet compatibility (requirement: real Lace discovery and connection)

Implemented (`lib/wallet.ts`, `components/WalletProvider.tsx`, `/wallet`):
- discovery of `window.midnight.*` entries; name, `rdns`, `apiVersion` (semver major 4 required), `connect` presence;
- `connect('preview')` on explicit user action only, then `getConnectionStatus()` (must be `connected` on `preview`), `getConfiguration()` (network, indexer/node hosts compared to the hosts TenderShield verifies with, non-local prover flagged because private witnesses must stay local);
- missing-method report for the six methods used (`getConnectionStatus`, `getConfiguration`, `getProvingProvider`, `balanceUnsealedTransaction`, `submitTransaction`, `getDustBalance`);
- error classification from the connector error codes (`Rejected`, `PermissionRejected`, `Disconnected`, `InsufficientFunds`, `InvalidRequest`, `InternalError`); wrong network refused (`WrongNetworkError`);
- refresh (re-reads status), forget connection (the connector API has no disconnect call; revoke the site in the wallet to remove permission), reconnect;
- the wallet is never application identity: buyer/supplier rights come only from vault secrets proved in-circuit.

**Validated with the official Lace wallet by the owner (2026-12-08/09, separate Chrome test profile):** Midnight Preview and Cardano Preprod selected in Lace; connector `rdns` `io.lace.wallet`, reported `apiVersion` `4.1.0-canary.20260819082604-3b622cb` (a 4.x prerelease; accepted by the major-version check and pinned by a unit test); account "Midnight #0" authorized; all six used methods present; Lace's proof server `http://localhost:6300`. The connection decision, network check and method report behaved as designed. **Untested:** `balanceUnsealedTransaction` input/output with a real TenderShield transaction, Lace approval UI, `submitTransaction`, and fee payment from Lace's DUST; these require public submission (M06-B).

## 3. Public artifact infrastructure

- `node scripts/m06-artifacts.mjs generate` verifies the ignored compiler output `packages/contracts/midnight/generated/procurement` (compiler 0.36.1 / language 0.28.0 / runtime 0.21.0, provable circuit set, compiler `contract-manifest` hashes and sizes, `expectedVk` agreement with the verifier keys, the tmp/m02 compile record) and writes `apps/web/src/contract/artifact-manifest.json` (schema `tendershield.artifact-manifest.v1`): contract version `TenderShieldProcurementV2`, network `preview`, and for each of the 8 circuits the prover key, verifier key and binary ZKIR with path, size and SHA-256.
- Tracked in git (256 KB total): the manifest, the generated contract module (`index.js`, `.d.ts`, `.js.map`) and the 8 public verifier keys. **Prover keys and ZKIR (large) are not committed**; they are served from the local compile output by an allowlisting Vite middleware in dev/preview, or staged for hosting with `node scripts/m06-artifacts.mjs stage <dir>`.
- Trust root: `MANIFEST_SHA256` pinned in `lib/midnight/artifacts.ts`; the bundled manifest must hash to it. Each fetched artifact must match the manifest size and SHA-256 (fetch with `credentials: 'omit'`, `redirect: 'error'`); failures are not cached and throw `ArtifactIntegrityError` / `ArtifactUnavailableError`. A manifest and artifacts that merely agree with each other are not accepted.
- `node scripts/m06-artifacts.mjs verify` re-derives the manifest and checks tracked file digests (reproducibility).
- No private witness data is in this mechanism.

## 4. Browser computation

- Identity: `identity = persistentHash([pad(32,"TenderShield.identity.v1"), secret])` through the generated pure circuit; secrets from the Web Crypto CSPRNG (`newApplicationSecret`).
- Commitment: `encodeCommitment(BidV2, nonce)` through the generated pure circuit, binding network, contract address, tender id and supplier.
- Monetary parsing: integer cents (`parseLkrInput`), bigint throughout, range-checked against the contract maxima.
- No custom cryptography: only generated Compact primitives and ledger WASM.
- Golden vectors (`scripts/m06-golden-vectors.mjs`, synthetic inputs, marked `synthetic: true`): 5 identities and 11 commitment cases from the Node reference module; the first equals the M02 documented digest `b086145f…bee9`. Identical in Vitest (`procurement.test.ts`, `selftest.test.ts`) and **in the browser** (`/wallet` → "Run golden-vector self-test": "5 identities and 11 commitments match", dev server and production build under CSP).

## 5. Vault

`BrowserBidVault` extended with write-once encrypted secret records (`TenderShield.secret-record.v1`, kinds `buyer-identity`, `supplier-identity`, `maintenance-key`), AAD-bound to network, kind and handle; included in backup/restore.
- Identities are stored before the public identity is shown; secrets are never displayed.
- Buyer deployment preparation stores the maintenance signing key with the public configuration **before** construction (`lib/midnight/buyer.ts`); a test proves the key survives a later construction failure.
- Supplier bid preparation reads the identity secret from the vault, checks it derives the selected identity, and encrypts the opening (amount, claims, nonce) **before** any commitment is derived; the browser then shows the v2 commitment.
- The runner persists the transaction hash before `submitTransaction`; uncertain submissions never delete material.

## 6. Transaction builder

`lib/midnight/procurement.ts` builds:
- deploy: `contract.initialState` → `ContractState` + the 8 verifier-key operations + maintenance authority (1 key, threshold 1, counter 0) → `ContractDeploy`;
- revoke: `MaintenanceUpdate` replacing the authority with an empty committee (threshold 1, counter+1), signed with the vault key;
- calls (`publish`, `cancel`, `advance`, `submit`, `reveal`, `evaluate`, `award`, `noAward` — the generated circuit names) via the generated impure circuit → `PrePartitionContractCall` → `Intent.addCalls` with the snapshot's ledger parameters;
- stages are distinct: constructed → proven (`Transaction.prove` with the local prover) → wallet-prepared (serialized hex, private-encoding guard) → balancing/approval/submission (runner, gated off).

Genuine local proving (proof server `midnightntwrk/proof-server:9.0.2`, same-origin proxy; the prover URL must be same-origin or loopback). **Proof-bearing distinction:** every contract circuit call (`publish`, `cancel`, `advance`, `submit`, `reveal`, `evaluate`, `award`, `noAward`) carries exactly one zero-knowledge proof; the deployment and the maintenance revocation carry none (their "stage time" is serialization only). This is measured, not assumed: the integration tests wrap the prover and count `prove` requests per transaction (`zkProofs`).

| Operation | ZK proof | Stage ms (Node test) | Stage ms (owner, browser + Lace profile) | Transaction bytes |
| --- | --- | --- | --- | --- |
| deploy | none | 3 | 3 | 16,222 |
| revoke | none | 1 | 1 | 338 |
| publish | 1 | 1,159–1,425 | 1,215 | 6,040 |
| submit | 1 | 2,112–2,519 | 2,296 | 6,527 |
| advance | 1 | 122–145 | 137 | 4,456–4,458 |
| reveal | 1 | 2,062–2,396 | 2,094 | 6,755–6,757 |
| evaluate | 1 | 443–1,077 (443 with no bids) | 501 | 5,221–5,224 (4,926 with no bids) |
| award | 1 | 1,069–1,268 | 1,077 | 5,988 |
| cancel (DRAFT) | 1 | 1,188 | — | 5,957 |
| noAward (no eligible bid) | 1 | 131 | — | 4,295 |

Byte counts vary by a few bytes between runs because proofs and nonces differ. Every transaction applied with `success`. The main rehearsal ends AWARDED (phase 4) with the expected winner; the second test cancels a revoked draft (phase CANCELLED) and runs publish → advance → evaluate without bids → noAward (phase NO_AWARD). The owner's browser rehearsal verified 22 artifacts, reached AWARDED and selected the expected winner. Fee balancing is not performed (no submission); fee estimates are in §14. Sources: `tmp/m06/browser-builder-proving.json`, `tmp/m06/browser-builder-proving-cancel-noaward.json`.

## 7. Full publication and maintenance verification

`lib/midnight/publication.ts` replaces the M05 preliminary action-order check on the tender pages. It uses the public index only for transaction hashes, then independently checks Midnight Preview (indexer v4 + node RPC):
network (`system_chain` = Midnight Preview), canonical finalized deployment (raw transaction, kind, indexed state bound to the raw initial state, finalized and canonical block), deployed configuration (tender id, buyer, budget, deadlines, minima, registry), verifier keys and circuits equal to the pinned manifest, initial authority (1 key, threshold 1, counter 0), current state (sealed configuration and keys unchanged), canonical finalized revocation (single `ReplaceAuthority` to an empty committee, counter 0 → 1, after deployment), no later maintenance (committee 0, threshold 1, counter 1), and publication after revocation. Results are levels `none` / `deployment` / `revoked` / `published`; provider failures give `unavailable` (fail closed).

Live read-only results (gated `TS_LIVE_PREVIEW=1` test and the browser): all four recorded contracts verified at level `published`; negative controls (altered config, missing revocation, publication before revocation) fail at the expected check. In the browser, the primary and empty tenders verified from the dev server and the CSP-enforced preview build.

## 8. Operation-specific authorization

`authorize(operation, context)` (`lib/midnight/authorization.ts`) returns separate preparation and submission blockers:
- deploy needs a vault buyer identity, a stored maintenance key and a valid draft — no prior verification;
- revoke needs verified deployment and the matching maintenance key;
- publish needs verified, finalized revocation and the buyer identity;
- supplier submit/reveal need the full verified configuration (level `published`), registry membership, a stored opening, and for reveal an opening that reproduces the on-chain commitment;
- advance/evaluate/noAward are permissionless but phase-checked;
- deadlines are advisory (block time decides); an in-flight or uncertain transaction blocks a duplicate;
- `PUBLIC_SUBMISSION_AUTHORIZED = false` blocks every submission in M06-A.

## 9. Transaction state model

Stages: idle, preparing, proving, prepared, balancing, awaiting-approval, user-rejected, submitted, pending-finalization, finalized, failed, uncertain, provider-unavailable. Observation events must name the same transaction hash (a different tx is rejected); `finalized` requires canonical finalized inclusion, success and `stateTransitionVerified` (the expected ledger change for the operation, `expectedTransition`). A localStorage journal keeps hashes for resumption; uncertain submissions are never blindly retried. The wallet runner (`balanceAndSubmit`) is tested with a mock wallet and refuses to run unless explicitly authorized.

## 10. Portals

- `/wallet`: connector detection, connect/refresh/forget/reconnect, configuration and method report, local prover health, artifact verification, golden-vector self-test, full local rehearsal with genuine proofs, transaction stage model.
- Buyer: identity panel, draft validation, registry from enrolled supplier identities, "Prepare deployment locally" (vault-first; verified in the browser: 16,212-byte deploy prepared with a stored maintenance key), steps 5–9 shown with their prerequisites; tender pages show verification and per-operation cards (publish, cancel, advance, evaluate, award, noAward) with "Prepare and prove locally" and a disabled "Balance and submit with wallet".
- Supplier: vault, identity generation and enrollment value, discovery, publication verification, bid preparation (opening stored first, commitment shown), commitment/reveal preparation on the tender page, outcome.
- Submission controls are disabled with `Public transaction submission is not authorized in this build (M06-A)…`; there is no simulated success. The recorded demonstration is unchanged.
- `lib/gate.ts` (the M05 preliminary action-order check) and its two tests were removed on 2026-12-09 with owner authorization, after confirming no remaining importer; full verification (§7) supersedes it.

## 11. Security assessment

### CSP and headers (`apps/web/security-headers.ts`, sent by `vite preview`; hosting must send the same)

`default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://indexer.preview.midnight.network https://rpc.preview.midnight.network; worker-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'`, plus `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, restrictive `Permissions-Policy`.

- No wildcard, no `'unsafe-inline'`, no `'unsafe-eval'`.
- `'wasm-unsafe-eval'` is required: the ledger (10.8 MB), on-chain runtime (1.6 MB) and generated contract WebAssembly are compiled with `WebAssembly.instantiate`. It allows WASM compilation only.
- The wasm-bindgen glue contains a `new Function` import; with the CSP enforced on the production build the self-test, artifact verification, full rehearsal and live verification all completed with **no CSP violation reported**, so `'unsafe-eval'` is not needed in the exercised paths.
- The Vite dev server injects inline refresh scripts, so dev sends only the non-CSP headers.
- Private inputs never go to an untrusted prover: `assertTrustedProverUrl` allows only same-origin or loopback provers; the wallet's prover is flagged if it is not local; `assertNoPrivateEncoding` checks serialized transactions for secret bytes.

### Dependency advisories (`pnpm audit`, 2026-12-08: 26 = 8 high, 15 moderate, 3 low, 0 critical)

All 26 are transitive dependencies of Node-side operator/build tooling. None is in the web bundle (checked by grepping `apps/web/dist/assets`) or in the API's dependencies (`express`, `cors`, `zod`, workspace packages). No upgrade was made: each fix changes a pinned blockchain or database toolchain dependency, which requires architect approval.

| # | Severity | Package@version | Advisory | Path / scope | Reachability | Fix | Compatibility | Disposition |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | high | `@fastify/busboy@2.1.1` | GHSA-x8mw-p69m-v3mx: @fastify/busboy vulnerable to Denial of Service via prototype-named multipart part header | packages/blockchain/cardano (same path, via undici) | Not reachable: multipart parsing inside undici, which TenderShield never invokes. Absent from the web bundle and the API. | patched `>=3.2.1`. Follows the undici upgrade (undici 6 uses busboy-free parsing). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 2 | high | `effect@3.20.0` | GHSA-7589-6fvf-x4pw: Effect: ReDoS in Schema.TemplateLiteral compiled regex | packages/database via prisma → @prisma/config (CLI/build tooling) | Not reachable with untrusted input: Schema.TemplateLiteral is compiled by the Prisma CLI config loader on developer-supplied config. Not loaded by the API runtime or the web bundle. | patched `>=3.22.1`. Prisma upgrade bringing effect ≥3.22.1 (database toolchain; outside M06-A). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 3 | high | `ip-address@9.0.5` | GHSA-mwp4-54f8-5fhr: ip-address: Address4 decodes leading-zero octets as decimal while resolvers decode them as | packages/blockchain/cardano via @cardano-sdk/core | Not reachable with untrusted input: used by the Cardano SDK for pool-relay addresses; TenderShield parses no relay or IP data. Absent from the web bundle and the API. | patched `>=10.3.1`. @cardano-sdk/core upgrade, or override ip-address ≥10.7.4 (major jump; Cardano SDK compatibility unverified). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 4 | high | `undici@5.29.0` | GHSA-2m5v-pch6-74hx: undici vulnerable to TLS certificate validation bypass via dropped tls options in Agent | packages/blockchain/cardano (M01/M03 operator tooling, Node) | Not reachable: loaded only through the @meshsdk/provider barrel → @utxorpc/sdk → @connectrpc/connect-node. TenderShield never constructs a UTxORPC provider (Koios only); no undici client, WebSocket, cookie or retry interceptor is used. Absent from the web bundle and the API. | patched `>=6.29.1`. Upgrade the Mesh SDK / @utxorpc chain (Cardano toolchain); or pnpm override undici ≥6.29.1 for @connectrpc/connect-node (major-version jump, unverified compatibility). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 5 | high | `undici@5.29.0` | GHSA-qrxm-fqhp-jwvm: undici vulnerable to Denial of Service via TLS 1.2 certificate-changing renegotiation | packages/blockchain/cardano (M01/M03 operator tooling, Node) | Not reachable: loaded only through the @meshsdk/provider barrel → @utxorpc/sdk → @connectrpc/connect-node. TenderShield never constructs a UTxORPC provider (Koios only); no undici client, WebSocket, cookie or retry interceptor is used. Absent from the web bundle and the API. | patched `>=6.29.1`. Upgrade the Mesh SDK / @utxorpc chain (Cardano toolchain); or pnpm override undici ≥6.29.1 for @connectrpc/connect-node (major-version jump, unverified compatibility). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 6 | high | `undici@5.29.0` | GHSA-v9p9-hfj2-hcw8: Undici has Unhandled Exception in WebSocket Client Due to Invalid server_max_window_bits V | packages/blockchain/cardano (M01/M03 operator tooling, Node) | Not reachable: loaded only through the @meshsdk/provider barrel → @utxorpc/sdk → @connectrpc/connect-node. TenderShield never constructs a UTxORPC provider (Koios only); no undici client, WebSocket, cookie or retry interceptor is used. Absent from the web bundle and the API. | patched `>=6.24.0`. Upgrade the Mesh SDK / @utxorpc chain (Cardano toolchain); or pnpm override undici ≥6.29.1 for @connectrpc/connect-node (major-version jump, unverified compatibility). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 7 | high | `undici@5.29.0` | GHSA-vrm6-8vpv-qv8q: Undici has Unbounded Memory Consumption in WebSocket permessage-deflate Decompression | packages/blockchain/cardano (M01/M03 operator tooling, Node) | Not reachable: loaded only through the @meshsdk/provider barrel → @utxorpc/sdk → @connectrpc/connect-node. TenderShield never constructs a UTxORPC provider (Koios only); no undici client, WebSocket, cookie or retry interceptor is used. Absent from the web bundle and the API. | patched `>=6.24.0`. Upgrade the Mesh SDK / @utxorpc chain (Cardano toolchain); or pnpm override undici ≥6.29.1 for @connectrpc/connect-node (major-version jump, unverified compatibility). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 8 | high | `undici@5.29.0` | GHSA-vxpw-j846-p89q: undici WebSocket client vulnerable to denial of service via fragment count bypass | packages/blockchain/cardano (M01/M03 operator tooling, Node) | Not reachable: loaded only through the @meshsdk/provider barrel → @utxorpc/sdk → @connectrpc/connect-node. TenderShield never constructs a UTxORPC provider (Koios only); no undici client, WebSocket, cookie or retry interceptor is used. Absent from the web bundle and the API. | patched `>=6.27.0`. Upgrade the Mesh SDK / @utxorpc chain (Cardano toolchain); or pnpm override undici ≥6.29.1 for @connectrpc/connect-node (major-version jump, unverified compatibility). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 9 | moderate | `@effect/platform@0.96.3` | GHSA-chp3-j5qr-2vfr: Effect: Cookie attribute injection via domain, path, and name fields in @effect/platform m | packages/contracts/midnight via midnight-js-protocol → platform-js (M01/M02 Node tooling) | Not reachable: cookie handling in the Effect HTTP platform; the contract scripts use only CompiledContract. Absent from the web bundle and the API. | patched `>=0.97.1`. Midnight.js upgrade (blockchain toolchain migration; needs architect approval). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 10 | moderate | `@fastify/busboy@2.1.1` | GHSA-gxm5-99cw-xjw9: @fastify/busboy vulnerable to CRLF injection via multipart Content-Disposition filename an | packages/blockchain/cardano (same path, via undici) | Not reachable: multipart parsing inside undici, which TenderShield never invokes. Absent from the web bundle and the API. | patched `>=3.2.2`. Follows the undici upgrade (undici 6 uses busboy-free parsing). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 11 | moderate | `ip-address@9.0.5` | GHSA-h3mg-xc3c-68pw: ip-address: Address6 builds a parse diagnostic proportional to the input with no length bo | packages/blockchain/cardano via @cardano-sdk/core | Not reachable with untrusted input: used by the Cardano SDK for pool-relay addresses; TenderShield parses no relay or IP data. Absent from the web bundle and the API. | patched `>=10.7.1`. @cardano-sdk/core upgrade, or override ip-address ≥10.7.4 (major jump; Cardano SDK compatibility unverified). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 12 | moderate | `ip-address@9.0.5` | GHSA-j6r3-76f7-8jcv: ip-address: isInSubnet() and isHostInSubnet() compare addresses of different families as i | packages/blockchain/cardano via @cardano-sdk/core | Not reachable with untrusted input: used by the Cardano SDK for pool-relay addresses; TenderShield parses no relay or IP data. Absent from the web bundle and the API. | patched `>=10.7.1`. @cardano-sdk/core upgrade, or override ip-address ≥10.7.4 (major jump; Cardano SDK compatibility unverified). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 13 | moderate | `ip-address@9.0.5` | GHSA-rpw4-54j3-4h4q: ip-address: Address6.isLinkLocal() recognizes fe80::/64 rather than fe80::/10, allowing SS | packages/blockchain/cardano via @cardano-sdk/core | Not reachable with untrusted input: used by the Cardano SDK for pool-relay addresses; TenderShield parses no relay or IP data. Absent from the web bundle and the API. | patched `>=10.5.1`. @cardano-sdk/core upgrade, or override ip-address ≥10.7.4 (major jump; Cardano SDK compatibility unverified). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 14 | moderate | `ip-address@9.0.5` | GHSA-rxp7-6hxx-x8q5: ip-address: Address6 matches a zone identifier in quadratic time ahead of its length limit | packages/blockchain/cardano via @cardano-sdk/core | Not reachable with untrusted input: used by the Cardano SDK for pool-relay addresses; TenderShield parses no relay or IP data. Absent from the web bundle and the API. | patched `>=10.7.4`. @cardano-sdk/core upgrade, or override ip-address ≥10.7.4 (major jump; Cardano SDK compatibility unverified). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 15 | moderate | `ip-address@9.0.5` | GHSA-v2v4-37r5-5v8g: ip-address has XSS in Address6 HTML-emitting methods | packages/blockchain/cardano via @cardano-sdk/core | Not reachable with untrusted input: used by the Cardano SDK for pool-relay addresses; TenderShield parses no relay or IP data. Absent from the web bundle and the API. | patched `>=10.1.1`. @cardano-sdk/core upgrade, or override ip-address ≥10.7.4 (major jump; Cardano SDK compatibility unverified). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 16 | moderate | `undici@5.29.0` | GHSA-2mjp-6q6p-2qxm: Undici has an HTTP Request/Response Smuggling issue | packages/blockchain/cardano (M01/M03 operator tooling, Node) | Not reachable: loaded only through the @meshsdk/provider barrel → @utxorpc/sdk → @connectrpc/connect-node. TenderShield never constructs a UTxORPC provider (Koios only); no undici client, WebSocket, cookie or retry interceptor is used. Absent from the web bundle and the API. | patched `>=6.24.0`. Upgrade the Mesh SDK / @utxorpc chain (Cardano toolchain); or pnpm override undici ≥6.29.1 for @connectrpc/connect-node (major-version jump, unverified compatibility). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 17 | moderate | `undici@5.29.0` | GHSA-4992-7rv2-5pvq: Undici has CRLF Injection in undici via `upgrade` option | packages/blockchain/cardano (M01/M03 operator tooling, Node) | Not reachable: loaded only through the @meshsdk/provider barrel → @utxorpc/sdk → @connectrpc/connect-node. TenderShield never constructs a UTxORPC provider (Koios only); no undici client, WebSocket, cookie or retry interceptor is used. Absent from the web bundle and the API. | patched `>=6.24.0`. Upgrade the Mesh SDK / @utxorpc chain (Cardano toolchain); or pnpm override undici ≥6.29.1 for @connectrpc/connect-node (major-version jump, unverified compatibility). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 18 | moderate | `undici@5.29.0` | GHSA-8xcm-r25x-g524: undici vulnerable to downstream response desynchronization via retry interceptor | packages/blockchain/cardano (M01/M03 operator tooling, Node) | Not reachable: loaded only through the @meshsdk/provider barrel → @utxorpc/sdk → @connectrpc/connect-node. TenderShield never constructs a UTxORPC provider (Koios only); no undici client, WebSocket, cookie or retry interceptor is used. Absent from the web bundle and the API. | patched `>=6.28.0`. Upgrade the Mesh SDK / @utxorpc chain (Cardano toolchain); or pnpm override undici ≥6.29.1 for @connectrpc/connect-node (major-version jump, unverified compatibility). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 19 | moderate | `undici@5.29.0` | GHSA-9fm3-97px-rjf6: undici WebSocket client vulnerable to Denial of Service via unbounded automatic PONG buffe | packages/blockchain/cardano (M01/M03 operator tooling, Node) | Not reachable: loaded only through the @meshsdk/provider barrel → @utxorpc/sdk → @connectrpc/connect-node. TenderShield never constructs a UTxORPC provider (Koios only); no undici client, WebSocket, cookie or retry interceptor is used. Absent from the web bundle and the API. | patched `>=6.29.1`. Upgrade the Mesh SDK / @utxorpc chain (Cardano toolchain); or pnpm override undici ≥6.29.1 for @connectrpc/connect-node (major-version jump, unverified compatibility). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 20 | moderate | `undici@5.29.0` | GHSA-g9mf-h72j-4rw9: Undici has an unbounded decompression chain in HTTP responses on Node.js Fetch API via Con | packages/blockchain/cardano (M01/M03 operator tooling, Node) | Not reachable: loaded only through the @meshsdk/provider barrel → @utxorpc/sdk → @connectrpc/connect-node. TenderShield never constructs a UTxORPC provider (Koios only); no undici client, WebSocket, cookie or retry interceptor is used. Absent from the web bundle and the API. | patched `>=6.23.0`. Upgrade the Mesh SDK / @utxorpc chain (Cardano toolchain); or pnpm override undici ≥6.29.1 for @connectrpc/connect-node (major-version jump, unverified compatibility). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 21 | moderate | `undici@5.29.0` | GHSA-m8rv-5g2x-5cg5: undici vulnerable to CRLF Injection via blob-like body 'type' property | packages/blockchain/cardano (M01/M03 operator tooling, Node) | Not reachable: loaded only through the @meshsdk/provider barrel → @utxorpc/sdk → @connectrpc/connect-node. TenderShield never constructs a UTxORPC provider (Koios only); no undici client, WebSocket, cookie or retry interceptor is used. Absent from the web bundle and the API. | patched `>=6.28.0`. Upgrade the Mesh SDK / @utxorpc chain (Cardano toolchain); or pnpm override undici ≥6.29.1 for @connectrpc/connect-node (major-version jump, unverified compatibility). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 22 | moderate | `undici@5.29.0` | GHSA-p88m-4jfj-68fv: undici vulnerable to HTTP header injection via Set-Cookie percent-decoding | packages/blockchain/cardano (M01/M03 operator tooling, Node) | Not reachable: loaded only through the @meshsdk/provider barrel → @utxorpc/sdk → @connectrpc/connect-node. TenderShield never constructs a UTxORPC provider (Koios only); no undici client, WebSocket, cookie or retry interceptor is used. Absent from the web bundle and the API. | patched `>=6.27.0`. Upgrade the Mesh SDK / @utxorpc chain (Cardano toolchain); or pnpm override undici ≥6.29.1 for @connectrpc/connect-node (major-version jump, unverified compatibility). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 23 | moderate | `undici@5.29.0` | GHSA-v3r7-h72x-cjcm: undici vulnerable to cookie attribute injection via unsanitized domain and unparsed setCoo | packages/blockchain/cardano (M01/M03 operator tooling, Node) | Not reachable: loaded only through the @meshsdk/provider barrel → @utxorpc/sdk → @connectrpc/connect-node. TenderShield never constructs a UTxORPC provider (Koios only); no undici client, WebSocket, cookie or retry interceptor is used. Absent from the web bundle and the API. | patched `>=6.28.0`. Upgrade the Mesh SDK / @utxorpc chain (Cardano toolchain); or pnpm override undici ≥6.29.1 for @connectrpc/connect-node (major-version jump, unverified compatibility). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 24 | low | `undici@5.29.0` | GHSA-35p6-xmwp-9g52: undici vulnerable to HTTP response queue poisoning via keep-alive socket reuse | packages/blockchain/cardano (M01/M03 operator tooling, Node) | Not reachable: loaded only through the @meshsdk/provider barrel → @utxorpc/sdk → @connectrpc/connect-node. TenderShield never constructs a UTxORPC provider (Koios only); no undici client, WebSocket, cookie or retry interceptor is used. Absent from the web bundle and the API. | patched `>=6.27.0`. Upgrade the Mesh SDK / @utxorpc chain (Cardano toolchain); or pnpm override undici ≥6.29.1 for @connectrpc/connect-node (major-version jump, unverified compatibility). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 25 | low | `undici@5.29.0` | GHSA-g8m3-5g58-fq7m: undici vulnerable to Set-Cookie SameSite attribute downgrade via permissive substring matc | packages/blockchain/cardano (M01/M03 operator tooling, Node) | Not reachable: loaded only through the @meshsdk/provider barrel → @utxorpc/sdk → @connectrpc/connect-node. TenderShield never constructs a UTxORPC provider (Koios only); no undici client, WebSocket, cookie or retry interceptor is used. Absent from the web bundle and the API. | patched `>=6.27.0`. Upgrade the Mesh SDK / @utxorpc chain (Cardano toolchain); or pnpm override undici ≥6.29.1 for @connectrpc/connect-node (major-version jump, unverified compatibility). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |
| 26 | low | `undici@5.29.0` | GHSA-r53p-7pc4-xj5r: undici vulnerable to downstream response splitting via retry interceptor | packages/blockchain/cardano (M01/M03 operator tooling, Node) | Not reachable: loaded only through the @meshsdk/provider barrel → @utxorpc/sdk → @connectrpc/connect-node. TenderShield never constructs a UTxORPC provider (Koios only); no undici client, WebSocket, cookie or retry interceptor is used. Absent from the web bundle and the API. | patched `>=6.28.1`. Upgrade the Mesh SDK / @utxorpc chain (Cardano toolchain); or pnpm override undici ≥6.29.1 for @connectrpc/connect-node (major-version jump, unverified compatibility). | Upgrade changes a pinned blockchain/database toolchain dependency; not validated | Accepted for M06-A (dev/operator scope, unreachable); revisit before any production deployment |

Re-checked 2026-12-09: `pnpm audit` returns the identical set of 26 advisories. Runtime reachability: none of `undici`, `ip-address`, `@fastify/busboy`, `effect` or `@effect/platform` resolves from `apps/api` (Node module resolution check); `effect` reaches `packages/database` only through the `prisma` CLI devDependency (`@prisma/config`), not through `@prisma/client`; none appears in the built web bundle. **Residual risk:** an operator running the M01/M03 Cardano or M02 Midnight tooling on an untrusted network path is exposed to the undici client issues only if a UTxORPC provider were introduced; the Prisma CLI ReDoS needs attacker-controlled Prisma config. Both are developer-machine risks, acceptable for a testnet competition build, and must be resolved (toolchain upgrades with architect approval) before any production deployment.

### Secret and privacy screening (2026-12-09)

- Exact-value screening: 73 secret values collected from the 244 files under the ignored `wallets/` directories (JSON fields named like seed, mnemonic, secret, private, signing, password, plus mnemonic-shaped word sequences) and the `.env` database credentials were searched for in all 67 candidate files (21 modified, 45 untracked, 1 deleted excluded). **0 matches.** Values were never printed.
- Pattern screening of the same files: no PEM private keys, extended/signing key prefixes, 24-word mnemonic sequences, AWS keys, bearer tokens, credentialed PostgreSQL URLs, secret-named `VITE_` variables, or email addresses.
- Golden vectors are synthetic (`synthetic: true`); the M02 documented vector is public. Browser vault test data in the engineer's browser pane used a synthetic passphrase and synthetic identities and is not in the repository.
- The public test-wallet address in §15 is a public on-chain identifier supplied by the owner for verification; it carries no secret.

### Artifact integrity and reproducibility (2026-12-09)

`node scripts/m06-artifacts.mjs verify` → verified, 8 circuits, manifest SHA-256 `a0edb75da2e7d8097de0a95bb04a0bd4fa790cdd4e35f1cd3006fcb5b9a4d6bd` (equal to the pinned `MANIFEST_SHA256`). `generate` was rerun from the compiler output and all 12 tracked files under `apps/web/src/contract` were byte-identical before and after.

### Review findings fixed on 2026-12-09

1. Overclaim: earlier text said all 8 operations were proved in the rehearsal; `cancel` and `noAward` had never been constructed or proved, and deploy/revoke carry no proof. Fixed by a second genuine proving test and per-transaction proof counting (§6); the browser rehearsal table now has a "Zero-knowledge proof" column.
2. Tender operation cards treated a wallet-exposed prover as sufficient for preparation although preparation always uses the local prover; now only the local prover enables "Prepare and prove locally" (private witnesses never go to a wallet prover).
3. Tender operation cards hard-coded "artifacts verified"; now true only after verification loaded the pinned verifier keys.
4. Intermittent web unit failure (1 in 30 runs, reproduced): `vault.test.ts` asserted that a backup did not contain the 3-character string `111`, which random base64 ciphertext occasionally contains. The vault never leaked; the test now uses distinctive needles (a 10-digit amount, nonce and secret hex/base64, the passphrase). 0 failures in 30 subsequent stressed runs. No other short negative needles exist.
5. Obsolete `lib/gate.ts` removed (owner-authorized).

## 12. Tests and regression

Final regression, local, 2026-12-09 after the review fixes (Node 22.23.5, pnpm 10.34.9; ports 4000/5173 free first):

| Command | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | pass (lockfile up to date) |
| `pnpm typecheck` | pass |
| `pnpm lint` | pass |
| `pnpm test` | pass: shared 23, api 17, cardano 36, coordinator 34, web 139 + 3 gated skips = **249 passed** |
| `pnpm build` | pass (large-chunk warning for the lazily loaded WASM modules) |
| `pnpm db:check` | pass |
| `pnpm test:integration` | pass (compiled API, public index import ×2 idempotent, privacy scan, freshness) |
| `pnpm test:e2e` | pass: **57 / 57** in 29.6 s (desktop, mobile, narrow) |

The owner's manual regression of 2026-12-09 (before the review fixes) reported web 140 + 2 skipped, total 250. The difference is explained exactly: the 2 obsolete gate tests were removed with `lib/gate.ts` (−2), the Lace canary-version wallet test was added (+1), and the new cancel/noAward proving test is gated (+1 skip). The intermittent failure the owner may have seen was the vault backup needle (§11, finding 4).

**Skipped tests (3, all gated by environment so CI needs no network, wallet or prover):**
- `proving.integration.test.ts` › full rehearsal (`TS_PROOF_SERVER=1`): pass, 8 transactions, proofs counted; with `TS_LIVE_PREVIEW=1` it also records live fees (§14);
- `proving.integration.test.ts` › cancel and noAward (`TS_PROOF_SERVER=1`): pass;
- `publication.live.test.ts` (`TS_LIVE_PREVIEW=1`): pass (4 / 4 verified, negative controls fail).

New or extended unit suites in `apps/web`: artifacts 12, procurement 11, publication 11, authorization 12, runner 6, buyer 5, selftest 1, security headers 4, wallet 19, vault 21, transaction model. Coordinator: registration 3.

M02/M03 offline checks rerun: `local-tests` 86 (winner B, digest `b086145f…bee9`), `audit-source-tests` 41, `publication-tests` 19, `ledger-tests` 49 checks / 41 proofs; `verify:ledger` exits 2 (EX-01 BLOCKED, unchanged). No contract, compiler output, recorded evidence or index data changed; the recorded M02 commitment vector is reproduced in the browser; the public index row counts are unchanged (dry-run registration imported nothing). EX-01/EX-02 unchanged.

## 13. Local verification

- Real frontend: dev server and production preview build (CSP enforced) with the local API: 4 tenders and 33 events served.
- Wallet: none in the engineer's browser pane ("Wallet unavailable", as designed). In the owner's Chrome test profile, Lace was detected and connected (§2) and the owner reproduced the proof-server check (9.0.2), 16 verified artifacts, 5 + 11 golden vectors and the full rehearsal (22 artifacts, AWARDED, expected winner).
- Artifact loading: 16 files verified against the manifest on `/wallet` (20–22 during a rehearsal).
- Local preparation and proving: full rehearsal with genuine proofs in the browser (dev and preview); buyer deployment preparation and supplier identity generation in the browser vault (synthetic data, local test vault).
- Live read-only verification of recorded contracts from the browser.
- Index registration dry run (`pnpm index:register --cache …` on the recorded primary contract): verified collection of 12 actions at finalized height 454137; `--apply` refused to relabel recorded evidence; invalid input refused. Nothing was imported.

## 14. M06-B plan (not executed)

Goal: one genuine tender, one supplier, through award, indexed and anchored.

Prerequisites: explicit M06-B authorization; the owner's validated Lace wallet (Preview, local prover; already funded and registered, §15) with a tDUST balance of at least 25 read in Lace; proof server, PostgreSQL, API and web app running; the engineer enables submission only for the authorized operations of the single demo tender (the `PUBLIC_SUBMISSION_AUTHORIZED` gate stays off for everything else).

| # | Transaction | Actor (vault secret) | Wallet action | Timing |
| --- | --- | --- | --- | --- |
| 1 | deploy | buyer (maintenance key stored first) | balance + approve | T0 |
| 2 | revoke maintenance | buyer (maintenance key) | balance + approve | after #1 finalized and verified (level `deployment`) |
| 3 | publish | buyer identity | balance + approve | after #2 finalized and verified (level `revoked`) |
| 4 | submit | supplier identity + opening | balance + approve | after #3 verified (`published`), before submissionEnd |
| 5 | advance | anyone | balance + approve | at/after submissionEnd |
| 6 | reveal | supplier opening | balance + approve | submissionEnd ≤ t < revealEnd |
| 7 | evaluate | anyone | balance + approve | at/after revealEnd |
| 8 | award | buyer identity | balance + approve | after #7 |
| 9 | index registration | operator | none | after #8: `pnpm index:register --contract … --deploy-tx … --scenario m06b-demo --label …`, dry run then `--apply` |
| 10 | Cardano anchors | operator (M03 flow) | none (M03 operator wallet) | 4 events: TENDER_CREATED, BID_COMMITTED, TENDER_CLOSED, TENDER_AWARDED |

Windows: draft validation requires submissionEnd ≥ 15 min after preparation. Recommended: submissionEnd = T0 + 45 min (deploy, revoke and publish need three finalized rounds plus verification), revealEnd = submissionEnd + 20 min, matching the M02 recorded 20-minute windows. Total about 1.5 h including indexing and anchoring.

M06-B implementation before the first transaction (needs approval): replace the global `PUBLIC_SUBMISSION_AUTHORIZED = false` with a scoped grant (one named demo scenario, the 8 operations above, Preview only, expiring), keeping the default closed and adding tests that every other path stays blocked. The owner performs every Lace approval in the owner's Chrome profile; the engineer never handles the wallet.

Stop conditions: any `balanceUnsealedTransaction` or `submitTransaction` error other than user rejection; a submitted transaction not observed as finalized within the window (state `UNCERTAIN`, never resubmitted blindly); any verification level failing after deploy, revoke or publish; tDUST below 15 before deploy. A failed deploy wastes no tender; a failure after publish means a new tender (rules are immutable after publication).

Token estimates (live parameters, re-measured 2026-12-09 at Preview height 464346, protocol 2001100). Ledger `Transaction.fees()` is documented in the ledger typings as returning **SPECKs**. The denomination is confirmed from three independent public facts: the funding output is 5,000,000,000 atomic NIGHT units (Stars) for 5,000 tNIGHT; the live `nightDustRatio` is 5,000,000,000 SPECK per Star; so the cap is 2.5×10^19 SPECK, which Lace displays as 25,000 tDUST. Therefore **1 tDUST = 10^15 SPECK**, and the preliminary 10.3 estimate stands.

| Transaction | ZK proof | Fee (tDUST) | With 3-block margin (`feesWithMargin`) |
| --- | --- | --- | --- |
| deploy | none | 9.184 | 10.509 |
| revoke | none | 0.055 | 0.063 |
| publish | 1 | 0.103 | 0.118 |
| submit | 1 | 0.450 | 0.514 |
| advance | 1 | 0.108 | 0.124 |
| reveal | 1 | 0.126 | 0.144 |
| evaluate | 1 | 0.159 | 0.182 |
| award | 1 | 0.119 | 0.136 |
| **total** | | **10.30** | **11.79** |

These are lower bounds for the unbalanced transactions: Lace adds a DUST spend to each (its cost-model overheads are not exposed by the ledger bindings at runtime, so they were not computed). For comparison, the owner's DUST registration paid 0.289 tDUST and the faucet transaction 0.747 tDUST. The deploy dominates because it carries the 8 verifier keys.

**Funding requirement for M06-B:** about 12 tDUST for one pass, plan for at least 25 tDUST (covers balancing overhead, margins and one re-preparation of a failed, not uncertain, deploy). Generation: `timeToCapSeconds` 604,815 (≈7 days) to the 25,000 tDUST cap, ≈149 tDUST per hour if linear. The owner observed 23 tDUST about 5 minutes after registration; by any run on 2026-12-09 or later the generated balance should exceed the requirement by a wide margin (a projection; read the balance in Lace before starting). **No additional faucet funding and no repeat registration are needed.** Cardano: 4 anchors at the recorded M03 fee of about 181,090 lovelace each, about 0.72 tADA in total (Preprod, the existing M03 operator wallet; a new anchor run needs its own authorization).

## 15. Owner wallet validation and funding (independently verified)

Owner-performed, 2026-12-08 (Asia/Colombo), separate Chrome test profile; no secret was shared with the engineer or stored in the repository.

- Lace validation: see §2 and §13.
- Funding address (public): `mn_addr_preview1v0ucqglzh4vt6ztt24zmsmxq3y2jxxf4k0k6mnfgu6mr9u7cxrfq05tacq`.

Read-only verification by the engineer, 2026-12-09, through the public indexer subscription `unshieldedTransactions(address)` (no wallet, no submission):

| Transaction | Hash | Block | Time (+05:30) | Result | Fee (SPECK → tDUST) | Effect |
| --- | --- | --- | --- | --- | --- | --- |
| Faucet funding | `1661c94905ebcf8fd1c6777438e59153eba15bd60c37f086330fad4cee6204d6` | 455068 | 2026-12-08 22:57:24 | SUCCESS | 746,706,976,045,715 → 0.747 (paid by the faucet) | created 5,000,000,000 Stars (5,000 tNIGHT), not registered for DUST |
| DUST registration | `2c84b44b9723a358f47d26aa22d911dec665765cc44f50ad5f27c1bf33ab1b70` | 455113 | 2026-12-08 23:01:54 | SUCCESS | 288,902,366,811,921 → 0.289 | spent that output and recreated it registered for DUST generation (`DustInitialUtxo` event) |

The registration hash begins with the owner's recorded prefix `2c84b44b9723a358f47`, and both times match the owner's Lace activity.

**Registration fee discrepancy reconciled.** Lace's pre-registration screen showed a fee of 0 because the wallet needed no existing DUST. A DUST registration may pay its own fee out of the "retroactive Dust" generated by the not-yet-registered Night it registers (`DustRegistration.allowFeePayment`; documented in `@midnightntwrk/wallet-sdk-dust-wallet` 5.1.0 `claimableFeePayment`, "the retroactive Dust a registration may spend on its own fee"). The transaction therefore records a nonzero fee (0.289 tDUST), paid from DUST generated between funding (22:57:24) and registration (23:01:54), not from a prior balance. The two displays describe different things: the amount required from the existing balance, and the fee recorded on chain.

## 16. Limitations

- Lace balancing (`balanceUnsealedTransaction` with a TenderShield transaction), the approval UI, signing, `submitTransaction` and DUST fee payment are untested; the runner path is tested only with a mock wallet. These are the first M06-B risks.
- `fees()` estimates are pre-balancing lower bounds; Lace's DUST input overhead is unknown until the first balanced transaction.
- The DUST balance after 2026-12-08 23:07 is projected, not observed (DUST balances are not queryable by unshielded address on the public indexer).
- Browser deadline checks are advisory; inclusion time decides.
- The tracked toolchain stays at compiler 0.36.1 / Midnight.js 5.0.1 / runtime 0.21.0 / ledger-v9 1.0.2. Docs list newer tested versions (Compact 0.37.0 / Midnight.js 6.0.0). Lace (connector 4.1.0 canary) connected and the browser runtime proved and validated with the pinned toolchain, so no incompatibility has been demonstrated and no upgrade was made.
- 26 dependency advisories accepted for M06-A in developer/operator scope (§11).
- EX-01 (no independent cryptographic proof verification: `verify:ledger` BLOCKED) and EX-02 are unchanged.
- The ≈12 MB WASM (≈5.5 MB gzip) loads only when a Midnight operation is used.
