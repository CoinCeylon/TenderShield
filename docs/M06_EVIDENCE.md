# M06-A evidence — live browser integration and procurement transaction construction

Branch `feature/m06-live-integration` (from develop `f85278e`). M06-A committed as `9a99093`; M06-B1 accepted by the architect on 2026-12-09 and committed on this branch. M06-B2, the first public deployment, was performed by the owner through Lace on 2026-12-09, independently verified and accepted; its tender expired before revocation (§19). M06-B3, the first complete synthetic lifecycle (deploy through award, 8 transactions), was performed by the owner through Lace on 2026-12-10, independently verified and **accepted by the architect on 2026-12-10** (§20); the overall M06 milestone remains open. Implementation 2026-12-08; final review 2026-12-09 (Asia/Colombo). **The only public procurement transactions submitted are the M06-B2 deploy (§19) and the eight M06-B3 lifecycle transactions (§20), all on Midnight Preview with synthetic data; no Cardano anchor was created and neither tender is registered in the public index.** The owner (not the engineer) created a disposable Lace wallet in a separate Chrome profile, validated it against TenderShield, obtained 5,000 tNIGHT from the Preview faucet and registered it for tDUST generation (§15); no recovery phrase, password or key was shared or stored. M06-B1 (§17, 2026-12-09; transaction safety review §18) adds the scoped demonstration grant and the Lace submission workflow, implemented and tested with mock wallets only; no grant activated and nothing broadcast. Everything below is either a genuine local result or a genuine read-only observation of public Midnight Preview data, labelled as such.

## 1. Summary

| Area | State | Evidence |
| --- | --- | --- |
| Wallet compatibility layer | Implemented against `@midnightntwrk/dapp-connector-api` 4.1.0. **Validated by the owner with the official Lace wallet** (`io.lace.wallet`, connector `4.1.0-canary.20260819082604-3b622cb`, Preview, all six methods present). Balancing, signing and submission through Lace were first observed on the M06-B2 deploy (§19), and for all eight lifecycle operations on M06-B3 (§20). | `apps/web/src/lib/wallet.ts`, `wallet.test.ts`, e2e wallet tests |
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

## 17. M06-B1 — controlled live wallet submission (implemented, not activated)

Implemented 2026-12-09 on `feature/m06-live-integration` on top of `9a99093` (M06-A, CI 48267547704 success). Uncommitted, awaiting architect review. **No grant was activated, no wallet signature was requested, nothing was broadcast, no faucet or DUST registration, no Cardano anchor, no index registration.** The only network access was read-only: live Preview ledger parameters for the fee estimate, and the public indexer for state.

### 17.1 Scoped authorization (`apps/web/src/lib/midnight/grant.ts`)

The global `PUBLIC_SUBMISSION_AUTHORIZED` flag is removed. Submission needs **both** of these:

1. **A build that enables grants.** This means `VITE_TENDERSHIELD_SUBMISSION_GRANTS=midnight-preview-demonstration`. The value is not a secret; it is absent by default, so every default build, CI build and deployed preview stays submission-disabled.
2. **A `DemonstrationGrant` issued by the owner on `/demonstration`.** The owner types `I approve TenderShield <scenario> on Midnight Preview` and chooses a validity of 1–6 h.

A grant is bound to:
- Network `preview` (mainnet and anything else are refused).
- One scenario id matching `m06b-<…>`.
- One new tender id.
- The wallet's `rdns` plus its Preview unshielded address, read fresh before every check.
- The 8 operations, in order: deploy, revoke, publish, submit, advance, reveal, evaluate, award. Cancel and noAward are refused, as are unknown operations.
- The expiry: at most 6 h; a grant issued in the future, beyond 5 min of clock skew, is refused.

The contract is `null` until `bindDeployment` succeeds. It accepts only the address computed locally from this scenario's own deploy transaction, and only when all three hold:
- that deploy tx is observed finalized;
- publication verification of that address returns `verified` at level ≥ `deployment`;
- nothing was bound before.

So a recorded M02 contract, or any arbitrary address, can never be bound.

`checkGrant` fails closed with reasons. It enforces:
- the build gate, structural validity and expiry;
- network, scenario, tender, wallet and contract equality;
- the operation is allowed;
- earlier steps are finalized, with no repeats and no step in flight;
- the verified level and contract phase required by each step (deploy: no contract; revoke: `deployment`, phase 0; publish: `revoked`, phase 0; submit and advance: `published`, phase 1; reveal and evaluate: phase 2; award: phase 3).

The grant is a client-side interlock against mistakes, **not an on-chain security boundary**. The contract still enforces identities, deadlines and phases. `authorization.ts` reports the grant decision as the submission blocker.

### 17.2 Lace integration (`runner.ts` `balanceAndSubmit`, `demo-flow.ts`, `pages/demonstration.tsx`)

This uses the pinned `@midnightntwrk/dapp-connector-api` 4.1.0 and ledger-v9 1.0.2, with no new dependencies. One connector method was added to the used set, `getUnshieldedAddress` (now 7). No private key is ever accessed.

The steps run in this order:

1. **Prepare.** Preparation is local: deploy and revoke carry no proof; the other steps are proved by the local proof server through the connector's proving provider. Before construction, the maintenance key, identities and bid opening are already stored in the vault and read back.
2. **Grant check.** Run against a fresh wallet status and account.
3. **Staleness check.**
   - The prepared TTL must have at least 180 s left.
   - The contract windows must allow the step.
   - For a deploy, no contract may exist at the address.
   - For a call, the indexer's latest state transaction must equal the one the call was built on.
   - If the provider is unavailable, the step is not submitted.
4. **Wallet preflight.** The wallet must be connected, on `preview`, and hold a DUST balance at least the minimum (25 tDUST for deploy; the fee limit otherwise). It fails closed.
5. **`balanceUnsealedTransaction(tx, {payFees: true})`.** This is where Lace may show its own prompt.
6. **Inspection of the returned bytes** (`inspectBalancedHex`). It decodes the transaction and checks all of the following:
   - It is the same transaction: same operation, contract and identifiers. *(Superseded by §18.1: the procurement intent is now compared exactly, field by field.)*
   - It has at least one DUST spend.
   - The paid fee is at least the ledger fee and at most the limit. The limit is `feesWithMargin(3) × 2 + 1 tDUST`.
   - There are no unshielded inputs or outputs and no shielded offers.
   - The TTL is at least 120 s away.
7. **TenderShield confirmation panel.** It shows the operation, network, contract, public values, DUST paid, ledger fee, DUST spends, intents, TTL and hash. The tx hash and TTL are persisted first.
8. **Re-check after the owner confirms.** The grant, staleness and wallet are checked again.
9. **`submitTransaction`.**
10. **Independent observation.** The step is finalized only when the indexer shows the exact transaction hash, the expected action and entry point, success, and a block at or below the finalized height.
11. **Verification.** After deploy, the page runs publication verification and binds the contract.

### 17.3 State and recovery

The stages are persisted in a public-only record, `tendershield.m06b-demo.v1`, which is validated on load.

| Condition | Behaviour |
| --- | --- |
| Wallet disconnected, wrong network, wrong account | Refused before balancing; the wallet is not called again |
| Grant absent, expired, mismatched, default build | `SubmissionNotAuthorizedError`; the wallet is never called |
| Stale prepared transaction, state moved, window closed | Refused; prepare again |
| Insufficient tDUST (preflight) or balancing failure | `failed` (nothing broadcast); prepare again |
| Owner cancels in TenderShield or rejects in Lace | `user-rejected`; may prepare again |
| Fee above limit, token transfer, missing DUST spend, different tx | Refused before the confirmation panel |
| Duplicate clicks, concurrent tabs | Web Locks `ifAvailable` plus an in-memory flag; the second attempt gets `ConcurrentOperationError` |
| Provider unavailable | Not submitted; an in-flight observation resumes later |
| `submitTransaction` throws (not a rejection) | `uncertain`, **never resubmitted**; the next step is blocked |
| Unknown outcome | Resolved only by observation. *(Corrected in §18.2: elapsed time is no longer used. It becomes `failed` only on chain evidence that the transaction can no longer be included.)* |
| Observed different action or failure | `failed`; the contract is not bound |
| Reload during preparation or balancing | `failed` ("nothing was broadcast") |
| Reload while awaiting approval | `uncertain` (conservative), resolved by observation |

A wallet response never finalizes a step.

### 17.4 Privacy and security

- The demo record and the grant hold only public values: scenario, tender id, public identities, contract, hashes, stages, the approval statement and the public funding address.
- Identity secrets, the maintenance key and the bid opening exist only in the encrypted vault. The full lifecycle test asserts that none of them, nor the bid amount, appears in the saved record.
- The funding wallet is separate from the synthetic buyer and supplier identities.
- No backend change. PostgreSQL decides nothing. No secret is in source; the single new `VITE_` variable is a non-secret build switch.
- CSP is unchanged. The WASM stays lazy: the page imports only types and light modules and loads the runtime on demand.

### 17.5 Fee inspection (read-only, live)

A deploy prepared in the browser on 2026-12-09 for a synthetic scenario was not submitted. Its live estimate was 9.191 tDUST, 10.517 tDUST with the 3-block margin, giving a refusal limit of 22.034 tDUST and a required balance of 25.000 tDUST. This is consistent with §14 (9.184 / 10.509).

Lace's balancing overhead is still unknown. It is bounded by the limit and shown before confirmation.

### 17.6 Tests

New suites:
- **`grant.test.ts` (15).** Default disabled; each step positive; tampering; network and mainnet; wallet account and rdns; scenario and tender; recorded contracts; cancel and noAward; ordering, duplicates and in-flight steps; level and phase; expiry and future grants; `bindDeployment`; storage.
- **`runner.test.ts` (20, rewritten).** Missing authorization (wallet untouched); 5 preflight failures; stale or not freshly prepared; persist order; owner rejection; wallet rejection; insufficient funds; real inspection rejects a different tx and a missing DUST spend; fee and transfer limits; re-check after confirm; unknown outcome never retried; concurrency lock; observation with an unknown TTL.
- **`demonstration.test.ts` (6).**
  - The full mocked 8-step lifecycle against a simulated chain. Deploy and revoke are genuine transactions applied to the reference `LedgerState`. Calls use genuine local contract execution: AWARDED, the expected winner and the exact bid amount, all finalized only by observation, with the grant bound after the deploy.
  - Default build, wrong scenario, no grant and a recorded contract are all refused without touching the wallet.
  - Unknown outcome, then reload, then resubmission blocked, then still uncertain, then failed on chain evidence of expiry (§18.2), then re-preparation allowed.
  - Interrupted confirmation, then reload, then uncertain; an observation mismatch fails the step.
  - The bid opening is stored before construction and reused.
  - Timing windows, tampered records, and the public-only record.

Updated suites: `authorization.test.ts`, `wallet.test.ts` (reload recovery, TTL, `readWalletAccount`, 7 methods) and `publication.test.ts`. The e2e suite adds a `/demonstration` test (disabled by default, no grant control, no wallet call, synthetic scenario) and the route in the responsive test.

Regression, 2026-12-09, Node 22.23.5 / pnpm 10.34.9:

| Command | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | pass |
| `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm db:check` | pass |
| `pnpm test` | shared 23, api 17, cardano 36, coordinator 34, web 177 + 3 gated skips = **287 passed** (before the §18 safety review; final: **306**, §18.7) |
| `pnpm test:integration` | pass |
| `pnpm test:e2e` | **60 / 60** (desktop, mobile, narrow) |
| `TS_PROOF_SERVER=1` proving integration | 2 / 2 pass (genuine proofs; `constructCall` now also returns the post-state) |
| `verify:ledger` | exit 2, EX-01 BLOCKED (unchanged) |

Browser check (production preview, CSP enforced, separate `127.0.0.1` origin with a fresh synthetic vault):
- A scenario was created and a deploy prepared, with the fee shown.
- "Balance with wallet and review" is disabled and no grant control is rendered.
- After a reload, the prepared step became "Failed — interrupted before submission; nothing was broadcast".
- No horizontal overflow at phone width.

### 17.7 Remaining compatibility uncertainties (need the first real interaction)

1. Whether Lace 4.1.0-canary implements `balanceUnsealedTransaction` for these transactions (deploy with 8 verifier keys; maintenance update) and where its prompt appears: at balancing, at submission, or both.
2. Whether Lace exposes `getUnshieldedAddress` (M06-A observed the 6 earlier methods only). If it does not, the account check fails closed and the grant cannot be used, so a code change would be needed.
3. Whether the DUST spend appears in `intents[*].dustActions.spends` as the inspection expects. *(Largely settled in §18.1: the Midnight wallet SDK puts it in a separate fee intent, confirmed on 4 recorded Preview transactions. Lace itself is still unobserved.)*
4. The real balancing overhead and whether `payFees: true` is accepted.
5. Whether a deploy as large as this one is accepted by the node at all (no size check beyond the ledger's).
6. Web Locks availability in the owner's Chrome (expected: available).

The design never guesses: each of these fails closed.

### 17.8 Proposed synthetic demonstration configuration

- **Scenario:** `m06b-demo-YYYYMMDD-<6 hex>`, generated in the browser.
- **Title:** "Synthetic demonstration: municipal road-maintenance services (illustrative)".
- **Rules:** budget LKR 20,000,000.00 (2,000,000,000 cents); minimum experience 3 years and warranty 2 years.
- **Supplier:** one synthetic approved supplier, `TS-DEMO-SUPPLIER-A` / `synthetic-demo-attestation-a`, ceilings 10 / 5.
- **Bid:** one sealed bid of LKR 16,500,000.00, experience 4, warranty 2. Expected deterministic award: that bid.
- **Windows:** submission closes T0 + 45 min (extended to 120 min for M06-B2, §18.6), where T0 is deploy preparation; reveal closes 20 min later. They are not started until deploy is prepared under an active grant.
- **Fees and funding:** about 12 tDUST plus balancing overhead; at least 25 tDUST at start. No faucet and no repeat registration.

### 17.9 Exact owner interactions (only after M06-B2 authorization)

Use the owner's Chrome test profile with Lace. **Never share a recovery phrase, password or key.**

1. The engineer builds and serves with the grants setting, for example:
   `VITE_TENDERSHIELD_SUBMISSION_GRANTS=midnight-preview-demonstration pnpm --filter @tendershield/web build`, then `preview`.
   The proof server, API and PostgreSQL are running.
2. On the Wallet page, connect Lace on Midnight Preview and confirm all 7 used methods are present.
3. On Live demo:
   - Create or unlock the vault, then read the wallet account and DUST balance.
   - Confirm the address is `mn_addr_preview1v0ucqglzh4…tacq` and that DUST is at least 25.
   - Check the local prover.
4. Create the synthetic scenario. Then type the approval statement exactly and choose a validity of, for example, 3 h.
5. For each step in turn:
   1. **Prepare and prove locally.**
   2. **Balance with wallet and review.** Approve in Lace only if Lace shows Midnight Preview and a fee within the shown limit; otherwise reject.
   3. Read the TenderShield confirmation panel and press **Confirm and submit**, or **Cancel**.
   4. Wait for "Finalized (observed)" before the next step.
6. Stop immediately and report if:
   - any step shows Uncertain or Failed after submission;
   - a Lace prompt differs from the panel;
   - a fee exceeds the limit;
   - the DUST balance falls below the next step's requirement.

### 17.10 Readiness for the first deployment transaction

The software is ready for the first deploy, subject to architect review and explicit owner authorization (M06-B2). The deploy is the most expensive and most informative step: it exercises balancing, inspection, confirmation, submission and observation, and it settles uncertainties 1–5. If Lace's behaviour differs from the connector specification, the flow stops before broadcast. Index registration and Cardano anchoring remain separate, later authorizations.

## 18. M06-B1 final transaction safety review

Performed 2026-12-09 after the architect's conditional acceptance. Code was inspected and corrected where needed; nothing was broadcast, no grant activated, no wallet connected for signing. The only network access was read-only: indexer schema introspection, the latest block timestamp, and four recorded M02 transactions.

### 18.1 Balanced-transaction intent integrity (finding: identifier check was insufficient; fixed)

**Finding.** The previous check required all prepared transaction identifiers to be present and exactly one action of the right kind at our address. Against the pinned ledger, identifiers did not change when an intent's DUST actions or TTL changed, so they do not prove the intent is unchanged. `toString()` is abbreviated (939 characters for a 16 KB deploy) and cannot be used for comparison.

**Fix.** `runner.ts` now has `intentIntegrityProblems` and `actionFingerprint`, and `checkBalancedTransaction` re-decodes the prepared bytes and compares them exactly.

The procurement intent is located at its prepared segment and must be unchanged:

| Action | Compared exactly |
| --- | --- |
| Deploy | Address and the complete initial `ContractState` bytes: rules, deadlines, registry, verifier keys, maintenance authority |
| Maintenance update | Address, counter, `dataToSign` bytes (covering the updates) and signatures |
| Call | Address, entry point, communication commitment, guaranteed and fallible public transcripts (canonical encoding), proof bytes |

The intent's TTL must be unchanged. It must carry no added DUST actions and no unshielded offer.

**Permitted wallet changes**, matching what the Midnight wallet SDK 5.1.0 does (`Transacting.balanceTransactions`: a new `Intent` at the next free segment with `DustActions(spends, registrations=[])`, merged in):
- additional intents with no contract action, no unshielded inputs or outputs, no NIGHT registration, and at least one DUST spend;
- binding.

**Refused:**
- the procurement segment missing;
- any change to its action, operation, address, deployment, maintenance update, public inputs or proof;
- an extra contract action anywhere;
- DUST actions inside the procurement intent;
- a NIGHT-for-DUST registration;
- any unshielded transfer, or any shielded (Zswap) offer;
- a changed TTL;
- missing identifiers.

A value the pinned API cannot compare exactly (an unknown class instance) throws, so submission is blocked rather than guessed.

**Evidence.**
- **Genuine balancing accepted:** 4 recorded M02 Preview transactions (deploy, revoke, publish, submit; public, fetched read-only, fixture `apps/web/src/lib/fixtures/m02-balanced-transactions.json`), balanced by the wallet SDK, all pass. Each has the procurement intent alone in its segment and one separate fee intent with exactly one DUST spend and no registration or transfer.
- **Genuine wallet output for a different transaction refused:** a deploy intent against the revoke transaction, and a publish intent against the submit transaction.
- **All 8 TenderShield transactions** built and proved with the real local proof server pass the production check after binding.
- **Forged variants refused**, each with its own negative test: substituted deploy state, forged maintenance update, cancel substituted for publish, another contract address, a transcript built on another state, an extra action in our intent or in another intent, a changed TTL, a missing segment, missing identifiers, DUST actions in our intent, a NIGHT registration, an empty extra intent, unshielded outputs in our intent or another, and an uncomparable value.

**Remaining limit.** Lace's own output has not been observed. If Lace balances differently from the SDK (for example by adding DUST actions to our intent), the check refuses and nothing is submitted. The flow would then need an informed change, not a guess.

### 18.2 Uncertain-transaction recovery (finding: elapsed-time expiry; fixed)

**Finding.** An uncertain step became `failed` when the indexer did not find its hash after TTL + 120 s by the device clock.

**Fix.** `observeOnce` concludes expiry only from chain evidence. The pinned ledger rejects an intent in any block timestamped after its TTL ("Intent TTL has expired"; reproduced at TTL+1 s, accepted at TTL+0), and block timestamps do not decrease. The step expires only when all of these hold in one pass:
1. the node's finalized head is indexed with the same block hash;
2. that block's timestamp is later than the **latest** intent TTL plus 60 s;
3. after (1) and (2), the indexer finds the transaction neither by hash nor by any recorded ledger identifier.

The indexer schema was confirmed by introspection: `transactions(offset:{identifier})` and `block(offset:{height}){timestamp}` (ms). Expiry stays uncertain in each of these cases:
- the TTL is unknown;
- the client lacks either query;
- the head is not indexed;
- the indexer and node disagree;
- any provider error occurs.

A transaction found by identifier under another hash is not resolved automatically (manual review); the step stays blocked. The failure reason records the finalized height and block time used. The persisted TTL is now the latest across intents; the earliest still drives the "expires too soon" check.

**Durability.** The step's identifiers (at preparation), the transaction hash and the latest TTL are persisted before `submitTransaction`. A storage failure at that point aborts before confirmation and before submission (tested).

### 18.3 Reload, cross-tab and replacement (findings: stale-tab attempt, overwritable record; fixed)

**Findings.**
- `submitStep` trusted the page's in-memory record. A second tab still showing "prepared" could start an attempt after the first tab had persisted "uncertain": the lock serialised the two attempts but did not invalidate the stale copy.
- A new scenario or a stale write could overwrite an unresolved step.
- Opening a second tab ran reload recovery even while another tab was mid-submission.

**Fixes.**
- **Inside the submission lock, `submitStep` re-reads durable storage** (`readStoredRecord`). It requires the same scenario, the stored step byte-identical to the page's, no step in flight, and the stored identifiers equal to the prepared transaction's. Immediately before `submitTransaction`, the stored step must still equal this attempt's own persisted state.
- **`saveRecord` refuses**, for every caller and tab (`UnresolvedAttemptError`):
  - replacing a scenario that has a step in flight;
  - any write that changes an in-flight step's transaction hash, which includes a return to preparation.
- **The page performs reload recovery only while holding the submission lock.** Otherwise it shows the stored record read-only.

**Tested:**
- a stale tab is refused before the wallet;
- stale re-preparation is refused;
- a new scenario is refused;
- a new grant for another wallet account still sees the step in flight;
- another tab rewriting the step during confirmation stops the attempt;
- an account switch between balancing and submission stops the attempt;
- in each case, exactly one wallet submission occurs.

**Residual.** Storage is per browser profile. Another browser or profile, or manually cleared storage, has no record of the attempt. The contract still enforces phases, so a duplicate call fails on chain, while a duplicate deploy would create a separate contract and spend its fee. The page is the only supported path.

### 18.4 Grant and wallet binding, re-checked before submission

Before balancing and again immediately before `submitTransaction`, the following are re-read and checked:
- the grant: build gate, structure, expiry, network, scenario, tender, operation, order and in-flight state, evaluated against the durable record;
- wallet connection, network and account, read fresh from the wallet;
- staleness: prepared TTL, contract windows, latest state transaction **and** exact state bytes;
- the stored step.

**Finding.** `prepareCall` built on the verification snapshot but recorded the state-transaction hash from a separate indexer read. The grant's phase check used whatever report the page held.

**Fix.**
- Preparation requires the snapshot to equal the indexer's latest state byte for byte, and records those bytes.
- Staleness compares bytes as well as the hash.
- `submitStep` refuses a report whose snapshot is not the state the call was built on.

The phase checked by the grant is therefore the phase of the exact on-chain state the transaction was built on, which is unchanged at submission. The grant remains a browser-side operator guard. It is not an on-chain security boundary; the contract enforces identities, deadlines and phases.

### 18.5 Fee and validity

- **The DUST fee shown is Σ `DustSpend.vFee`:** the fee value each spend declares. It is not the value of the DUST inputs or the change, which are hidden in the spent nullifier and the new commitment. On the 4 recorded transactions it equals the single fee spend's `vFee`.
- **The ledger fee** is `tx.fees(params)` of the balanced transaction under current parameters.
- **Checks kept:** paid ≥ ledger fee; both ≤ limit (`feesWithMargin(3)×2 + 1 tDUST`); minimum starting balance 25 tDUST for deploy.
- **Content:** only the procurement action plus permitted fee intents (§18.1).
- **The recipient of DUST change cannot be read from the bytes.** It is bound by the DUST spend proof, which the ledger verifies.
- **Validity:**
  - prepared TTL 15 min;
  - ≥ 180 s remaining before balancing;
  - ≥ 120 s at the final check after confirmation.
- **New:** revoke, publish and submit transactions now carry a TTL no later than `submissionEnd − 30 s`, and reveal no later than `revealEnd − 30 s`. A late transaction is dropped unincluded (no fee) instead of failing in the contract.
- **New:** advance, reveal and evaluate wait 60 s past their deadline by the device clock, a margin against block time.

### 18.6 Demo timing and usability

- **When deadlines are fixed.** The immutable deadlines are chosen when the deploy is prepared: `prepareDeploy` with `scheduledConfig(record, now)` sets T0 = preparation time, `submissionEnd` = T0 + 45 min and `revealEnd` = +20 min. They become immutable when the deploy is included.
- **Discarding a stale preparation.** If the deploy is not submitted (stale, expired, rejected, interrupted before submission or failed before broadcast), preparing again chooses new deadlines and a new address. The old bytes existed only in memory. A deploy that may be on chain blocks re-preparation until chain evidence resolves it.
- **Time budget.** With S = T0 + 45 min, revoke and publish must be prepared by S − 15 min, leaving about 30 min after a 15-minute deploy TTL for three finalized steps, verification and the bid. Reveal opens at S + 60 s and closes for preparation at R − 5 min. Evaluate and award follow R + 60 s. Total about 70 min plus finalization waits. No window has started.
- **M06-B2 change (owner-approved 2026-12-09):** `DEFAULT_SCHEDULE` submission window extended from 45 to 120 min (reveal stays 20 min). The deploy is now its own review checkpoint before revoke, and publish and submit must be included before `submissionEnd`, so 45 min left only about 20 min for that review. The scenario stores its schedule when it is created, so a scenario created before this change keeps 45 min. Lifecycle is about 2.5 h; choose a grant validity of at least 4 h (maximum 6 h).
- **Usability.** All eight operations are driven from the Live demo lifecycle table: Prepare, Balance with wallet and review, Confirm, then Observe, with auto-observe every 20 s.

### 18.7 Verification

- **Tests:** `intent-integrity.test.ts` (14, new). `runner.test.ts` is 22, including 3 new observation tests with chain-time expiry, identifier lookup and the race. `demonstration.test.ts` is 9, including 3 new (cross-tab and replacement; persistence, stored-step change and account switch; exact-state binding).
- **Regression 2026-12-09:**
  - `pnpm install --frozen-lockfile`, typecheck, lint, build, `db:check`, `test:integration`: pass;
  - `pnpm test`: shared 23, api 17, cardano 36, coordinator 34, web 196 + 3 gated skips = **306 passed**;
  - `pnpm test:e2e`: **60 / 60**;
  - `TS_PROOF_SERVER=1` proving with the integrity check: 2 / 2;
  - `verify:ledger`: EX-01 BLOCKED (unchanged).
- **Builds:**
  - The default production build compiles the gate to `{}?.VITE_TENDERSHIELD_SUBMISSION_GRANTS === "midnight-preview-demonstration"`, which is false: submission disabled.
  - A scratch build with the variable set inlines the value, so the switch works when deliberately set; it was deleted.
  - Neither `.env`, `.env.example` nor CI sets it.
- **Privacy screening:** 30 candidate files (21 modified, 9 untracked) checked against 173 secret values from `.env` and the ignored `wallets/` files: 0 exact matches. Keyword matches are documentation prose only. The new fixture holds only public recorded chain data.

- **CI layout fix (after commit `d6e3d29`):** CI run 48292662632 failed 4 desktop end-to-end overflow checks. With Linux fonts, the header's single row (brand, 7 links, 3 status badges) was wider than its 1,232 px content box once the "Live demo" link was added. Reproduced locally with wider fonts (Verdana: 1,449 px at 1,440). Fixed in `index.css`: the nav links wrap as whole labels, and the status badges move to a second header row when space runs out. No overflow hiding, and no test changed. Verified with the default font, Verdana and Courier New at 11 widths (320 to 1,920 px) on `/`, `/auditor` and `/demonstration`: no overflow. The tablet/desktop header is at most 122 px tall; mobile and narrow are unchanged. `pnpm test:e2e` 60 / 60.

### 18.8 Residual limitations

1. Lace's balancing output, prompt placement and `getUnshieldedAddress` support remain unobserved (§17.7); every mismatch fails closed.
2. Expiry assumes the indexer has processed every transaction of a block it serves.
3. A transaction seen by identifier under another hash needs manual review.
4. Protection against duplicate attempts is per browser profile (§18.3).
5. Deadline checks use the device clock with margins. The TTL cap makes late submit and reveal transactions drop unincluded, while early advance, reveal or evaluate is prevented only by the 60 s margin.
6. EX-01 and EX-02 are unchanged.

## 19. M06-B2 — first genuine Lace deployment (accepted; tender expired before revocation)

**Scope of this evidence.** On 2026-12-09 the owner deployed the TenderShield procurement contract to Midnight Preview manually through Lace, under a scoped demonstration grant. This was the authorized M06-B2 checkpoint, which covered the deploy only. **It is not a completed procurement lifecycle.** Revoke, publish, submit, advance, reveal, evaluate and award were never prepared for broadcast or submitted. The tender's immutable deadlines and the grant then expired unused. No Cardano anchor was created and the tender is not registered in the public index.

### 19.1 Deployment facts

| Item | Value |
| --- | --- |
| Scenario | `m06b-demo-20261209-a4562b` (synthetic; schedule 120 / 20 min) |
| Contract address | `e1e21db07e0dac7a392bbd3f6f6ff4faceddd2ade698b1639eec897f1f58cd47` |
| Deploy transaction | `5f2094ce32b1a6ddf0705d2433bc0e8f00e9100c45914ff6663ed57598c3825e`, result SUCCESS |
| Block | 466492, hash `ad5904c3ebd9bed82045c67663585391d5a353d878d87c4f56754c3da7121f39`, timestamp 2026-12-09T12:30:06Z |
| T0 (deploy prepared) | 2026-12-09T12:22:13Z |
| Immutable deadlines | `submissionEnd` 2026-12-09T14:22:13Z; `revealEnd` 2026-12-09T14:42:13Z |
| TenderShield observation | "Finalized (observed)", deployment verified at level `deployment`, phase 0, grant bound to the contract (2026-12-09T12:30:45.547Z, owner-reported) |
| Fees | Estimate 9.193 tDUST (unbalanced); ledger fee at inclusion 9.319 tDUST (indexer `fee` 9319066057142858 SPECK); paid by Lace (`DustSpend.vFee`) 11.965 tDUST; limit 22.040 tDUST |

### 19.2 Independent read-only verification

The engineer ran a script against the public Preview indexer (v4 GraphQL) and node RPC. It used `@midnightntwrk/ledger-v9` and the generated contract module directly, not the page's own verifier. It sent no transaction and read no browser storage. It ran on 2026-12-09 at 12:34:16Z, and again on 2026-12-10 at 04:27:29Z, after both deadlines. Every check passed both times:

- **Inclusion:**
  - exactly one indexed transaction with the hash, result SUCCESS, block 466492;
  - finalized on the node (finalized head 466531 on the first run and 476045 on the second);
  - the node's canonical hash at 466492 equals the indexer's.
- **Raw bytes:**
  - the deserialized transaction reproduces the hash and both identifiers;
  - segment 1 has exactly one action, a `ContractDeploy` at the address, with no DUST actions or token offers;
  - segment 2 is the wallet's fee intent: one DUST spend, no registration;
  - no unshielded offers and no shielded (Zswap) offer.
- **Contract state:**
  - the latest indexed action at the address is still the deploy, and the state bytes equal the deploy's initial state;
  - there are exactly 8 operations (advance, award, cancel, evaluate, noAward, publish, reveal, submit);
  - every verifier key is byte-equal to `apps/web/src/contract/verifier-keys/*.verifier` and to its manifest SHA-256.
- **Maintenance authority:** 1 key, threshold 1, counter 0, so it is **not revoked**. Chain data alone cannot show that this key is the one in the owner's vault. The revoke construction checks that, and the ledger would verify the signature.
- **Rules:**
  - phase 0 (DRAFT); budget 2,000,000,000 cents; minimum experience 3, minimum warranty 2;
  - deadlines as in §19.1, with a 20-minute reveal window;
  - one registered synthetic supplier (`TS-DEMO-SUPPLIER-A`, `synthetic-demo-attestation-a`, ceilings 10 / 5);
  - `nextIndex` 0, no winner.
- **Fee:**
  - the declared DUST fee (11.965) covers the ledger fee at the inclusion block's parameters (9.319) and is within the 22.040 limit;
  - Lace paid about 2.646 tDUST (about 28 %) above the ledger fee.

### 19.3 Compatibility questions settled (§17.7)

1. Lace balanced and submitted the deploy, the largest transaction (8 verifier keys). The owner reported one Lace proving/signing prompt with password confirmation.
2. `getUnshieldedAddress` is available: the grant's wallet-account binding succeeded.
3. Lace balanced exactly as the Midnight wallet SDK does (§18.1): the procurement intent was left untouched and a separate fee intent carried one DUST spend. The exact procurement-intent comparison accepted it.
4. The overhead is about 2.6 tDUST above the ledger fee for the deploy, well within the limit. Overheads for the other operations are still unobserved.
5. The node accepted the deploy at this size.
6. Web Locks: not observed separately; the submission completed through the locked path.

The revoke step (an empty-committee `ReplaceAuthority` with no proof) and the seven circuit calls were unobserved with Lace at M06-B2; M06-B3 observed all of them (§20.4).

### 19.4 Expiry and status (2026-12-10)

The deployed contract remains on Preview as genuine M06-B2 engineering evidence: deployed and verified, never revoked, never published.
- `submissionEnd` passed on 2026-12-09 at 14:22:13Z without revocation or publication.
- The contract still has its maintenance authority. Its rules are therefore not yet immutable in the M04/M05 sense, though nobody intends to use that key again.
- `publish` and `submit` require block time before `submissionEnd`, so this tender can never open or receive bids.
- The page's own timing checks already refuse to prepare revoke or publish for it (`timingProblems`).
- **No further transaction will be sent to it.**

The owner's grant for this scenario has also expired. A new demonstration (M06-B3) needs a new synthetic scenario, a new deploy with new deadlines, and a new owner-approved grant.

### 19.5 Vault passphrase loss and recovery for M06-B3 (2026-12-10)

**Event.** The owner forgot the passphrase of the encrypted vault at `http://127.0.0.1:5173`, which holds the M06-B2 scenario's buyer and supplier identities and its maintenance key. No copy was saved. The vault has no recovery path by design (PBKDF2-SHA-256 with 600,000 iterations and AES-GCM). Nothing was decrypted, weakened or bypassed. Only the M06-B2 tender is affected; it is expired and needs no further transactions (§19.4).

**Recovery (no code change, nothing deleted):**
1. **Unresolved attempts:** a read-only check of the old site's storage found the deploy finalized, the other seven steps `idle` and no transaction journal. The chain showed only the deploy at the contract (re-verified at 04:27Z, 04:46Z and 05:31Z).
2. **Export of the old vault:** done without the passphrase.
   - Chrome's console paste protection blocked a console snippet, so the engineer served a temporary read-only page at the same address from the ignored build output (`apps/web/dist/local-vault-export.{html,js}`). It made no network requests and was never part of the source tree.
   - It refused to run when no vault existed (so it could not create an empty one) and opened the database without an upgrade.
   - It exported the vault metadata, the 3 encrypted records (buyer identity, supplier identity, maintenance key) and the public `tendershield.*` browser records (scenario `m06b-demo-20261209-a4562b`), with a SHA-256 of the file.
   - It was tested on a throwaway address first, matching the source exactly and leaving it unchanged. It was deleted after use.
   - The owner keeps the export offline. It can be restored only into a site with no TenderShield vault and is usable only with the original passphrase.
3. **Old site preserved:** the original vault and scenario record at `127.0.0.1:5173` were left untouched. Browsers keep storage per address (scheme, host and port), so if the passphrase is remembered the old vault opens there as before. That site is not to be used for further demonstration submissions.
4. **New site:** M06-B3 runs at `http://m06b3.localhost:5173`, the same preview server and the same build (`b4367bf`, grants enabled).
   - Chrome resolves `*.localhost` to the loopback address and treats it as a secure context, so Web Crypto and Web Locks work.
   - It reaches the API, the local prover (`/proof-server`) and the contract artifacts (`/zk/procurement`) through the same proxies.
   - The submission lock and the scenario-replacement guard (§18.3) apply per site. The old site has no unresolved attempt, so the two sites cannot hold competing attempts.
5. **Wallet funding:** Lace holds the funds in the extension, so they were unaffected. The owner connected the existing Lace account to the new site, after Lace's own authorization prompt.

**Owner-reported readiness at the new site:**
- Lace Midnight account #0 on Preview, all 7 connector methods present, funding address unchanged, 5,336.040 tDUST available.
- Local prover available (9.0.2); API connected.
- New vault created, its passphrase saved by the owner, and an encrypted backup exported (2,142 bytes).
- New scenario `m06b-demo-20261210-376cf0` with windows of 120 and 20 minutes.
- No grant approved, no deploy prepared, no deadline started, nothing broadcast.

**Engineer checks (2026-12-10 05:31Z):**
- `feature/m06-live-integration` is at `b4367bf`, equal to its remote. The served build dates from that commit, and its grant gate is compiled enabled.
- `127.0.0.1:5173` and `m06b3.localhost:5173` both serve the app and the API, and the database is connected.
- Proof server 9.0.2 is up (about 1.1 GiB in use); PostgreSQL is healthy.
- Preview node and indexer are reachable. The latest indexed block (476682, 05:30:54Z) was 18 s behind the local clock, well inside the 300 s skew allowance.
- About 6.8 GiB of disk is free, which is enough: proving uses memory, not disk.

## 20. M06-B3 — first complete synthetic lifecycle through Lace (accepted 2026-12-10)

**Scope of this evidence.** On 2026-12-10 the owner ran the full demonstration lifecycle manually through Lace at `http://m06b3.localhost:5173` (§19.5), under a scoped 4-hour demonstration grant: deploy, revoke, publish, submit, advance, reveal, evaluate and award. Every amount, identity and attestation is **synthetic**, and everything ran on Midnight Preview, a test network. It is a genuine on-chain run of the procurement contract, not a real procurement. No Cardano anchor was created, the tender is not registered in the public index, and the backend decided nothing.

**Architect decision (2026-12-10):** M06-B3 live Midnight procurement execution is **accepted** on the basis of the independent verification below. The overall M06 milestone remains open; M06-C (dual-chain integration of this tender) is planned in [M06C_PLAN.md](M06C_PLAN.md) and not authorized.

### 20.1 Run facts

| Item | Value |
| --- | --- |
| Scenario | `m06b-demo-20261210-376cf0` (synthetic; schedule 120 / 20 min) |
| Contract address | `b16b5e1665643a3a47a24191a6bd522d386ba2a17ec4f068ce7436a1713f7612` |
| Tender / buyer identity | `6b52a3fae45e0063599168079fad2147b274987cdfbab38dbbeb0aed320480dd` / `e9f77bdcd6a970fb75e41210f4ec52a46fc5628ab31b11cef505e4af7b6b6077` |
| Supplier identity | `41b59ae1a932bfe7d459c95891b1f0330e47e5cfd17ed08a9a3913ea22ed4917` (`TS-DEMO-SUPPLIER-A`) |
| Immutable deadlines | `submissionEnd` (S) 2026-12-10T07:36:55Z; `revealEnd` (R) 2026-12-10T07:56:55Z (T0 = 05:36:55Z) |
| TenderShield final observation | verified, level `published`, phase 4 (AWARDED), 2026-12-10T08:15:59.879Z (owner-reported) |
| Fees | on-chain declared DUST fees (`DustSpend.vFee`, paid by Lace) 16.535 tDUST in total; ledger fees at the inclusion blocks' parameters 11.309 tDUST; fee total reported by the TenderShield UI 16.530 tDUST |

| # | Step | Block | Block time (UTC) | vs deadline | Transaction | Paid / ledger fee (tDUST) |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Deploy | 476774 | 05:40:06 | S − 116.8 min | `de3cfc8b2783dbe7d1d853fe173a1e37f7739eb6e012a1cd0ef15a06218c9a73` | 11.952 / 9.319 |
| 2 | Revoke (`ReplaceAuthority`) | 476813 | 05:44:00 | S − 112.9 min | `3337d104b2d58cf1c059eb3a5b996ae3f5788aaeff022225c857eb81c6126a8d` | 0.519 / 0.176 |
| 3 | Publish | 476867 | 05:49:24 | S − 107.5 min | `ca1f3ecc99e0462a48724052c7717e1bdfa77763ae1d4cee5409dc63a965558d` | 0.581 / 0.229 |
| 4 | Submit (sealed bid) | 476913 | 05:54:00 | S − 102.9 min | `4169aa1e620695023b233bbc92a828d2635ea389710f7ec933eda9f515f9e8d5` | 1.015 / 0.575 |
| 5 | Advance | 478048 | 07:47:48 | S + 10.9 min | `e7685159d99db1e87f31bed894b2bd0ba0f09d50b6c4a3742517357c81a6902d` | 0.599 / 0.234 |
| 6 | Reveal | 478084 | 07:51:24 | R − 5.5 min | `d3c7c821677cac667e9a4449c61d8ce6eba22921d986882aa443dce11d3ff0d7` | 0.611 / 0.252 |
| 7 | Evaluate | 478276 | 08:10:36 | R + 13.7 min | `da2b5da1ac8c45b5787ea21b0a9a71ad5be9238d69394e1fd69d8ea42da1f5d7` | 0.656 / 0.279 |
| 8 | Award | 478318 | 08:14:48 | R + 17.9 min | `20d8348ce11a74e048074441520d05d0de8793681f6ccc37852283c00d7973cc` | 0.601 / 0.245 |

The owner reported only block heights. The engineer identified the transactions from the chain.

The chain carries **eight canonical, finalized transactions**. **Six are proof-bearing** procurement circuit calls (publish, submit, advance, reveal, evaluate, award). The other two carry no zero-knowledge proof: the deploy, and the signed maintenance update that revokes the authority.

**Fee discrepancy (unexplained).** The UI reported 16.530 tDUST. The sum of the on-chain declared DUST spends is 16.534608 tDUST, about 0.0046 tDUST more. The cause has not been determined, and no explanation is asserted here. The on-chain figure is the authoritative record of what was declared.

### 20.2 Independent read-only verification (2026-12-10 08:18:04Z)

The engineer ran a script against the public Preview indexer (v4 GraphQL) and node RPC, as in §19.2. It used `@midnightntwrk/ledger-v9` and the generated contract module directly, not the page's own verifier. It sent no transaction and read no browser storage. Node finalized head at the time: 478346. Every check passed:

- **Per transaction (all 8):**
  - exactly one transaction in the block acts on the contract, with result SUCCESS;
  - the block is finalized on the node, and the node's canonical block hash equals the indexer's;
  - the deserialized raw transaction reproduces the hash and has exactly one contract action, of the expected kind and entry point (`ContractDeploy`, `ContractUpdate`, then `ContractCall` publish, submit, advance, reveal, evaluate, award), matching the indexer;
  - the procurement intent carries no DUST action or token offer; the wallet's separate fee intent has exactly one DUST spend and no registration;
  - no unshielded offer and no shielded (Zswap) offer, so no token moved;
  - the declared DUST fee covers the ledger fee at the inclusion block's parameters;
  - the phase after each step is as expected: 0, 0, 1, 1, 2, 2, 3, 4.
- **No other actions:** a full independent block-by-block scan of 476774–478346 (1,573 blocks) found exactly these 8 contract actions at the address and no others. The latest indexed action is the award.
- **Verifier keys:** exactly 8 operations; all eight on-chain verifier keys match the pinned manifest SHA-256.
- **Maintenance authority:** the deploy state had 1 key with counter 0. The revoke was a single `ReplaceAuthority` to an empty committee, and the final state has 0 keys, threshold 1 and counter 1. **Revoked:** no key can change the contract any more, so the rules and verifier keys are now immutable.
- **Rules and deadlines:** budget 2,000,000,000 cents, minimum experience 3 and minimum warranty 2, with the deadlines in §20.1. They are identical in the deploy state and the final state. Deploy, revoke, publish and submit were included before S; advance and reveal in [S, R); evaluate and award after R.
- **Registry:** one registered supplier, the expected identity (`TS-DEMO-SUPPLIER-A`).
- **Sealed commitment:**
  - after submit, there was exactly one commitment for the supplier, `f18fd86abc5de1cfe6247a9e5789d9c65fd5862f3e54cc5c1413cbaab4228e59`, and one slot (index 0) marked unrevealed with amount 0;
  - no bid value was public before reveal.
- **Reveal:**
  - after reveal, slot 0 was revealed with amount **1,650,000,000 cents (LKR 16,500,000.00)**, and the commitment was unchanged;
  - the ledger accepted the reveal proof against the on-chain `reveal` verifier key;
  - experience and warranty are checked in the reveal circuit but are **not independently readable from on-chain state**:
    - `reveal` (`procurement.compact`) passes them to the commitment check and to the minimum and ceiling assertions, but discloses only the supplier identity and `disclose(a)`, the amount;
    - a successful reveal therefore shows only that the hidden values satisfy minimum experience 3 ≤ e ≤ ceiling 10 and minimum warranty 2 ≤ w ≤ ceiling 5;
    - the exact synthetic values (4 / 2) are known only from the scenario definition and the owner's vault.
- **Outcome:** phase 4 (AWARDED), winner present and equal to the expected supplier, winning amount 1,650,000,000 cents, winning index 0, within budget.
  - The evaluate state (phase 3) already carried the same winner and amount.
  - The outcome was decided by the contract on Midnight. PostgreSQL and the API took no part.

### 20.3 Temporary server interruption during the run (recovered)

- **What happened:**
  - Between submit (05:54Z) and advance, the local `vite preview` server (port 5173) and the API (port 4000) stopped. The page was still open, so the app kept running in the browser.
  - When the owner prepared Advance, the browser could not fetch `keys/advance.prover`, and the page failed safely with `ArtifactUnavailableError`.
  - Nothing was broadcast, and the contract stayed OPEN (phase 1).
  - **Cause (established at closeout):** both servers ran as preview processes of the engineer's Claude desktop session. The app's process log records both as "stopped by the app" at **2026-12-10T06:08:12Z**, after submit and about 1 h 29 min before S; the preview log shows termination by `SIGTERM`. The app did not record what triggered the stop. The restarted pair was stopped the same way at 08:14:56Z, 8 s after the award block (08:14:48Z), so it did not affect the run.
- **Diagnosis (07:41:30Z):**
  - nothing was listening on 5173 or 4000;
  - all 24 compiled artifacts in `packages/contracts/midnight/generated/procurement/` matched the tracked manifest (`apps/web/src/contract/artifact-manifest.json`) by size and SHA-256, so no artifact was missing or altered;
  - the proof server (Docker, port 6300) was still running.
- **Recovery:**
  - The engineer restarted both servers from the same launch configurations. Nothing changed in the code, the build (`b4367bf`, grants enabled), the configuration, the artifacts or the browser storage.
  - By 07:41:56Z the artifacts for advance, reveal, evaluate and award were served at `m06b3.localhost:5173`; the API reported its database connected and the proxied prover answered.
  - The browser still checked every artifact against the manifest. The owner retried Advance in the same tab without reloading.
- **Impact:**
  - Advance was included at S + 10.9 min instead of shortly after S + 1 min.
  - Reveal was included at R − 5.5 min (07:51:24Z), about 3.5 minutes before the page's own submit cut-off at R − 2 min. The safety margins held, but the reveal window was much tighter than planned.
- **Lesson for future runs:**
  - Check that the preview server and API are listening (for example by fetching one artifact) immediately before Advance and before Reveal.
  - A process supervisor, or a readiness check on the page, would make the run less dependent on the engineer's session. That is a proposed improvement, not implemented.

### 20.4 Compatibility observations (Lace)

- **Every operation went through Lace:**
  - the proof-less maintenance update (revoke) and all seven circuit calls were balanced, signed and submitted;
  - each was finalized on the first submission, with no uncertain or failed attempt reported.
- **Balancing:** as on the deploy (§19.3), Lace left the procurement intent unchanged and added a separate fee intent with one DUST spend.
- **Fee overhead:** about 0.34–0.44 tDUST above the ledger fee for each circuit call and for revoke, and 2.63 tDUST for the deploy. In total Lace paid 5.226 tDUST (46 %) above the ledger fees. The page enforced each operation's limit (`feesWithMargin(3)·2 + 1 tDUST`) before submission. The independent verification does not recompute those limits.

### 20.5 Privacy-wording review: experience and warranty (closeout, 2026-12-10)

**Ground truth:**
- In `procurement.compact`, `submit` publishes only the supplier identity and the commitment.
- `reveal` takes experience and warranty as witnesses and uses them in the commitment check and the minimum and ceiling assertions, but discloses only the identity and the amount (`disclose(a)`).
- Exact experience and warranty values are therefore **never public**, before or after reveal. A successful reveal shows only that they lie within the published bounds.

This matches REQUIREMENTS.md, M02_ENGINEERING_CONTRACT.md and M02_HANDOFF.md ("exact private claims … stay private"), the M04 and M03 handoffs, and the Guided demo page (`demo.tsx`: "checked the private claims in-circuit").

**Contradictory statements found (application code not changed, as instructed):**

| # | Location | Text | Problem |
| --- | --- | --- | --- |
| P1 | `apps/web/src/lib/midnight/demonstration.ts:355` (submit review panel) | "Amount, experience, warranty — stay private until reveal" | Implies experience and warranty become public at reveal. Only the amount does. |
| P2 | `apps/web/src/lib/midnight/demonstration.ts:356` (reveal review panel) | "Revealed experience / warranty — 4 / 2 years", next to "Revealed amount (becomes public)" | Presents experience and warranty as revealed. They are proven in range but not disclosed. |
| P3 | `apps/web/src/pages/demonstration.tsx:202` (scenario summary) | "LKR 16,500,000.00, experience 4, warranty 2 (private until reveal)" | Same implication as P1. |
| P4 | Engineer's chat instructions to the owner before the M06-B3 run (not in the repository) | "the amount … and experience/warranty 4/2 become public" | Incorrect. Superseded by this section. |

**Proposed text-only fix (M06-C change C3):**
- P1: "Amount stays private until reveal; experience and warranty stay private (proven in range at reveal)".
- P2: "Experience / warranty (private; proven within the published minimums and ceilings) — 4 / 2 years".
- P3: "(amount private until reveal; experience and warranty never disclosed)".

No privacy leak follows from the wording: the chain data confirms that the values are absent (§20.2).

### 20.6 Reproducible verification evidence (closeout)

The temporary verification scripts were reviewed and replaced by a tracked, sanitized version that follows the M02 conventions.

| File | Content |
| --- | --- |
| `packages/contracts/midnight/src/procurement/m06-lifecycle-verify.mjs` | Read-only verifier (claims-driven; exit 0 only when every check passes; `--out`, `--skip-scan`). It combines the earlier per-step verifier and the block scan. The scan now uses the indexer's per-block contract-action query and paces requests like `audit-source.mjs`. |
| `packages/contracts/midnight/evidence/m06b3-lifecycle.json` | Public claims: contract, scenario, supplier, commitment, rules, 8 steps (height, transaction, kind, entry point, phase), 6 proof-bearing transactions, exact fee totals in SPECK, and the UI-reported total. |
| `packages/contracts/midnight/evidence/m06b3-verification.json` | Recorded result of 2026-12-10T08:24:50Z, finalized head 478415: **21 / 21 checks pass**; scan from deploy to award (476774–478318, 1,545 blocks) holding exactly the 8 actions, plus the latest action is still the award. |
| `packages/contracts/midnight/src/procurement/README.md` | Execution instructions, prerequisites, checks and limitations. |

**Sanitization:** the files contain public chain data only. No wallet, seed, key, passphrase, vault record, browser storage, `.env` value or machine-specific path. The output's `claims` field is repository-relative. ESLint passes.

**Differences from the original scripts:**
- The original scan covered 1,573 blocks to the then finalized head (§20.2). The tracked scan covers deploy to award and checks the latest action separately.
- After the recorded run, request pacing (300 ms, 3 workers, exponential backoff) was added, because the earlier 16-way scans were followed by HTTP 403 responses from the Preview load balancer.
- The checks are unchanged.

### 20.7 Live environment closeout (2026-12-10)

- **Preserved, untouched:**
  - the demonstration state and encrypted vault records at `m06b3.localhost:5173`, and the M06-B2 vault at `127.0.0.1:5173`, in the owner's Chrome;
  - the owner's encrypted backups;
  - the database volume `tendershield_postgres_data`;
  - the proving artifacts under `packages/contracts/midnight/generated/`;
  - the M03 anchor journal.
- **Default build restored:**
  - `pnpm --filter @tendershield/web build` without `VITE_TENDERSHIELD_SUBMISSION_GRANTS` (absent from the shell, `.env` and `.env.example`).
  - The compiled gate is `W0(n=YC?.VITE_TENDERSHIELD_SUBMISSION_GRANTS){return n===GC}` with `YC={}`, which is always false, and the bundle is `index-B3jVYbWf.js`. The grant-enabled bundle `index-Bwjg5XVB.js` is gone from `dist`.
- **Verified unavailable:**
  - A temporary `vite preview` served the new bundle to both hosts.
  - `/demonstration` displayed "Public submission is disabled in this build."
  - `grant.test.ts` passed 15 / 15.
- **Stopped:**
  - the temporary preview was stopped after the check; the earlier preview and API processes had already been stopped by the app at 08:14:56Z;
  - nothing listens on 5173 or 4000.
  - PostgreSQL (5433) and the proof server (6300) still run in Docker, unchanged.

### 20.8 Status

M06-B3 is a verified, complete synthetic lifecycle on Midnight Preview, accepted by the architect on 2026-12-10. The overall M06 milestone remains open.

- **Closeout done** (documentation, verification evidence, default build restored): STATUS.md, HANDOFF.md and this file are updated, and nothing is committed.
- **Next:** M06-C (index registration, Cardano anchors, live-source verification and the privacy-wording fix), planned in [M06C_PLAN.md](M06C_PLAN.md). Step 1 (C1–C3) is implemented (§21); the later steps are **not authorized**.
- The M06-B2 contract (§19) is unchanged. No further transaction will be sent to either contract.

## 21. M06-C Step 1 — live sources, verification integration and privacy wording (implemented and accepted 2026-12-10)

The architect approved M06-C Step 1 (C1–C3 in [M06C_PLAN.md](M06C_PLAN.md) §8) on 2026-12-10. This step involved:
- no transactions on either chain;
- no public-index registration or mutation (the main index still holds 4 tenders, 60 actions, 33 events, 34 anchors and 2 verification runs, the latest from 2026-12-08);
- no contract, circuit or database-schema change;
- no new infrastructure;
- no commit.

### 21.1 C1 — approved live sources and one shared loader

- **New configuration, `packages/blockchain/cardano/evidence/m06-live-sources.json`** (schema `TenderShield.live-sources.v1`). It lists:
  - one `LIVE` synthetic tender, M06-B3: scenario `m06b3`, contract, deployment, tender identity, label and provenance (`m06-browser-lace`, milestone M06-B3, accepted 2026-12-10, claims file `packages/contracts/midnight/evidence/m06b3-lifecycle.json`);
  - an `excluded` entry for the abandoned M06-B2 contract and its deployment.
- **The recorded manifest `m02-preview-sources.json` is unchanged.**
- **Validation (`validateAuditSources`, `packages/blockchain/cardano/src/audit/sources.ts`)** rejects:
  - unknown or missing fields, wrong schemas, and any network other than `midnight-preview`;
  - an anchoring address different from the recorded one;
  - malformed hex and scenario names;
  - live entries not marked synthetic or without a repository-relative claims path;
  - duplicate or conflicting contracts, deployments or scenarios across both files;
  - contracts or deployments on the exclusion list.
- **One collector (`packages/contracts/midnight/src/procurement/audit-sources.mjs`)** serves the anchor CLI, `audit-verify.mjs`, and the coordinator's `snapshot`, `verify`, `sync` and `register` scripts. No second anchoring pipeline exists.
  - It runs the unchanged M03 verified collection in groups: one shared scan for the recorded tenders and one scan per live tender from its own deployment.
  - It then binds every collected tender to its entry (`sourceBindingProblems`): contract, first action equal to the configured deployment, on-chain tender identity, and the event-chain checks of §21.2.
  - A binding failure is a `SourceBindingError` and is reported as FAILED or refused, never as a provider outage.
  - **A source label is never treated as proof**: every live tender still needs the full verified collection (artifact keys, transaction contents, block finality).
- **Backward-compatible defaults:**
  - `audit-anchor.mjs` with no `--scenario` plans or anchors only the four recorded tenders, as in M03. A live tender is included only when named, and its plan is written to `tmp/m06/anchor-plan-<scenarios>.json`, so the M03 plan file is never overwritten.
  - Idempotency keys, chaining, the confirmation-depth rules and fail-closed behaviour are unchanged.
  - `snapshot.mjs --record` refuses to write any non-recorded tender into `recorded-snapshot.v1.json`.
- **`register.mjs`:**
  - accepts only an approved `LIVE` entry whose deployment, scenario and label agree with the configuration;
  - refuses recorded, excluded and unknown contracts.
- **`sync.mjs`:**
  - imports per evidence class, which fixes the earlier use of the first changed tender's class for all of them;
  - refuses tenders that match no configured source.

### 21.2 C2 — verification over recorded and live sources

- **Coverage:** `audit-verify.mjs` and the coordinator's `verify` cover all approved sources by default; `--recorded-only` restores the M03/M04 scope.
- **Event-chain checks (`eventChainProblems`):**
  - network and contract binding;
  - a single tender identity equal to the configured one;
  - each event's source operation;
  - canonical block order and unique source transactions;
  - order CREATED, then BID 0..n−1 at consecutive indices, then CLOSED and a terminal event, with bids no more than `nextIndex`;
  - terminal completeness when required (verification) or a valid prefix (anchoring before the tender ends);
  - unique idempotency keys and deterministic digests (the payload is built twice and compared).
- **Anchor states:** each event is reported as `verified`, `missing` (no anchor exists), `pending` (an anchor exists but is not yet included, canonical or deep enough), `invalid` (MISMATCH), `conflicting` (DUPLICATE) or `unavailable`.
  - They are stored in the verification run's existing `summary` JSON. Verdict values and the schema are unchanged.
  - The M01 feasibility anchor stays separate.
- **The four M06-B3 events are not verified:** they will report `missing` (PENDING_ANCHOR) until canonical Preprod anchors exist. Adding a live source does not change the verdict for the 33 recorded events.
- **Future targets, not current results:** 5 tenders, 68 actions, 37 events and 38 anchors once Steps 2–8 run.

### 21.3 C3 — privacy wording (no circuit change)

The disclosure facts come from `procurement.compact`:
- `submit` publishes the supplier identity and the commitment;
- `reveal` discloses only the amount (`disclose(a)`);
- experience and warranty are asserted against the published minimums and the supplier's approved ceilings but never disclosed.

| Location | Before | After |
| --- | --- | --- |
| Submit review (`demonstration.ts`) | "Amount, experience, warranty: stay private until reveal" | Public: supplier identity and sealed commitment. Private, shown only to the operator: the amount (private until a successful reveal), and experience / warranty (private on-chain, never disclosed, checked by a zero-knowledge proof at reveal). |
| Reveal review (`demonstration.ts`) | "Revealed experience / warranty: 4 / 2 years" listed among public values | Public: supplier identity and the amount (public once the reveal is accepted). Private list: experience / warranty never disclosed; the reveal's proof shows they meet the minimums and approved ceilings. |
| Scenario summary (`demonstration.tsx`) | "LKR 16,500,000.00, experience 4, warranty 2 (private until reveal)" | Amount private until a successful reveal; experience and warranty private on-chain, checked by a ZK proof, never disclosed. A **Privacy** row states all four facts, including that values shown locally to the operator are not disclosed on-chain. |

- **Where the wording lives:** in a dependency-free module, `apps/web/src/lib/midnight/privacy.ts`.
- **A regression the e2e suite caught:** my first version imported the wording from `demonstration.ts`. That pulled the Midnight library into the start-up bundle, and 3 of 3 desktop navigation e2e runs failed on a slower first render. Moving the wording into `privacy.ts` fixed it, and a unit test now guards the boundary.
- **Related UI checked and consistent:** the guided demo (`demo.tsx`), the vault and the reveal preparation.

### 21.4 Provider access (HTTP 403)

- **The cause of the earlier 403 is unconfirmed.** It followed my 16-way scans on 2026-12-10 and was served by `awselb/2.0`; rate limiting is not established.
- **No live access is needed** for any test in this step. All new tests use fixtures, injected collectors or mocked `fetch`.
- **`requestJson` changes:**
  - retries HTTP 403, 429 and 5xx with bounded backoff (2–32 s, 6 attempts) and then fails closed as `SourceUnavailable`;
  - honours `Retry-After` (seconds or HTTP date);
  - stops with no further request when asked to wait more than 120 s.
- **The lifecycle verifier** is paced (300 ms, 3 scan workers), applies the same Retry-After rule, refuses to overwrite an existing result file, and labels new results "new run (not the recorded 2026-12-10 result)".
- **The recorded 21 / 21 result (`m06b3-verification.json`, 2026-12-10 08:24:50Z) is unchanged** and distinct from any later run.

### 21.5 Test results (2026-12-10, Node 22.23.5, fixture-based unless stated)

| Check | Result |
| --- | --- |
| `pnpm typecheck` | pass |
| `pnpm lint` | pass |
| `pnpm test` | pass: shared 23, api 17, cardano 67 (31 new in `audit/sources.test.ts`), coordinator 39 (5 new in `src/live-sources.test.ts`, isolated `ts_test_*` schema), web 201 + 3 skipped (5 new in `privacy-wording.test.ts`; the skipped tests are the opt-in live Preview and proving tests) |
| `pnpm test:integration` | pass (temporary schema, dropped afterwards) |
| `pnpm test:e2e` | 60 / 60 after the C3 bundle fix. The first full run had 1 failure, reproduced 3 / 3 on desktop and caused by this change (§21.3). Includes "live demonstration: submission disabled by default" and "guided demonstration … stays labelled as recorded". |
| `pnpm db:check` | pass |
| `pnpm test:e2e`, Step 2 re-run (13:0x Z) | 59 / 60. The 320 px navigation test fails 10 / 10: `/auditor` overflows by 46 px. **Pre-existing, time-dependent, not caused by this change.** It passes 60 / 60 with the same build when the test API's stale window is widened (`PUBLIC_INDEX_STALE_AFTER_SECONDS=2592000`). |
| `audit-sources-tests.mjs` | 10 / 10 (network blocked inside the test) |
| `local-tests.mjs` / `ledger-tests.mjs` / `publication-tests.mjs` | 86 passed / 49 checks, 41 proofs / 19 passed |
| `audit-source-tests.mjs` (M03 gate) | **partly run** (see below) |
| Default web build | grants disabled (`VITE_TENDERSHIELD_SUBMISSION_GRANTS` unset; `.env` has no `VITE_` variable) |

**What the new tests cover:**
- recorded-only compatibility, combined sources, and M06-B2 exclusion;
- 14 configuration rejections, including duplicates, conflicts, wrong network and address;
- wrong contract, deployment, tender identity and event-contract binding;
- incomplete, reordered and invalid chains;
- deterministic digests: the 33 recorded events match the recorded anchors byte for byte;
- missing, pending, invalid and conflicting anchors, with the M01 anchor kept separate;
- a live anchor reported as unexpected when the live source is omitted;
- provider unavailability, persistent 403, `Retry-After` (seconds, HTTP date, excessive), and no retry on HTTP 400;
- privacy wording and the bundle boundary.

**`audit-source-tests.mjs` coverage (Step 2 review).** This step changed only `requestJson` (the `Retry-After` handling) and added `retryAfterMs` in `audit-source.mjs`. The suite's offline sections (verified block cache and source availability) were copied verbatim into an uncommitted scratch harness, with network access blocked, and run against the modified module: **6 / 6 passed**. They cover:
- cache writes and reuse;
- truncated, malformed, digest-mismatched and identity-mismatched entries;
- stale and non-canonical entries;
- the cache requiring node finality;
- HTTP 403, 429 and 502 retried with bounded backoff, then `SourceUnavailable`;
- transport failure then recovery;
- HTTP 400 failing immediately.

**Not run (not passed):** every section that needs `tmp/m03/source-cache.json`.
- **Why the file is missing:** it is absent, and building it means a full recorded-range Preview collection, which this step does not allow. It cannot be rebuilt from the recorded snapshot, which leaves out the raw-transaction facts and the state bytes the checks need.
- **What those sections are:**
  - 33-event derivation from 60 verified actions;
  - golden-vector reproduction from chain data;
  - unique keys and outcomes;
  - 19 source-evidence mutation rejections;
  - same-block ordering;
  - live state binding;
  - one raw-transaction decode (a live fetch);
  - the fixture-secret privacy scan.
- **Why the risk is low:** they exercise `verifyChain`, `deriveEvents`, `verifyRaw`, `bindLiveAction` and `collectTenders`, none of which this change modifies (`git diff b4367bf` shows only the `requestJson` hunk). The same code paths ran end to end in the §21.7 live collection.

**The pre-existing e2e defect:**
- **Cause:** the local index's last LIVE verification run (2026-12-08 11:53Z) is older than the 24-hour stale window. So every verdict badge in the auditor's verdict table gets the "Last run (stale):" prefix, and at 320 px the table is wider than the viewport.
- **Not touched by this change:** `auditor.tsx`, `status.ts`, the CSS, the components and the API are unchanged against `b4367bf`.
- **Status:** a fix (wrapping or stacking the verdict badges) is a separate, unauthorized UI change, so it is recorded here and not fixed.

**Fixture caveat:** the coordinator and collector tests use the recorded primary tender's public evidence rebound to the M06-B3 contract and identity. They exercise the live code paths, not the real M06-B3 events.

### 21.6 Preservation and safety checks

- **Recorded evidence:** the 18 recorded evidence files are SHA-256 identical to the start of this step. They include:
  - the M02 sources and artifact manifests;
  - the audit and procurement golden vectors;
  - the M03 execution evidence;
  - `recorded-snapshot.v1.json`;
  - both `m06b3-*.json` files.

  `git diff` shows no change under either `evidence/` directory.
- **Public index:** unchanged (counts above), and no `ts_test_*` schema is left behind.
- **Secrets scan** of every changed and new file: no keys, mnemonics, wallet secrets, credentialed URLs, local paths or email addresses. No bid opening (identity secret or nonce) appears in any file. No `VITE_` variable was added.

### 21.7 Network access and the live derivation (read-only, 2026-12-10)

**Preview probe:**
- One sequential status probe at 09:00:54Z returned HTTP 200 from both the Preview indexer and the RPC.
- So the 403 condition was not present then; its cause remains unconfirmed.

**Live derivation:** one paced, read-only collection of the M06-B3 source alone, run through the new shared collector (`collectAuditSources`, `requireTerminal: true`).
- It used the default pacing and 3 scan workers, and fetched 1,545 blocks (476774–478318) in 471 s.
- Finalized height: 478777. No 403 or 429 was received, no cache file was written, and no transaction was sent.

**Result:**
- 8 verified actions (deploy, maintenance update, publish, submit, advance, reveal, evaluate, award);
- phase 4 (awarded); tender identity `6b52…80dd`;
- no binding or chain problems;
- digests identical when rebuilt.

**Exactly 4 audit events derived**, each from the transaction recorded for that step in `m06b3-lifecycle.json`:

| Event | Midnight transaction (claims step) | Idempotency key | Digest |
| --- | --- | --- | --- |
| TENDER_CREATED | `ca1f3ecc…558d` (publish) | `b6ec579e3719354c0b4f5edad308eea6bb5c4fef70b0b11f7214bdddc1ee75c0` | `b06a69ececea78d36df330c178ea4a179a14e41bf9e7b3a8f1718315db940682` |
| BID_COMMITTED | `4169aa1e…e8d5` (submit) | `2991e43f575ae018e2f2f09aa0830947be8891822a54aec9d4e74345b621b6f7` | `f9609c20c2f3a007dd29783d284e815dd90b644f4d0452adf9948cf9ee5ec2f2` |
| TENDER_CLOSED | `da2b5da1…f5d7` (evaluate) | `1caf699dc66ddddbb36f23356d134baf671ac25af7a5201cab9e450862d2ff28` | `75b67913a0d4b7d7bdf862470c9851a6898cc90d07605bbe8622c1db0f045325` |
| TENDER_AWARDED | `20d8348c…73cc` (award) | `d51fef7ae7a0cf95600dbdf9df9bf45a9677a98f9ccad3dfd5e9cc9578e36c40` | `da5e6b8bd8793ad44aee8ed79c868d218ae6123d128fac7d3a627cab5efcf30e` |

**These events are derived, not verified.** No Cardano anchor exists for them, so verification reports them as `missing` (PENDING_ANCHOR).

**Not run:**
- the full anchor dry run (§3.1 of the plan, which needs the recorded group scan as well);
- `verify` against Preprod;
- any write.

**Validation basis:** the unit, integration and e2e results in §21.5 are fixture-based. This subsection is the only live-network validation in Step 1.

### 21.8 Status

- **Step 1 (C1–C3) was accepted by the architect on 2026-12-10.** Step 2 (commit, push and CI verification) is authorized. The commit and CI results are reported to the architect, not recorded in the commit that contains them.
- **Still not done:**
  - Steps 2–8 (anchor dry run, Preprod anchoring, registration, live verification);
  - any commit or push.
- **Remaining risks:**
  - The 403 cause is unknown, and provider access may be refused again.
  - The fixture-based coordinator tests do not use the real M06-B3 evidence.
  - The tDUST fee discrepancy (§20.1) remains unexplained.

### 21.9 Step 2: commit, CI failure and recovery (2026-12-10)

**Commits on `feature/m06-live-integration`:**
- `9a153cc`: docs, M06-B3 closeout. Its five shared documents are byte-identical to the accepted closeout state.
- `e559d69`: M06-C Step 1.

**CI run 48553355565 on `e559d69` failed at `pnpm test:integration`.** Typecheck, lint, unit tests, build and `db:check` passed; e2e was skipped.
- **Root cause:**
  - `e559d69` made the coordinator's shared helper `scripts/lib.mjs` import `audit-sources.mjs`, which statically imported the M03 collector `audit-source.mjs`.
  - That collector imports the locally generated Compact contract (`packages/contracts/midnight/generated/`), which is git-ignored and absent in CI.
  - So `scripts/import.mjs`, used by the integration test, failed with `ERR_MODULE_NOT_FOUND`.
  - Local runs passed only because the generated contract exists locally.
- **Correction:** `audit-sources.mjs` imports the collector on the first real collection (`collectAuditSources`), not at module load.
  - Loading and validating the source configuration no longer needs the generated contract.
  - Real collection still loads the collector and fails explicitly (`ERR_MODULE_NOT_FOUND`, never reported as a binding failure or a provider outage) when the contract is missing.
  - Binding, provenance, canonicality and evidence checks are unchanged. No CI check was changed.
- **Regression test:** `packages/blockchain/coordinator/src/module-loading.test.ts`, run by `pnpm test` in CI. It runs child Node processes with a resolve hook that makes the generated contract unresolvable, so the result does not depend on whether the contract exists locally. It checks two things:
  - `lib.mjs` loads and validates the 5 sources;
  - real collection fails explicitly.

  Against `e559d69` both cases fail; with the correction both pass.

**Required pre-release correction (before final M06 acceptance; not fixed in this step):**
- **Defect:** when the local index's last LIVE verification run is older than the 24-hour stale window, the auditor's verdict-table badges carry a "Last run (stale):" prefix, and `/auditor` overflows the 320 px viewport by 46 px.
- **Effect:** the e2e navigation test fails at 320 px against such an index.
- **Constraints:** the freshness threshold is not to be changed in application code or CI to hide it. The adjusted window (`PUBLIC_INDEX_STALE_AFTER_SECONDS=2592000`) was used only in local diagnostic e2e runs, which are labelled as such.

**Disclosures that remain open:**
- the cache-dependent `audit-source-tests.mjs` sections (not executed, §21.5);
- the unexplained Preview HTTP 403 (§21.4, §21.7);
- the fee discrepancy (§20.1);
- EX-01 and EX-02 (unchanged);
- the four derived M06-B3 audit events, which are **not Cardano-verified** (§21.7).

### 21.10 Step 2 accepted; Step 3 registration dry run (2026-12-10)

**Step 2 accepted:**
- Fix commit `d7daea9b723a9a7232e43d25afa13dcea4b47dfe` (fix: defer Midnight collector loading until audit collection).
- [CI run 48557192223](https://github.com/CoinCeylon/TenderShield/actions/runs/48557192223) on exactly that commit passed every step: install, migrate, typecheck, lint, unit tests, build, `db:check`, integration, Playwright install and e2e.
- The architect independently verified the commit, the regression tests, the run and the branch heads, and accepted Step 2.
- The earlier failure (run 48553355565, §21.9) remains on record.

**Step 3 baseline (all confirmed before the run):**
- Branch at `d7daea9`, equal to its remote; clean working tree.
- All 18 baseline evidence files byte-identical.
- Public index: 4 tenders, 60 actions, 33 events, 34 anchors. Each of the 12 tables' full content was fingerprinted (an md5 over all ordered rows), not only counted.
- Generated Compact artifacts: 28 / 28 files match `artifact-manifest.json`. That covers the source, the contract module, the declarations, the contract info, and the prover, verifier and zkir files for all 8 circuits.
- Grants disabled: no `VITE_` variable in `.env`; the build's gate compares an empty environment object.

**Provider preflight (13:47:45Z):** 3 sequential node RPC calls and 1 indexer query, through the repository's `requestJson` (bounded retries, `Retry-After`).
- Node: chain "Midnight Preview", finalized height 481639.
- Indexer: latest block 481639.
- No HTTP 403 or 429.

**Command (exit 0):**

    pnpm index:register --contract b16b5e1665643a3a47a24191a6bd522d386ba2a17ec4f068ce7436a1713f7612 --deploy-tx de3cfc8b2783dbe7d1d853fe173a1e37f7739eb6e012a1cd0ef15a06218c9a73 --scenario m06b3

- Ran 13:47:52–13:55:49Z, with no `--apply` and no `--cache`.
- Scan: fresh, blocks 476774–478318, 1,545 fetched, 0 cache hits, 0 written.
- Collected at finalized height **481641**, above the expected minimum of 478777.
- Log: `verified; nothing imported`.

**Report:** `tmp/m06/registrations/b16b5e1665643a3a47a24191a6bd522d386ba2a17ec4f068ce7436a1713f7612-2026-12-10T13-55-49-581Z.json`
- Git-ignored; 16,049 bytes.
- SHA-256 `23b7d5e6b99ab5a7b4d2ff8be00de68e3e7387f6e9423ed0337b5886c15e65b9`.
- The two earlier registration reports in that folder (2026-12-08) are untouched.

**Independent acceptance check: 34 / 34**, comparing the report with `m06b3-lifecycle.json`, the approved live source and the Step 1 derivation. No discrepancy was found.

**The 8 actions.** Every one is SUCCESS, raw-verified, state-bound, in a finalized canonical block, with strictly increasing heights:

| # | Operation | Block | Transaction | Phase after |
| --- | --- | --- | --- | --- |
| 0 | ContractDeploy | 476774 | `de3cfc8b…9a73` | 0 DRAFT |
| 1 | ContractUpdate (maintenance revoked) | 476813 | `3337d104…6a8d` | 0 DRAFT |
| 2 | publish | 476867 | `ca1f3ecc…558d` | 1 OPEN |
| 3 | submit | 476913 | `4169aa1e…e8d5` | 1 OPEN |
| 4 | advance | 478048 | `e7685159…902d` | 2 REVEAL |
| 5 | reveal | 478084 | `d3c7c821…f0d7` | 2 REVEAL |
| 6 | evaluate | 478276 | `da2b5da1…f5d7` | 3 EVALUATED |
| 7 | award | 478318 | `20d8348c…73cc` | 4 AWARDED |

**How each property was established:**
- **Phases:** the collector asserts each operation's decoded on-chain post-state phase; the progression is 0,0,1,1,2,2,3,4.
- **Verifier keys:** the collector compares the deployed operations' verifier keys with the locked keys, which match the pinned manifest.
- **Revocation:** `revocationOrderProblems` confirms a single revocation directly after deployment, before publication. The TENDER_CREATED payload records committee 0, threshold 1.
- **No unexpected actions:** the full block scan from deployment to award found exactly these 8 actions, and the indexer reports the award as the contract's latest action.

**Final contract state:**
- Tender `6b52…80dd`, rules digest `eee6f25a…3615`.
- Rules, equal to the claims:
  - budget 2,000,000,000 cents;
  - minimum experience 3, minimum warranty 2;
  - submission end 2026-12-10T07:36:55Z, reveal end 07:56:55Z;
  - buyer `e9f77bdc…6077`.
- One registered supplier (ceilings 10 / 5) and one slot holding commitment `f18fd86a…8e59`, revealed.
- Outcome: winner `41b59ae1a932bfe7d459c95891b1f0330e47e5cfd17ed08a9a3913ea22ed4917`, index 0, **1,650,000,000 cents (LKR 16,500,000.00)**.
- Experience and warranty values are not in the public record. They were not read from on-chain storage; the contract never discloses them.

**The 4 audit events.** Digests are deterministic (rebuilt twice) and identical to the Step 1 derivation (§21.7):

| # | Event | Midnight tx | Block | Idempotency key | Digest | Anchor status |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | TENDER_CREATED | `ca1f3ecc…558d` | 476867 | `b6ec579e…75c0` | `b06a69ececea78d36df330c178ea4a179a14e41bf9e7b3a8f1718315db940682` | missing |
| 2 | BID_COMMITTED | `4169aa1e…e8d5` | 476913 | `2991e43f…b6f7` | `f9609c20c2f3a007dd29783d284e815dd90b644f4d0452adf9948cf9ee5ec2f2` | missing |
| 3 | TENDER_CLOSED | `da2b5da1…f5d7` | 478276 | `1caf699d…ff28` | `75b67913a0d4b7d7bdf862470c9851a6898cc90d07605bbe8622c1db0f045325` | missing |
| 4 | TENDER_AWARDED | `20d8348c…73cc` | 478318 | `d51fef7a…6c40` | `da5e6b8bd8793ad44aee8ed79c868d218ae6123d128fac7d3a627cab5efcf30e` | missing |

**How the events relate to each other:** the audit-v1 payload has no previous-event hash field. The events are bound together by:
- the same contract, tender identity and rules digest;
- strictly increasing source blocks;
- the chain checks (`eventChainProblems`: order, consecutive bid indices, terminal completeness);
- the content of TENDER_CLOSED and TENDER_AWARDED, which carry the slot holding the committed bid.

**Why every event is "missing":** none of the four keys or digests appears in the public index, the recorded snapshot's anchors or the local anchor journal (33 records). Cardano was not queried in this step. **The events are derived, not Cardano-verified.**

**Non-mutation checks:**
- **Database:** all 12 table fingerprints are identical before and after, covering content as well as counts. There is no `ts_test_*` schema, no tender with the M06-B3 contract or tender identity, and no M06-B2 tender.
- **Evidence:** all 18 evidence files are byte-identical, and no recorded evidence was overwritten.
- **Wallets:** no wallet file was modified. `register.mjs` has no signer or submission path, and no transaction was sent on either chain.
- **Git:** the working tree stays clean apart from documentation. The report and the Prisma client regenerated by `pnpm generate` are git-ignored.

**Status:** Step 3 is complete and awaits acceptance; Step 4 (`--apply`) is not authorized.

**Disclosures that remain open:**
- the 320 px stale-index overflow (a required pre-release correction);
- the cache-dependent `audit-source-tests.mjs` sections not executed;
- the unexplained Preview HTTP 403;
- the fee discrepancy;
- EX-01 and EX-02.

### 21.11 Step 3 accepted; Step 4 halted before registration (2026-12-10)

**Step 3 accepted:** the architect formally accepted the dry run in §21.10 and approved Step 4 (recovery backup and registration of the M06-B3 tender), with conditions.

**Step 4 baseline (14:4xZ), all confirmed:**
- Branch at `d7daea9`, equal to its remote; only the Step 3 documentation is modified.
- Develop `f85278e` and main `2066563` are unchanged.
- All 18 evidence files byte-identical.
- The Step 3 report still has SHA-256 `23b7d5e6…65b9`.
- Grants disabled.
- Database: all 12 table fingerprints equal the Step 3 post-run fingerprints. In addition, all 235 rows were hashed individually as a row-level baseline.

**Recovery backup:** `tmp/m06/pre-register-m06b3.dump` (git-ignored; no earlier dump existed).
- Created 2026-12-10T14:49:16Z from the Docker Compose project `tendershield`, database `tendershield` (PostgreSQL 16.16; database size 9.8 MB; 7.6 GiB free on the volume).
- `pg_dump` exit 0; custom format; 70,833 bytes.
- SHA-256 `a3de5e40b9922e6ca1ba2c9d8532d8089dc438c0b1748e7b022f086ba82cb7d4`.
- `pg_restore --list` exit 0, with table data for all 11 application tables.
- **Restore test:** restored with `--exit-on-error` into the isolated temporary database `ts_restore_check_20261210144936` (exit 0). All 235 row hashes were identical to the baseline. The temporary database was then dropped; the active database was never a restore target.
- A first restore comparison was discarded: a substitution error in the checking script made it hash the active database instead of the copy. The check was repeated against the temporary database by name.

**Why Step 4 halted.** The pre-import review covered `register.mjs`, `importSnapshot`, `collectAuditSources` and the source-binding checks.

Conditions the implementation enforces:
- **Fresh collection first:** the scan runs without `--cache`, and collection happens before any database connection.
- **Binding and lifecycle checks run before writing:** contract, deployment transaction and tender identity; raw, finalized, canonical and state-bound actions; transition and terminal-state assertions; locked verifier keys; and the revocation order. None of these can be skipped by a flag.
- **Atomic import:** a single serializable transaction.
- **No overwrite of recorded tenders:** a recorded tender is refused; immutable fields are compared and conflicts are refused.
- **M06-B2 excluded:** the exclusion list is checked before collection.
- **No duplicate actions or events:** unique keys and lookups mean a repeat import changes nothing.

The condition it does **not** enforce: **that the event digests, actions and final state match the accepted Step 3 evidence before persistence.**
- The `--apply` path never consults the Step 3 report or the claims file (`provenance.claims` is not read by any registration or import code).
- Event keys are derived from the event type, network, contract and source transaction, not from the payload. The import refuses a changed digest only when the key already exists, and the four M06-B3 keys are not in the index. So a divergent collection would be inserted, not refused.
- Registration also runs with `requireTerminal` off, and nothing checks the expected phase, winner or amount before import.

Per the instruction "If the implementation cannot enforce these conditions, stop and report rather than weakening the checks", the registration command was **not executed**. No provider preflight was run, because none was needed once the halt was decided.

**After the halt:**
- The active database is unchanged: all 235 row hashes and the 12 table fingerprints.
- 18 / 18 evidence files are byte-identical.
- The Step 3 report is unchanged.
- No transaction, wallet use or registration took place.
- The only new file is the git-ignored recovery dump.

**Proposed correction (not implemented):** an expected-evidence pin in `register.mjs`, for example `--expect <accepted report> --expect-sha256 <hex>`. After collection and before opening the database, it would:
- verify the pinned report's SHA-256;
- require the freshly collected snapshot tender to deep-equal the report's tender (all 8 actions, the state, the rules, and the 4 events with their keys and digests);
- refuse with exit 2 and a field-level difference otherwise.

The correction needs fixture-based tests (match, a changed digest, an extra action, a wrong report hash) and separate authorization.

### 21.12 Step 4 backup accepted; Step 4A evidence pinning for registration (2026-12-10)

**Decision:** the architect accepted the Step 4 recovery backup and its isolated restore verification, and confirmed that halting before registration was correct (§21.11). The halt record, including the discarded first restore comparison and its corrected repeat, is preserved there. The architect approved Step 4A (this correction) and declined both accepting the residual risk and running the unpinned command.

**Why Step 4 halted:** `index:register --apply` verified the chain but never compared the fresh collection with the accepted Step 3 evidence. Event keys do not depend on payload content, so a divergent collection would have been inserted rather than refused (§21.11).

**What changed (uncommitted):**
- `packages/blockchain/coordinator/src/registration-pin.ts` (new): argument rules, report reading, report binding, the deterministic comparison and deep freezing.
- `packages/blockchain/coordinator/src/registration-run.ts` (new): the registration flow moved out of `register.mjs`, with its collector, files and database injected so every refusal path can be tested.
- `packages/blockchain/coordinator/scripts/register.mjs`: now a thin wrapper that supplies the real collector, files and database. The M03 adapter is imported only after a collection fails, the same lazy-loading rule as `d7daea9`, so the command loads without the generated contract.
- `packages/blockchain/coordinator/src/index.ts`: exports the two new modules.
- `packages/blockchain/coordinator/src/registration-pin.test.ts` (new): 39 tests.
- `packages/blockchain/coordinator/test-fixtures/m06b3-step3-registration-report.json` (new): a byte copy of the accepted Step 3 report (SHA-256 `23b7d5e6…65b9`, asserted by a test). It contains only public snapshot data.

No contract, circuit, dependency, schema, audit-payload or frontend change was made.

**Command-line behaviour (`index:register`):**
- `--expect <report> --expect-sha256 <sha256>` must be given together, each at most once. Both are **mandatory with `--apply`**. A dry run may omit both or pin with both.
- `--expect-sha256` must be 64 lowercase hexadecimal characters.
- The report is read **once**, its SHA-256 checked, and those same bytes decoded as strict UTF-8 JSON and parsed. The result must be a valid public index snapshot (`validateSnapshot`, which rebuilds every payload). It must also be a supported registration snapshot: fresh source mode, exactly one tender, no anchors, no verification run, Cardano not observed.
- The report must belong to the approved source being registered. Checked fields: network, contract, deployment transaction, scenario, tender identity, label, anchoring address, a LIVE synthetic approved source, and a terminal phase (AWARDED or NO_AWARD). Contract, tender identity and network are also bound inside the evidence, so a report changed in those fields fails snapshot validation first.
- All of this happens **before any network request**.
- **Unchanged:** the approved-source checks (exclusion list including M06-B2, approved LIVE source only, recorded sources refused, deployment/scenario/label conflicts) still run first. The recorded-tender guard still runs before import.

**Terminal-chain check:** when pinned, the collection runs with `requireTerminal: true`, the existing `collectAuditSources` option. The event chain must then be CREATED, one BID per accepted bid, CLOSED and the terminal event, all bound to the approved source. Whether the award is still the latest action at the collection boundary is established by existing mechanisms:
- the collector asks the indexer for the contract's latest action, scans blocks from the deployment block up to that action's block, and asserts the scan reached it. Blocks after that action, up to the node's finalized head, are **not** scanned;
- every action must be in a finalized, canonical block (at or below the node's finalized head);
- the collector rejects any action after a terminal state;
- `validateSnapshot` requires the tender's latest action to be the source of the closing event (a test confirms that a post-award action is refused at this point);
- the pinned comparison requires the latest action to equal the award (`20d8348c…73cc`, block 478318).

**Comparison schema:**
- After collection, the snapshot is serialized once and parsed back, frozen and validated. That frozen object is compared, written to `tmp/m06/registrations/` (exclusive create: an existing file is never overwritten) and passed to `importSnapshot`. A test confirms the imported object is that exact frozen snapshot.
- Compared: the **entire** snapshot (every key, including unknown ones), except the two volatile fields below. Missing, additional or reordered elements are all differences. That covers:
  - schema, source mode, Midnight network, and the Cardano block (network, magic, anchoring address, tip height 0);
  - `anchors` (empty) and `verification` (null);
  - for the tender: scenario, label, contract, deployment transaction and height, tender identity, rules digest, rules (buyer, budget, deadlines, minimums), registry (count and entries), phase, next index, slots (supplier, commitment, revealed, amount), outcome (winner, index, amount), and latest action transaction and height;
  - all 8 actions, field by field, in order: transaction, action and transaction positions, block height and hash, kind, entry point, operation, sequence, state SHA-256, status, raw-verified, state-bound;
  - all 4 events' full source evidence: source transaction and block, deployment, revocation (committee, threshold, counter), the operation list with each verifier key's SHA-256, bid, slots, outcome, evaluation, rules and registry.
- In addition, each event's idempotency key and evidence digest are rebuilt with the audit-v1 implementation and compared.
- **Excluded (volatile) fields, and only these:**
  - `recordedAt` (the collection time);
  - `midnight.finalizedHeight` (the observed finalized head). It must be equal to or newer than the report's; an older head is refused.
  - Request and scan statistics are not part of the snapshot.
- Classification and provenance come from the validated configuration (the approved LIVE source with synthetic provenance), and the import always uses `evidenceClass: LIVE`, `observationKind: LIVE`.

**Fail-closed behaviour:**
- Any difference refuses the import with exit 2 and lists the differing field paths, with no values; error messages are cut to their first line.
- The rejected collection is written as `<contract>-<time>.rejected.json` for investigation. The pinned report is never regenerated or replaced.
- There is no fallback to unpinned registration, and the database is not opened.
- An unreadable `--expect` file is refused with its file-system error code (for example `ENOENT` or `EACCES`) rather than the full message, which can contain local paths. A failure to write a report ends the command with a nonzero exit before any import.
- An unavailable provider still exits 3 and writes nothing.

**Tests (`registration-pin.test.ts`, 39 cases).** All refusal cases assert that `openDatabase` and `importSnapshot` were never called.

Fixture and comparison:
- The fixture's SHA-256 and its 4 accepted digests.
- Exactly the declared volatile fields are excluded.
- An exact match.
- A changed digest with the key unchanged, and a changed key.
- Additional, missing and reordered actions.
- Missing and unexpected fields, with values never echoed.
- A newer head and a new collection time are accepted; an older head is refused.

Pin arguments:
- Missing either argument, duplicated arguments, and a bad hash format.

Flow:
- An exact match imports the very frozen snapshot that was compared and written, with `requireTerminal: true`.
- Accepted: a newer finalized head, and a new collection time.
- Refused: an older head, a changed digest, a changed key, an additional action (in an otherwise valid chain), a post-award action, and a collector refusal for an action after the terminal state or an incomplete terminal chain.
- Refused: a missing action, an incorrect order, changed rules, a changed winning amount and supplier, and an unexpected final phase.

Before collection:
- LIVE `--apply` without a pin, and either argument alone.
- A wrong hash, a missing report, and malformed or unsupported reports (not JSON, `{}`, `[]`, invalid UTF-8, cached source mode).
- A report for another deployment, scenario, label, contract, tender identity or network.
- A wrong contract, deployment or scenario on the command line.
- M06-B2, and a recorded source.

Existing behaviour:
- The unpinned dry run is unchanged.
- A pinned dry run.
- The recorded-tender guard.
- Provider unavailable (exit 3).

Atomic import (an isolated `ts_test_*` schema, dropped afterwards):
- The matching snapshot inserts 1 tender (LIVE, the approved label, phase 4), 8 actions and 4 events with the accepted digests, advances the cursor to 478318, and creates 0 anchors and 0 verification records.
- A repeat import creates nothing.

Command line, as a child process with the generated contract blocked, network blocked and an unreachable `DATABASE_URL`:
- `--apply` without a pin, a wrong hash and M06-B2 each exit 2 before collection.
- The real pinned report is accepted, after which collection is impossible and the command exits 2 without importing.

Against the HEAD `register.mjs`, the same command line cannot even load without the generated contract (`ERR_MODULE_NOT_FOUND`). Where that contract exists, it would proceed to an unpinned collection and import.

**Validation (final code):**
- `pnpm typecheck` 0 and `pnpm lint` 0. The first run failed on one test typing error and two unused-variable lint errors; both were fixed and rerun.
- `pnpm test` 0: coordinator 80 / 80 (7 files), cardano 67, shared 23, api 17, web 201 passed and 3 skipped.
- `pnpm build` 0, `pnpm db:check` 0, `pnpm test:integration` 0.
- Offline `audit-sources-tests.mjs` 10 / 10.
- `git diff --check` clean.
- E2E was not rerun: no frontend change. The default-window stale-index 320 px `/auditor` overflow disclosure (§21.5, §21.9) is unchanged, and no freshness threshold was changed.
- No live-network scan was run.

**Non-mutation:**
- The active database is unchanged: all 235 row hashes and 12 table fingerprints, with 0 leftover test schemas.
- Recovery dump unchanged (SHA-256 `a3de5e40…b7d4`). The accepted report is unchanged (`23b7d5e6…65b9`); both were made read-only on disk for this step.
- 18 / 18 evidence files byte-identical.
- No wallet use and no transaction.

**Remaining limitations:**
- The boundary for "the award is the latest action" relies on the indexer's latest contract action at query time and the node's finalized head (every collected action must be at or below it). There is no separate exhaustive scan from the award through the finalized head, so an action the indexer had not yet reported would not be seen by this check.
- Pinned registration requires a terminal tender; pinning a non-terminal live tender is not supported.
- The pin proves that the fresh collection equals the architect-accepted evidence. It does not make that evidence correct; correctness rests on the verified collector, as before.

**Proposed registration command (Step 4, not executed; needs separate authorization):**

    pnpm index:register --contract b16b5e1665643a3a47a24191a6bd522d386ba2a17ec4f068ce7436a1713f7612 --deploy-tx de3cfc8b2783dbe7d1d853fe173a1e37f7739eb6e012a1cd0ef15a06218c9a73 --scenario m06b3 --apply --expect tmp/m06/registrations/b16b5e1665643a3a47a24191a6bd522d386ba2a17ec4f068ce7436a1713f7612-2026-12-10T13-55-49-581Z.json --expect-sha256 23b7d5e6b99ab5a7b4d2ff8be00de68e3e7387f6e9423ed0337b5886c15e65b9

### 21.13 Step 4A accepted; Step 4B pre-commit review and local validation (2026-12-10)

**Decision:** the architect accepted Step 4A at the implementation level and approved Step 4B only: review, commit, push to `feature/m06-live-integration` and CI verification. Live registration remains unauthorized.

**Pre-commit review.** The incremental diff against `d7daea9` was reviewed, covering the Step 3, Step 4 backup and Step 4A changes. Confirmed:
- `--apply` without both pin arguments is refused before any file or network access.
- The report bytes are hashed before decoding.
- Both arguments are validated: present together, each at most once, the path not a flag, the hash 64 lowercase hex characters.
- The report is bound to the approved source.
- Collection is always fresh; the cache is used only with an explicit `--cache`.
- A pinned run passes `requireTerminal: true`.
- Missing, additional and reordered actions and events are differences.
- Only `recordedAt` and `midnight.finalizedHeight` are excluded, and an older head is refused.
- The pinned latest action (the award) must equal the collected latest action.
- The single frozen snapshot is the one compared, written and imported.
- Every refusal returns before `openDatabase`.
- There is no unpinned fallback.
- Reports are created exclusively and cannot overwrite accepted evidence.
- Recorded-source protections and the M06-B2 exclusion are unchanged.

**One correction from the review:** a report the command could not read was refused, but the cause was dropped. It now includes the file-system error code, never the full message, and a test covers it. The remaining `catch` in `register.mjs` only classifies a collection failure; the original error is still reported. The terminal-boundary wording in §21.12 was made exact: there is no scan beyond the indexer's latest action.

**Fixture security review** (`test-fixtures/m06b3-step3-registration-report.json`, SHA-256 `23b7d5e6…65b9`, identical to the accepted report):
- 101 key paths, all from the allowlisted public-index snapshot schema.
- Hex values are transaction, block, state and verifier-key hashes, plus the public on-chain buyer and supplier identities and bid commitment.
- The two registry values decode to the synthetic labels `TS-DEMO-SUPPLIER-A` and `synthetic-demo-attestation-a`.
- The anchoring address is the public Preprod test address already in the tracked configuration.
- A pattern scan found no local paths, URLs, credentials, keys, secrets, nonces, opening material or environment variables.

**Local validation (final code):**
- `pnpm typecheck` 0, `pnpm lint` 0.
- `pnpm test` 0:
  - coordinator 80 / 80 (7 files, including the 39 registration tests);
  - cardano 67 / 67, shared 23 / 23, api 17 / 17;
  - web 201 passed, 3 skipped (2 skipped files).
- `pnpm build` 0, `pnpm db:check` 0, `pnpm test:integration` 0.
- Offline `audit-sources-tests.mjs` 10 / 10.
- `git diff --check` clean.
- **E2E, default freshness:** 59 passed and 1 failed. The failure is the disclosed one (§21.5, §21.9): `[narrow] foundation.spec.ts › all portal navigation…`, the horizontal-overflow assertion at 320 px with the stale local index. It is not fixed, and no threshold was changed.
- **Startup without the generated contract:** covered by the CLI tests, which block the generated contract, the network and the database. In CI the contract is genuinely absent.

**Preservation:**
- 235 row hashes and 12 table fingerprints unchanged; 0 `ts_test_*` schemas left.
- 18 / 18 evidence files byte-identical.
- Dump `a3de5e40…b7d4` and accepted report `23b7d5e6…65b9` unchanged; both git-ignored and not staged.
- Grants disabled.

**Step 4B commit and CI:**
- Commit `65f81de1252c59e67a97827d242887966ebe56a1` (`feat: pin LIVE registration imports to accepted evidence`): one commit containing the 11 reviewed files. A single commit was used because the Step 3, Step 4 and Step 4A documentation edits overlap in the same status lines.
- Pushed only to `origin/feature/m06-live-integration` (`d7daea9..65f81de`). Develop `f85278e` and main `2066563` are unchanged.
- [CI run 48597376235](https://github.com/CoinCeylon/TenderShield/actions/runs/48597376235) on exactly `65f81de`: **success**. Every step passed: install, env, db:up, migrate, typecheck, lint, test, build, db:check, integration, Playwright install and e2e.
- In CI, `src/registration-pin.test.ts` ran all **39 tests**, with the generated contract genuinely absent, and e2e passed **60 / 60**. The CI database is freshly imported, so the stale-index overflow does not occur there; it remains a required pre-release correction.
- The registration (Step 4C) has **not** been run.

### 21.14 Step 4B accepted; Step 4C pinned registration of M06-B3 (2026-12-10)

**Decision:** the architect accepted Step 4B and conditionally approved Step 4C only: the pinned registration of the M06-B3 synthetic tender into the active local index.

**Baseline (all confirmed before the run):**
- Repository `CoinCeylon/TenderShield`, branch `feature/m06-live-integration`.
- Local and remote HEAD `65f81de1252c59e67a97827d242887966ebe56a1`. CI run 48597376235 succeeded on that commit, with `registration-pin.test.ts` (39 tests) executed.
- Develop `f85278e` and main `2066563` unchanged.
- Only the two CI documentation notes were uncommitted. Grants disabled.

**Database and recovery preflight:**
- **Target:** the Compose project `tendershield` (`infrastructure/`), database `tendershield` on 127.0.0.1:5433. `DATABASE_URL` points to the same host, port and database.
- **State:** 4 tenders, 60 actions, 33 events, 34 anchors, cursor 437001. All 235 row hashes and 12 table fingerprints equal the baseline.
- **No concurrent work:** 0 worker locks, no other database sessions, and no sync, verify, import, anchoring, API or preview process running.
- **Backup:** `a3de5e40…b7d4`. **Accepted report:** `23b7d5e6…65b9`. Both are read-only on disk.
- **Evidence:** 18 / 18 files byte-identical.

**Provider preflight (17:25:34Z):** 6 read-only requests through the repository's paced client.
- Chain "Midnight Preview", finalized head 483815.
- The deployment transaction succeeded at block 476774, with the same block hash as the accepted report.
- The indexer's latest M06-B3 contract action is the award `20d8348c…73cc` at block 478318.
- No HTTP 403 and no rate limiting.

**Command (exit 0; 17:25:49–17:36:14Z):**

    pnpm index:register --contract b16b5e1665643a3a47a24191a6bd522d386ba2a17ec4f068ce7436a1713f7612 --deploy-tx de3cfc8b2783dbe7d1d853fe173a1e37f7739eb6e012a1cd0ef15a06218c9a73 --scenario m06b3 --apply --expect tmp/m06/registrations/b16b5e1665643a3a47a24191a6bd522d386ba2a17ec4f068ce7436a1713f7612-2026-12-10T13-55-49-581Z.json --expect-sha256 23b7d5e6b99ab5a7b4d2ff8be00de68e3e7387f6e9423ed0337b5886c15e65b9

**Collection and comparison:**
- Fresh scan of blocks 476774–478318: 1,545 fetched, 0 cache hits, 0 cache writes. Finalized head 483819. Terminal chain required (`terminalChainRequired: true`).
- Pin result: `deterministicEvidence: identical`.
- Import result: tenders created 1, actions created 8, events created 4, anchors 0, verification run none.
- The run wrote `tmp/m06/registrations/…-2026-12-10T17-36-14-713Z.json` (SHA-256 `de7bc4a8…4cc6`). Recomparing it with the accepted report gives 0 differences; only the collection time (17:36:14.713Z) and the finalized head (483819) differ.

**Database, before and after:**

| Table | Before | After | Change |
| --- | ---: | ---: | --- |
| Tender | 4 | 5 | +1 (M06-B3) |
| ContractAction | 60 | 68 | +8 |
| AuditEvent | 33 | 37 | +4 |
| CardanoAnchor | 34 | 34 | none |
| VerificationRun | 2 | 2 | none |
| EventVerification | 66 | 66 | none |
| AnchorCoordination | 33 | 33 | none |
| IndexerCursor | 1 (437001) | 1 (478318, award block `55551bbe…`) | updated |
| AppMetadata, WorkerLock, `_prisma_migrations` | 0, 0, 2 | 0, 0, 2 | none |

**Row-level check:**
- All 235 rows were hashed individually before and after. 234 are byte-identical, the one removed row is the old cursor, and the 14 added rows are exactly 1 tender, 8 actions, 4 events and the new cursor. That gives 248 rows.
- The table fingerprints of AnchorCoordination, CardanoAnchor, EventVerification, VerificationRun, AppMetadata, WorkerLock and `_prisma_migrations` are unchanged. Those of Tender, ContractAction, AuditEvent and IndexerCursor changed only by these rows.
- There are no duplicates (the primary and unique keys hold), no M06-B2 row, and no leftover test schema.

**New records against the accepted report (read-only checks, 11 / 11 pass):**
- **Tender:** LIVE, label "M06-B3 live synthetic demonstration (2026-12-10)", observation LIVE, fresh. Deployment, tender identity, rules digest, rules, registry and slots are equal. Phase 4 (AWARDED), next index 1, latest action the award at 478318. Outcome: winner `41b59ae1a932bfe7d459c95891b1f0330e47e5cfd17ed08a9a3913ea22ed4917`, index 0, 1,650,000,000 cents (LKR 16,500,000.00).
- **Actions:** all 8 actions are field-for-field equal in order (deploy, revoke, publish, submit, advance, reveal, evaluate, award).
- **Events:** the stored evidence and payloads are deep-equal to the report, and rebuilding from the stored evidence gives the stored digests.
- **First-run artifact:** the first run of this check reported 3 failures. These were a checking artifact: the script compared JSON columns with `JSON.stringify`, and PostgreSQL `jsonb` stores object keys in a different order. Order-independent comparison showed every value equal, and the script was corrected and rerun.

**The 4 new audit events:**

| # | Event | Midnight source | Block | Idempotency key | Evidence digest | Anchor / verification |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | TENDER_CREATED | `ca1f3ecc…558d` | 476867 | `b6ec579e3719354c0b4f5edad308eea6bb5c4fef70b0b11f7214bdddc1ee75c0` | `b06a69ececea78d36df330c178ea4a179a14e41bf9e7b3a8f1718315db940682` | none / none |
| 2 | BID_COMMITTED | `4169aa1e…e8d5` | 476913 | `2991e43f575ae018e2f2f09aa0830947be8891822a54aec9d4e74345b621b6f7` | `f9609c20c2f3a007dd29783d284e815dd90b644f4d0452adf9948cf9ee5ec2f2` | none / none |
| 3 | TENDER_CLOSED | `da2b5da1…f5d7` | 478276 | `1caf699dc66ddddbb36f23356d134baf671ac25af7a5201cab9e450862d2ff28` | `75b67913a0d4b7d7bdf862470c9851a6898cc90d07605bbe8622c1db0f045325` | none / none |
| 4 | TENDER_AWARDED | `20d8348c…73cc` | 478318 | `d51fef7ae7a0cf95600dbdf9df9bf45a9677a98f9ccad3dfd5e9cc9578e36c40` | `da5e6b8bd8793ad44aee8ed79c868d218ae6123d128fac7d3a627cab5efcf30e` | none / none |

None of these keys has a `CardanoAnchor`, `EventVerification` or `AnchorCoordination` row, and the local anchor journal (33 records) has no record for them. Cardano was not queried, so this is the local state, not an independent observation that no anchor exists on Preprod. **The events are not Cardano-verified.**

**Application checks** (default build, grants disabled; API on :4000, preview on :5173; both stopped afterwards):

API (all 200):
- `/api/tenders` lists 5 tenders; the new one is `LIVE` with its synthetic label.
- `/api/tenders/<M06-B3>` returns AWARDED with the expected outcome.
- `/events` returns the 4 events with the accepted digests.
- `/verification` gives each new event the verdict `UNAVAILABLE`, "no completed verification run recorded for this event", with no anchors. Freshness is `STALE` (last run 2026-12-08 11:53Z).
- `/api/audit/summary`: 5 tenders (4 recorded, 1 live), 37 events, last-run counts VERIFIED 33 and others 0, 34 anchors, 0 unexpected.
- A pattern scan of all responses for nonce, opening, secret, witness, private, experience or warranty values, mnemonic, seed, password and salt found nothing.

Portal:
- **Overview:** "Verified at last run: 33 of 37", Stale.
- **Auditor overview:** 5 tenders (4 recorded, 1 live), 37 events, 68 actions, 34 anchors. The verdict table is labelled "Last run (stale)", and EX-01 and EX-02 are shown.
- **Tender list:** the new row reads "Awarded · 1 bid · Bid #0 · LKR 16,500,000.00 · Live · Live observation 10 Dec 2026, 17:36 UTC".
- **Detail page:**
  - "Live", "Verification: Stale"; the lifecycle reaches Awarded at block 478318; rules and deadlines unchanged.
  - The registry shows the synthetic `TS-DEMO-SUPPLIER-A` with ceilings 10 / 5. No experience or warranty values are shown.
  - The outcome is "On-chain contract outcome Authoritative", and the browser reference evaluation agrees.
  - The evidence tab shows each event as "Last run (stale): Unavailable" and "No anchor recorded in the last completed run".
  - The in-browser digest recomputation reports a match for all 4.
- **`/demo`:** recorded-only (the four M02 scenarios).
- **`/demonstration`:** "Submission is disabled in this build".
- A recorded tender (primary) still displays as before. No console errors.

Screenshots are in `tmp/m06/screenshots/`: `step4c-auditor-tender-list.jpg` and `step4c-m06b3-audit-evidence.jpg` (git-ignored; public data only).

**Wording findings** (not fixed; frontend changes were not authorized). They are proposed as corrections before release; none claims verification:
1. The tender list's verification cell for the new tender reads "No events", although it has 4 events with no verdicts yet. "Not yet verified" would be accurate.
2. The tender table is headed "Recorded tenders" but now includes the live tender.
3. The lifecycle stepper labels each completed phase "Recorded". For a LIVE tender this can be confused with the recorded-demonstration evidence class.
4. Each new event's verification line carries the 2026-12-08 last-run timestamp, and "No anchor recorded in the last completed run" refers to a run that predates the event. Both are literally correct but could be clearer.
5. The `imported` log line reuses the summary's `actions` and `events` field names for the import counts, so the operation list is not shown in that line (cosmetic; the counts are correct).

**Post-checks:**
- `pnpm db:check` 0.
- `pnpm test:integration` 0 (an isolated schema plus read-only API checks; it rebuilt `apps/web/dist`, which is still the default build with grants disabled).
- After the application checks the database is unchanged from the import verification (248 row hashes).
- 18 / 18 evidence files byte-identical; backup and accepted report unchanged.
- No wallet file modified, no Midnight or Cardano transaction, no anchor or journal change.
- `git status`: only documentation modified.

**Remaining limitations:**
- The terminal boundary is as described in §21.12.
- The 320 px stale-index `/auditor` overflow is a required pre-release correction.
- The wording findings above.
- EX-01, EX-02, the unexplained Preview HTTP 403, the fee discrepancy and the cache-dependent tests not run remain open.
- The 4 events are not Cardano-verified.

**Proposed Step 5 (anchor plan and preflight; not executed; needs authorization).** Step 5 makes no submission and no Cardano or Midnight transaction. It signs one transaction locally, which is discarded.

1. **Baseline:**
   - HEAD `65f81de` (or the documented successor);
   - the database equal to the 248 post-Step 4C row hashes;
   - the anchor journal at 33 records with none for the 4 M06-B3 keys;
   - no `wallets/m01-cardano-preprod/audit.lock`;
   - no concurrent operator process.
2. **Plan** (read-only toward both chains; writes only `tmp/m06/anchor-plan-m06b3.json`):

       pnpm build:packages && node packages/contracts/midnight/src/procurement/audit-anchor.mjs plan --scenario m06b3

   `audit-anchor.mjs` always uses the verified block cache `tmp/m03/indexer-blocks`. It holds no M06-B3 blocks, so this is a paced scan of about 1,545 blocks (about 8–10 minutes). The scan writes cache entries only for finalized, canonical blocks.
   - **Acceptance:** exactly 4 events (CREATED, BID, CLOSED, AWARDED), whose keys and digests equal the indexed `AuditEvent` rows and the table above.
   - **Any difference:** stop and report.
3. **Preflight** (read-only toward Koios plus local signing; nothing is journalled or submitted):

       node packages/contracts/midnight/src/procurement/audit-anchor.mjs preflight --scenario m06b3

   It repeats the collection from the now-warm cache. It verifies the Preprod identity (magic 1) and that the wallet address equals the published anchoring address, reads the balance, then builds, signs and inspects one transaction for TENDER_CREATED.
   - **Acceptance:** network id 0; metadata label 65536 carrying the expected digest; only lovelace outputs back to the anchoring address; fee within [`minFeeA·size + minFeeB`, 2 ADA]; TTL about 900 slots.
   - **Expected values:** fee about 181,100 lovelace (M03 range 181,077–181,165 at 584–586 bytes).
   - **Hard stops:** a single fee above 250,000 lovelace, or 4 × fee above 1,000,000 lovelace; an address or network mismatch; insufficient balance; any existing journal record or indexed anchor for the 4 keys.
   - The signed preview transaction is not stored, and it expires at its TTL.
4. **Failure handling:**
   - HTTP 403, persistent 429 or `SourceUnavailable` (exit 3): stop; do not bypass or switch endpoints.
   - Any mismatch or validation failure: stop and report.
   - No retry loops, no `run`, no `track`.
5. **Step 6 (later, separate approval):** `run --scenario m06b3 --limit 4`, 4 sequential Preprod transactions, then `track` to depth 10.
   - **Fees:** expected about 0.72 tADA; hard caps 250,000 lovelace per transaction and 1,000,000 in total.
   - **Failure handling** (§11 of the plan): journal before submission, stop on any uncertainty, `track` only after an uncertain outcome, never resubmit without review.
6. **Recommendation before Step 6:** `run` re-collects and anchors whatever digests it derives at run time. Unlike `index:register`, it is not pinned to the reviewed plan. Determinism makes a difference unlikely, but the Step 4 policy suggests adding an equivalent pin, such as `--expect-plan <file> --expect-sha256 <hex>` checked against the reviewed plan before any submission. That would be a separate code change needing its own authorization.

### 21.15 Step 4C accepted; Step 5 anchor plan and local preflight (2026-12-10)

**Decision:** the architect accepted Step 4C. It approved Step 5 only: anchor planning, independent checks that no anchor exists, and one locally signed preflight transaction that is never submitted. The architect also agreed that `run` must be pinned to the reviewed plan before any Cardano submission. That pin is Step 5A, which needs separate authorization. **No Cardano or Midnight transaction was submitted in Step 5.**

**Baseline (17:55Z):**
- Repository `CoinCeylon/TenderShield`, branch `feature/m06-live-integration`. Local and remote HEAD `65f81de1252c59e67a97827d242887966ebe56a1`; develop `f85278e` and main `2066563` unchanged.
- Only the five documentation files were modified. Grants disabled (no `VITE_` variable; the build has `YC={}`). No sync, verify, register, anchoring, API or preview process running.
- **Database:** 5 / 68 / 37 / 34, cursor 478318; 2 verification runs, 66 event verifications, 33 coordination records, 0 worker locks, no other sessions. All 248 post-registration row hashes and 12 fingerprints equal the §21.14 state.
- **Journal:** 33 records in `wallets/m01-cardano-preprod/audit/`, none for the 4 M06-B3 keys. No `audit.lock`. The SHA-256 of all 244 files in the wallet directory was recorded.
- **Evidence:** 18 / 18 files byte-identical; backup `a3de5e40…` and accepted report `23b7d5e6…` unchanged.

**Provider readiness (read-only):**
- **Midnight Preview (17:56:17Z):** node and indexer available; finalized head 484121. Deployment `de3cfc8b…` succeeded at block 476774, block hash `e396909d…6371`. The latest M06-B3 contract action is the award `20d8348c…` at block 478318, so the contract is terminal (AWARDED).
- **Cardano Preprod (17:56:23Z):** the public Koios API `preprod.koios.rest/api/v1`, without credentials.
  - `genesis` reports Testnet with network magic 1.
  - `tip` reports height 5,513,518, slot 141,242,118, hash `836fcc13…3623`.
  - Protocol parameters: `minFeeA` 44, `minFeeB` 155,381, `maxTxSize` 16,384, `coinsPerUtxoSize` 4,310.
  - `address_txs`, `tx_metadata`, `utxo_info` and `tx_info` all answered. No 403 or 429.

**Independent check that no anchor exists:**
- **Method:** the existing, supported discovery path: `KoiosDestination.anchorHistory(<published anchoring address>)` followed by `indexAnchors`. The coordinator runs the same check before every submission, and the auditor uses the same path.
- **Result at 17:56:23Z:**
  - 34 label-65536 transactions involve the anchoring address: 33 TenderShield `audit.v1` anchors (33 distinct keys, no duplicates) and 1 M01 feasibility anchor. None is malformed.
  - None carries any of the 4 M06-B3 keys.
  - A text search of all 34 metadata maps found none of the 4 digests, none of the 4 Midnight source transactions, and not the M06-B3 contract.
- **Repeated at 18:14:53Z** (tip 5,513,552), immediately before the preflight: same result.
- **Scope and limitations:**
  - The search covers transactions involving the anchoring address, the only address whose anchors the coordinator and auditor accept. An anchor posted by an unrelated wallet would not be found, and would not be accepted either.
  - Koios is a single public provider, not a local node.
  - Its default 1,000-row page bounds `address_txs`; the address has 34 transactions.
  - Absence is observed at the reported tips only.

**Plan (exit 0; 17:56:33–18:13:19Z):**

    pnpm build:packages && node packages/contracts/midnight/src/procurement/audit-anchor.mjs plan --scenario m06b3

- **Build:** succeeded.
- **Collection:** a fresh, paced scan of blocks 476774–478318 (1,545 fetched, 0 cache hits, no rejected cache entries). The 8 actions were verified against the configuration binding (`verified`, actions 8). Midnight finalized head 484125.
- **Cache:** the scan added 1,545 verified finalized blocks to the git-ignored cache `tmp/m03/indexer-blocks` (602 → 2,147 files). The cache is not one of the 18 evidence files, and the M03 plan `tmp/m03/plan.json` was not touched.
- **No effect on the index, journal or wallet:** `plan` constructs no Cardano destination, signer, store or lock. Afterwards the 248 row hashes, the 33 journal records and the 244 wallet-directory files were unchanged.
- **Plan file:** `tmp/m06/anchor-plan-m06b3.json` (git-ignored; no earlier file existed). SHA-256 `968a482fcb48871bcc7f21a66a81f998a99b7c40c12361aad54feed4de0cbeef`, 6,693 bytes. The SHA-256 of `JSON.stringify(events)`, which excludes the volatile height, is `f94133139093bc6f5904b18902cb905d6f3f56927439d3babcb1f8ad64f8ff07`.
- **Rewrite during preflight:** every `audit-anchor.mjs` mode writes the plan file, so the later `preflight` run rewrote it (now `b548fd56…`). The only change is `midnightFinalizedHeight` 484125 → 484309. This was proved by rebuilding the original bytes from the current file with the height restored, which reproduces SHA-256 `968a482f…beef` exactly. That byte-exact reviewed plan is kept read-only as `tmp/m06/anchor-plan-m06b3.reviewed-968a482f.json` (git-ignored).

**Planned events** (contract `b16b5e16…7612`, tender `6b52a3fa…80dd`, evidence class LIVE, scenario `m06b3`, source network `midnight-preview`; metadata label 65536 on Cardano Preprod, magic 1; anchoring address `addr_test1qqzlthf4…n0fjp`, equal to the manifest's address and to `public.json`):

| # | Event | Midnight source transaction | Block | Source block hash | Key | Digest |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | TENDER_CREATED | `ca1f3ecc99e0462a48724052c7717e1bdfa77763ae1d4cee5409dc63a965558d` | 476867 | `3282bc47a4e44751aa4380ae447cb7802a2c8dfb165fce0536a8cbd7521436cb` | `b6ec579e3719354c0b4f5edad308eea6bb5c4fef70b0b11f7214bdddc1ee75c0` | `b06a69ececea78d36df330c178ea4a179a14e41bf9e7b3a8f1718315db940682` |
| 2 | BID_COMMITTED | `4169aa1e620695023b233bbc92a828d2635ea389710f7ec933eda9f515f9e8d5` | 476913 | `73eac88836ae2765c256c08c48d2739a00a76a517015c9ab1896767e924920b6` | `2991e43f575ae018e2f2f09aa0830947be8891822a54aec9d4e74345b621b6f7` | `f9609c20c2f3a007dd29783d284e815dd90b644f4d0452adf9948cf9ee5ec2f2` |
| 3 | TENDER_CLOSED | `da2b5da1ac8c45b5787ea21b0a9a71ad5be9238d69394e1fd69d8ea42da1f5d7` | 478276 | `76b93bce90e67a33a18f6c71d05ff5ad7a7ca0aa83b3cbabfef475119cd19e6b` | `1caf699dc66ddddbb36f23356d134baf671ac25af7a5201cab9e450862d2ff28` | `75b67913a0d4b7d7bdf862470c9851a6898cc90d07605bbe8622c1db0f045325` |
| 4 | TENDER_AWARDED | `20d8348ce11a74e048074441520d05d0de8793681f6ccc37852283c00d7973cc` | 478318 | `55551bbe78fbd20528ad6119cb108a22593caa5ebe4feb6774a3b1f976a6e7d5` | `d51fef7ae7a0cf95600dbdf9df9bf45a9677a98f9ccad3dfd5e9cc9578e36c40` | `da5e6b8bd8793ad44aee8ed79c868d218ae6123d128fac7d3a627cab5efcf30e` |

Each event's Cardano metadata is `{app: TenderShield, schema: TenderShield.audit.v1, event, network: midnight-preview, contract, tx, digest}`.

**Comparison** (read-only script, 14 / 14 checks pass):
- **Scope:** exactly 4 events, in the required order. Only scenario `m06b3` and class LIVE; no M06-B2 contract and no recorded-demonstration event.
- **Binding:** contract, deployment (transaction and block 476774) and tender identity match the manifest and the accepted report. Source network is `midnight-preview`.
- **Against the accepted Step 3 report:** every key, digest and source transaction equals the report rebuilt with `buildPayload`. Every payload is deep-equal, and every source (operation, transaction, block height, block hash) equals the report's evidence.
- **Against the indexed rows:** 4 `AuditEvent` rows in the same sequence, with equal keys, digests, source transactions and deep-equal payloads.
- **Script error (corrected):** the first run of the check failed 2 binding checks because the script read `tender` from the report, where the field is `tenderId`. The data was correct. After fixing the field name, all checks pass.

**Plan fields needing special handling for pinning:**
- `midnightFinalizedHeight` is the only volatile field. It changes on every run and must be excluded from the comparison, and must not be older than the pinned value.
- The plan file is rewritten by every mode, with a non-exclusive write, so it must not be the pinned artefact.
- The plan records no Cardano destination (network, magic, label, anchoring address), no plan schema or version, and no generation time. The Cardano binding is enforced only at run time: by `verifyNetwork`, and by asserting that the wallet address equals the manifest's published address.
- Transaction-level values are not in the plan and must be validated at execution: UTxO input, tip, TTL, protocol parameters, fee, size and transaction hash.

**Local preflight (exit 0; 18:15:00–18:22:59Z):**

    node packages/contracts/midnight/src/procurement/audit-anchor.mjs preflight --scenario m06b3

- **Observer:** the run loaded a read-only observer from the session scratch area with `NODE_OPTIONS=--import=…`.
  - It decodes the signed transaction in memory with Mesh's `deserializeTx`, independently of the builder, and records a sanitized summary only: no transaction bytes, witnesses or keys.
  - It replaces `MeshWallet.submitTx` and `KoiosProvider.submitTx` with functions that throw, so this process could not submit.
  - It changes no return value. One signing was observed and no blocked submission was attempted.
- **Collection:** from the verified cache (1,545 hits, 0 fetched, 0 written); finalized head 484309.
- **Preflight output:** `preprod`, magic 1; the address equals the anchoring address; 2 UTxOs, balance **9,993,847,518 lovelace (≈ 9,993.85 tADA)**; first event TENDER_CREATED. Transaction hash `c7e05f7b7d090e648bf06d2f3855ed13956d700ec2e9a56fc89449e12cdfc0d0`, size 585 bytes, **fee 181,121 lovelace**, TTL slot 141,244,642, tip 5,513,573. Note: "built and signed locally; NOT submitted". The coordinator's own `validate` passed as part of `preview`.
- **Independent checks** (18 / 18 pass):
  - It corresponds to plan event 1: the label-65536 metadata deep-equals the planned TENDER_CREATED metadata (digest `b06a69ec…`, source `ca1f3ecc…`), and label 65536 is the only metadata label.
  - All addresses are `addr_test`. Exactly one output, to the anchoring address, with lovelace only (no assets, datum or script reference).
  - One input, `5779fb30…9043#0`. Koios `utxo_info` reports it unspent, at the anchoring address, lovelace-only, value 9,991,847,518. Input = output 9,991,666,397 + fee 181,121.
  - No mint, withdrawal, certificate, collateral, collateral return, required signer, script-integrity hash, reference input, governance procedure, donation or treasury value. One vkey witness; no scripts, redeemers, datums or bootstrap witnesses.
  - Fee 181,121 ≥ protocol minimum 44 × 585 + 155,381 = 181,121, and ≤ the approved cap of 250,000.
  - Koios `tx_info` does not know the preflight hash (not on chain).
- **Disposal:** the signed transaction was never written to disk, journalled or queued; it existed only in process memory. A scan of the preflight log and the observer output found no transaction-sized hex. Its TTL (slot 141,244,642) bounds any inclusion even in theory.
- **Projected fees:** one transaction per event, using event-dependent sizes of 585 / 584 / 584 / 585 bytes (the same metadata lengths as the M03 anchors, whose fees were 181,121 and 181,077): 181,121 + 181,077 + 181,077 + 181,121 = **724,396 lovelace**. That is within the approved 1,000,000 total; the worst case of 4 × 181,121 = 724,484 is also within it. Only the first transaction was actually built. The existing 2 ADA ceiling in `coordinator.ts` is **not** the authorized limit; the approved caps are 250,000 per anchor and 1,000,000 in total.

**Preservation (after plan and preflight):**
- 248 row hashes, 12 fingerprints and all counts unchanged.
- 33 journal records byte-identical; no new record or lock; all 244 wallet-directory files byte-identical, including the credential file.
- 18 / 18 evidence files byte-identical; backup and accepted report unchanged.
- The plan files and block cache are git-ignored. `git status` shows only the five documentation files.
- No Cardano or Midnight transaction was submitted.

**Proposed Step 5A: pin `run` to the reviewed plan** (design only; not implemented). This is the smallest change. It keeps the recorded-only M03 workflow unchanged, and every check runs before the worker lock, journal record, signing or submission. Pin argument handling and refusals use exit code 2.

1. **Arguments** (`audit-anchor.mjs`). `--expect-plan <path>` and `--expect-sha256 <hex64>` must be given together.
   - They are mandatory for `run` when any selected source is LIVE, and optional for `preflight`. They are refused for `plan` and `track`.
   - `--events` together with a pin is refused, so the scope is exactly the pinned event list.
   - A recorded-only `run` without a pin keeps today's behaviour.
2. **Pinned plan validation** (new `packages/blockchain/cardano/src/audit/plan-pin.ts`, exported from `index.ts`):
   - Hash the bytes and check the SHA-256 *before* decoding, then decode strictly (fatal UTF-8, `JSON.parse`).
   - The schema check requires exactly the keys `midnightFinalizedHeight` and `events`, and the eight known fields in each event.
   - The plan must be self-consistent: `digestOf(payload) == digest`, `idempotencyKey(event, network, contract, tx) == key`, and `payload.source.tx == midnightTx`.
   - The binding must match the selected live sources: scenario, LIVE class, contract, deployment and tender identity. Events must be TENDER_CREATED, BID_COMMITTED and TENDER_CLOSED, then either TENDER_AWARDED or TENDER_NO_AWARD, in source order, with no other scenario.
3. **Fresh comparison:** the plan derived from the fresh, verified collection must deep-equal the pinned events (order, keys, digests, source transactions, block heights and hashes, full payloads). Only `midnightFinalizedHeight` is excluded, and the fresh value must be at least the pinned one. Differences produce a path-only report and refusal, as in `registration-pin.ts`.
4. **Stop rewriting the plan:** `run`, `preflight` and `track` no longer write the plan file. `plan` writes with exclusive create (`wx`), refusing to overwrite, or to a timestamped name. This removes the overwrite seen in Step 5.
5. **Cardano binding:** keep `verifyNetwork` (Preprod, magic 1) and the assertion that the wallet address equals the manifest address, which equals `public.json`. The same address list feeds the pre-check.
6. **Run-level chain pre-check:** once the lock is held and before the first `step`, call `anchorHistory(address)` once and index it. Refuse if any pinned key has more than one anchor, or an anchor whose metadata digest or source transaction differs from the plan. Also refuse if any audit anchor names the M06-B3 contract with a key outside the plan. A single matching anchor is allowed and is adopted by the existing `submitNew` logic without submission. The per-step `anchorHistory` check in `submitNew` stays.
7. **Fee caps:**
   - Add coordinator option `maxFeeLovelace`; it defaults to the existing `MAX_FEE_LOVELACE`, so M03 is unchanged. `validate` uses it, and pinned runs pass 250,000.
   - Add coordinator option `feeGuard(fee, record)`. It is called in `submitNew` after `validate` and before the attempt is journalled as SIGNED, so a refusal leaves no signed attempt, journal mutation or submission.
   - The runner's guard computes committed fees over the pinned keys. Each key counts its inclusion fee if included; otherwise the highest fee among its signed or submitted attempts. Replacements spend the same inputs, so at most one attempt per key can ever be included. Expired attempts count only through that per-key maximum.
   - The guard refuses when committed fees plus the new fee exceed 1,000,000.
8. **Retries and existing state:**
   - Pin validation depends only on evidence, never on journal state, so a legitimate rerun after a partial run validates the same way.
   - CONFIRMED and INCLUDED keys are tracked, not resubmitted, and their fees count towards the total.
   - SIGNED and SUBMITTED records are reconciled first, as today.
   - FAILED, duplicate, inputs-spent-elsewhere or uncertain outcomes stop the run (unchanged).
   - `--limit` still counts only new submissions. A journal record for a pinned key whose digest differs is still refused by `step`.
9. **Optional hardening of the decoder** (`koios.ts` `inspectSigned`, `coordinator.ts` `validate`): return and assert the absence of mint, withdrawals, certificates, collateral, required signers, reference inputs, script-integrity hash, governance fields and non-vkey witnesses. Today this is implied by value balance and lovelace-only outputs, and in Step 5 it was shown by the observer.
10. **Preserved behaviour:** idempotency keys, journal-before-submit, the single worker lock, same-input replacement of expired attempts, signed-reference recovery, reconciliation before any resubmission, and no blind retry after an uncertain submission.

**Files** (Step 5A):
- `packages/blockchain/cardano/src/audit/plan-pin.ts` (new), `index.ts`, `coordinator.ts` (`maxFeeLovelace`, `feeGuard`, optional decoder assertions), `koios.ts` (optional);
- `packages/contracts/midnight/src/procurement/audit-anchor.mjs`;
- tests: `packages/blockchain/cardano/src/audit/plan-pin.test.ts` (new) and `audit.test.ts`, plus a CLI refusal test with network access blocked;
- documentation.

No schema, contract or dependency change.

**Regression tests** (Step 5A):
- **Hashing and decoding:** a wrong SHA-256 is refused before decoding (shown with invalid JSON); invalid UTF-8 or JSON with the right hash is refused.
- **Plan shape:** unknown, missing or extra fields are refused, as are a missing, extra or reordered event, a recorded-class or M06-B2 event, and a self-inconsistent digest or key.
- **Mutations:** a mutated key, digest, source transaction, block hash or payload field is refused. A fresh finalized height older than the pin is refused; a newer one passes.
- **Arguments:** a LIVE `run` without a pin is refused, as are pin arguments given singly and `--events` with a pin. A recorded-only `run` is unchanged.
- **Plan file:** `run` and `preflight` no longer write the plan file; `plan` refuses to overwrite.
- **Fees:** a fee above 250,000 is refused before any SIGNED journal write (fake signer). The cumulative cap is refused before signing is journalled; included and confirmed fees count; an expired attempt and its replacement count once.
- **Chain pre-check:** two anchors for one key, a conflicting digest, or an unexpected key for the contract each cause a refusal. A single matching anchor is adopted with no submission.
- **Existing behaviour:** existing coordinator tests (idempotency, uncertain submission, rollback, expiry replacement) still pass unchanged; the default 2 ADA ceiling stays for recorded workflows.
- **CLI:** a child process refuses without network access, as in the registration-pin tests.

**Limitations after Step 5:**
- The four M06-B3 events are unanchored and **not Cardano-verified**.
- Anchor absence was observed through one public provider for the anchoring address only.
- Projected fees for events 2–4 are calculated, not built.
- Until Step 5A, `audit-anchor.mjs run` is not pinned to the reviewed plan and must not be used for M06-B3.
- EX-01, EX-02, the unexplained Preview HTTP 403, the 16.530 / 16.535 tDUST fee discrepancy and the cache-dependent tests not run remain open.
- **Mandatory pre-release frontend corrections** (not changed in Step 5):
  - the 320 px stale-index `/auditor` overflow;
  - "No events" shown for events without verdicts;
  - the "Recorded tenders" heading including LIVE tenders;
  - the ambiguous "Recorded" lifecycle labels;
  - last-run timestamps shown on events that run never covered.

### 21.16 Step 5 accepted; Step 5A anchor-plan pin and LIVE transaction safety (2026-12-11)

**Decision:** the architect accepted Step 5 and approved Step 5A only: anchor-plan pinning, LIVE transaction-shape enforcement, fee limits, plan-file preservation, offline tests and documentation. No transaction was built with the real wallet, signed or submitted. Nothing is committed.

**Baseline (2026-12-11 00:20 local time, UTC+05:30 = 2026-12-10 18:50Z):**
- HEAD and remote `65f81de…`; develop `f85278e` and main `2066563` unchanged; only the five documentation files were modified; grants disabled (`YC={}`).
- 248 row hashes and 12 fingerprints equal the post-registration state. 33 journal records; no lock; 244 wallet-directory files; 18 / 18 evidence files.
- Backup `a3de5e40…`, accepted report `23b7d5e6…`, reviewed plan `tmp/m06/anchor-plan-m06b3.reviewed-968a482f.json` (`968a482f…beef`, read-only).

**Changed files:**
- `packages/blockchain/cardano/src/audit/plan-pin.ts` (new): argument parsing, pin rules, reviewed-plan reading, binding and comparison.
- `packages/blockchain/cardano/src/audit/coordinator.ts`: `LivePolicy`, LIVE limits, `liveShapeProblems`, `liveFeeExposure`, `livePrecheck`, one shared `prepare` path for `submitNew` and `preview`, `allowNewSubmissions`, and stricter LIVE adoption.
- `packages/blockchain/cardano/src/audit/koios.ts`:
  - `inspectSigned` now also returns an independent structural decode (`shape`);
  - `KoiosDestination.utxo`;
  - a `beforeSign` hook in `MeshSigner.build`;
  - `paymentKeyHashOf`.
- `packages/blockchain/cardano/src/audit/index.ts`: exports.
- `packages/contracts/midnight/src/procurement/audit-anchor.mjs`: strict arguments, pin flow, configuration-bound LIVE policy, pre-check inside the lock, no plan rewrites, and exit codes.
- **Tests:** `packages/blockchain/cardano/src/audit/plan-pin.test.ts` (new, 13), `live.test.ts` (new, 48), `packages/blockchain/coordinator/src/anchor-plan-fixture.test.ts` (new, 1).
- **Fixture:** `packages/blockchain/cardano/test-fixtures/m06b3-anchor-plan-reviewed.json` (new; byte copy of the reviewed plan, `968a482f…`).
  - Security review: public chain evidence only (4 events with payloads, keys, digests and source references) and the finalized height.
  - No secrets, private witnesses, amounts beyond the public outcome, machine paths or operational metadata.
- No dependency, schema, contract, frontend or CI change. `pnpm-lock.yaml` unchanged.

**1. Plan pin and comparison rules** (`plan-pin.ts`, `audit-anchor.mjs`):
- **Arguments:** parsing is strict. Unknown, duplicated or valueless options and stray arguments are refused, as are malformed `--limit`, `--scenario` or `--events`.
  - `--expect-plan` and `--expect-sha256` must be given together, and the hash must be 64 lowercase hex.
  - A LIVE `run` without both is refused.
  - A pin is refused in `plan` and `track` mode, for recorded-only selections and for mixed selections.
  - `--events` is refused whenever a LIVE source is selected.
  - Recorded-only arguments (`--events`, `--limit`, `--rebroadcast`, no pin) behave as before.
- **Order, all before any network request:**
  1. Arguments; the approved source configuration (`loadAuditSources`, `selectSources`; M06-B2 is unselectable); pin rules.
  2. The reviewed plan is read once, hashed (SHA-256 of the exact bytes) and only then decoded with a fatal UTF-8 decoder and `JSON.parse` of those same bytes.
- **Schema:** top-level fields exactly `midnightFinalizedHeight` (positive integer) and `events` (1–64). Each event has exactly `scenario`, `evidenceClass`, `event`, `contract`, `midnightTx`, `key`, `digest` and `payload`.
- **Self-consistency:** every payload must be canonical JSON, with schema `TenderShield.audit.v1` and network `midnight-preview`. Its event, contract and source transaction must equal the event fields. `digest` is recomputed with `digestOf(payload)` and `key` with `idempotencyKey(event, network, contract, tx)`; stored values are never trusted. Keys must be unique.
- **Binding to the approved LIVE sources:** the plan's scenarios equal the selection. Every event must be LIVE, with the approved contract and tender identity. The first event's deployment transaction must equal the approved one. No excluded contract may appear. Source block heights must not decrease. Each scenario must be one terminal lifecycle: CREATED, BID_COMMITTED*, CLOSED, then AWARDED or NO_AWARD.
- **Fresh comparison:** the run collects fresh, verified evidence through the existing collector, with the terminal chain required and the existing cache-integrity checks. It rebuilds the plan with the same writer (`planDocument` / `serializePlan`) and requires:
  - the same binding;
  - every deterministic field equal, at every path (path-only differences, at most 40);
  - only `midnightFinalizedHeight` may differ, and only if it is not older.

  Any difference writes the fresh plan to a new `…-<time>.rejected.json` (exclusive create) and refuses with exit 2, before any Cardano object is constructed.
- **Fixture proof:** the reviewed plan is byte-identical to the plan rebuilt from the accepted Step 3 report fixture (cross-check test). The comparison is an additional authorization constraint: Step 6 must still collect and verify fresh evidence, and a match with the database or a cached report is never sufficient.

**2. Destination binding** (configuration, not plan bytes). The reviewed plan does not contain the Cardano destination and was not modified. The run enforces:
- **Preprod, magic 1:** `verifyNetwork` (Koios `genesis`) before anything else on the Cardano side.
- **Endpoint:** the Koios endpoint is a code constant, with no environment or argument override.
- **Anchoring address:** taken from the tracked `m06-live-sources.json`. It must be a test-network address. It must equal the wallet's change address, which `MeshSigner` already requires to equal `public.json`. It is re-checked in `livePrecheck` and before every build.
- **Payment key hash:** derived from that address and required for the single witness.
- **Label 65536:** required as a literal in the structural check. Every other label is refused.
- **Fee limits:** the code constants `LIVE_MAX_FEE_LOVELACE = 250,000` and `LIVE_TOTAL_FEE_LOVELACE = 1,000,000`. The coordinator refuses a policy above them, and no command-line option changes them.

**3. Transaction shape (mandatory for LIVE).** `inspectSigned` decodes the raw CBOR independently of the builder:
- the transaction's four elements; the integer keys of the body map and of the witness-set map; the validity flag;
- the auxiliary data: its form (map, array or tag 259), labels, scripts and hash binding (blake2b-256 against the body's auxiliary-data hash);
- the body hash against the transaction id;
- output datums and script references;
- each key witness's key hash (blake2b-224), with its Ed25519 signature verified over the body hash using Node's crypto.

It uses only the existing `@meshsdk/core-cst` exports (`CborReader`, `blake2b`, `resolvePaymentKeyHash`).

`liveShapeProblems` requires:
- **Body fields:** exactly {0 inputs, 1 outputs, 2 fee, 3 TTL, 7 auxiliary-data hash}. Every other field is refused by name: certificates, withdrawals, protocol update, validity start, mint, script data hash, collateral, collateral return, total collateral, required signers, network id, reference inputs, voting, proposals, treasury, donation, or an unknown number.
- **Witnesses:** only key witnesses; no script, redeemer, datum or bootstrap witnesses.
- **Validity and binding:** the transaction marked valid; the body hash matching; the auxiliary data bound by its hash, with no scripts.
- **Metadata:** labels exactly `65536`, with metadata deep-equal to the expected event metadata. Network id 0.
- **Inputs and outputs:** exactly one input and one change output, paying the anchoring address with lovelace only and no datum or script reference.
- **Signed transaction:** exactly one key witness, whose key hash is the anchoring wallet's payment key and whose signature is valid.
- **Unsigned transaction:** no witnesses.

**Checks before and after signing:**
- **Before signing:** the coordinator passes `beforeSign` to the signer. `MeshSigner` calls it with the unsigned transaction before `signTx`, and it runs the structural check and both fee limits. A LIVE build without this pre-signing check is refused.
- **After signing:**
  - the existing `validate`, with the LIVE per-anchor fee cap;
  - the signed structural check;
  - TTL after the observed tip and at most 3,600 slots ahead;
  - each input resolved through Koios `utxo_info`: known, at the anchoring address, lovelace-only and unspent, with Σ inputs = outputs + fee = the builder's input value;
  - both fee limits again;
  - a re-decode of the same bytes, whose hash must match.

**Exactly one copy of the signed bytes:** they are read from the builder once. Those validated bytes are the ones journalled and submitted, and nothing is rebuilt after the checks.

**4. Fee accounting** (`liveFeeExposure`; enforced in the submission path):
- **Before building:** an undetermined exposure is refused.
- **Before signing:** the per-anchor and total limits are checked with the unsigned fee, which signing cannot change because the body hash is asserted.
- **After validation, before the SIGNED journal write:** the actual fee is checked again.

The exposure counts the reviewed plan's keys only, from the durable journal plus chain observations:
- **Own attempts of one key** must all spend identical inputs. Same-input replacement is enforced, so at most one can be included (ledger-level mutual exclusion). The key costs the highest attempt fee:
  - signed, uncertain, submitted and expired attempts all count; none is free;
  - a same-input replacement counts once, at the highest fee.
- **An included own attempt** counts as max(highest attempt fee, chain fee).
- **An anchor that is not our attempt** (adopted in the journal, or found on chain by `livePrecheck`) is added on top, once, even if it is both adopted and observed.
- **Refused as undetermined:** a FAILED record; attempts with different or empty inputs (mutual exclusion not established); an unreadable fee.
- **Restart and resume:** the exposure is recomputed from the durable `FileStore` journal and the chain on every run, so the allowance never resets. Partial completion is counted, and uncertain attempts keep counting until reconciled.
- **Recorded workflow:** keeps the 2 ADA ceiling and no cumulative limit, as before.

**5. Existing-anchor discovery** (`livePrecheck`, inside the worker lock before the first step; read-only). It checks:
- Preprod identity;
- that the wallet address equals the approved address;
- that the plan's keys equal the policy's keys and every plan contract is approved;
- that every journal record for an approved contract is a planned key with the plan's digest, source transaction and event.

It then reads the anchoring address's label-65536 history through the existing `anchorHistory` and refuses:
- malformed metadata (ambiguous);
- an audit anchor of an approved contract with an unplanned key;
- more than one anchor for a key;
- a listed anchor whose metadata differs from the plan;
- an anchor that cannot be resolved;
- an anchor whose resolved metadata differs;
- an anchor whose block is not canonical.

A single matching, resolved, canonical anchor is recorded and later adopted by the existing `submitNew` logic without a new transaction. In LIVE mode, adoption also requires the listed and resolved metadata to equal the plan exactly. Existing anchors can satisfy the plan but never widen it: an event outside the plan is refused in `step` before any journal record.

A provider outage throws `ProviderUnavailable` (exit 3). It is never treated as absence, and nothing is submitted. Without a successful pre-check, a LIVE `submitNew` refuses before reading chain history.

**6. Plan-file preservation:**
- `run`, `preflight` and `track` write no plan file.
- `plan` writes a new `tmp/m03/plan-<time>.json` (recorded) or `tmp/m06/anchor-plan-<scenarios>-<time>.json` (LIVE) with exclusive create.
- Rejected fresh plans use the same naming with `.rejected`.
- Nothing reads `tmp/m03/plan.json`, which is now left as historical. The reviewed plan is never replaced automatically.
- The Step 5 overwrite disclosure (§21.15) remains historical.

**7. Recovery and idempotency (unchanged):** idempotency keys; journal-before-submit; the single worker lock (`acquireWorkerLock`); the single-sequential-worker guard; reconciliation before any resubmission; identical-bytes rebroadcast only; same-input replacement after expiry; inputs-spent-elsewhere and rollback detection; no blind retry after an uncertain submission. In LIVE mode, `track` never builds a new attempt (`allowNewSubmissions: false`), and a safety refusal inside the lock stops the run (exit 2) and releases the lock.

**Tests:** all offline. Mocks and fixtures only; nothing submitted; no network in the CLI tests.
- **`plan-pin.test.ts` (13):**
  - **Plan validation:** the exact reviewed plan is accepted, and the plan writer reproduces its bytes. The hash is checked before decoding. Invalid UTF-8, truncated, non-object and unsupported plans are refused, as are an extra or missing field, empty events, an invalid height, an extra event field, an unknown event, uppercase hex and non-canonical numbers; a changed payload, digest, key or source transaction; a changed network or schema; an event mismatch; and repeated keys.
  - **Binding:** a wrong scenario, recorded class, contract, tender or deployment is refused, as are a missing award, reordered events, an excluded M06-B2 contract and recorded sources.
  - **Comparison:** path-only differences are reported for payload, digest, key, source block hash and height, source transaction, and missing, extra or reordered events. An older height is refused; a newer height with identical evidence passes.
  - **Arguments:** the pin rules; duplicated, unknown, valueless and malformed options; recorded-only use unchanged.
  - **CLI:**
    - a static guard that the CLI writes plans only in `plan` mode, exclusively and under unique names;
    - child-process refusals with exit 2 before collection, for no pin, a wrong hash, a missing plan, `--events`, duplicate pin arguments, M06-B2 and a pin in track mode;
    - the real reviewed plan is accepted, then the run stops at verified collection with no plan written and no Cardano stage reached.
- **`live.test.ts` (48):**
  - **Scope and pre-check:** the four events are anchored with journal-before-submit. Building before the pre-check is refused. An event outside the plan gets no record. Plan-key and contract mismatches are refused, as are a non-Preprod destination, a different wallet and limits above the approved values.
  - **Existing anchors:** one matching canonical anchor is adopted with no submission. Conflicting, duplicate, unexpected-key, malformed, unresolved and non-canonical anchors are refused. An outage stays distinct from absence. Journal keys outside the plan, or differing from it, are refused. LIVE `track` never builds.
  - **Shape (21 fake-signer cases):** changed metadata, an extra label, an unexpected recipient, a native asset, mint, withdrawal, certificate, collateral, a reference input, a required signer, governance fields, an unknown field, script and redeemer witnesses, auxiliary scripts, an auxiliary hash mismatch, an unexpected signer, an extra witness, an invalid signature, two inputs, and no decoded shape.
  - **Before signing and inputs:** a refusal before signing means nothing is signed, and a signer that skips the check is refused. Foreign, spent, asset-carrying, unknown and unbalanced inputs are refused, as is an excessive TTL. The validated bytes are the ones journalled and submitted, even when the builder object changes afterwards.
  - **Fees:** exactly 250,000 is accepted; 250,001 is refused before signing. A signed fee above the limit is refused. Exactly 1,000,000 across four anchors is accepted; over 1,000,000 is refused, with an adopted external anchor counted once. Accounting survives a restart (durable `FileStore`; an uncertain attempt counted; reconciled, not resubmitted). Uncertain and same-input replacement accounting are covered, as are undetermined exposures and a pre-check refusal on a FAILED record.
  - **Real decoder on offline transactions:** built with Mesh and a throwaway key generated in memory per test run; none is persisted or submitted. A valid anchor passes unsigned and signed. Builder-made extra label, recipient, withdrawal, certificate, collateral, reference input, required signer and validity start are refused. A native asset in the change output is refused. Raw-injected mint, voting, proposals, treasury, donation, unknown field, native-script witness and redeemers are refused; every body change also breaks the wallet signature. A witness from another key and changed metadata are refused.
- **`anchor-plan-fixture.test.ts` (1):** the reviewed plan rebuilt from the accepted Step 3 report is byte-identical (`968a482f…`).
- **Proof of ordering:** plan validation failures happen before any Cardano object exists (CLI tests). Shape, input and fee failures happen before the SIGNED journal write and before submission (unit tests assert no `put:SIGNED` and no `submit`, and for pre-sign failures no signing).

**Validation (2026-12-11):**
- `pnpm typecheck` 0. `pnpm lint` 0 (root ESLint covers the TypeScript and the CLI).
- `pnpm test` 0:
  - shared 23, API 17, web 201 passed with 3 skipped;
  - cardano **128** (67 existing + 61 new);
  - coordinator **81** (80 existing, including the 39 registration-pin tests, + 1).
- `pnpm build` 0 (default build, `YC={}`); `pnpm db:check` 0; `pnpm test:integration` 0. `git diff --check` clean.
- **Offline source tests:** `audit-sources-tests.mjs` passed 10 / 10 with network blocked. `audit-source-tests.mjs` was run with network blocked: every check before its single designed live read-only fetch ran without failure, and that fetch was refused by the block as intended. The script is unchanged and still needs one live read (existing disclosure).
- E2E was not run. Frontend and CI are unchanged; the stale-index `/auditor` 320 px e2e failure disclosure stands.

**Preservation after implementation and tests:**
- 248 row hashes, 12 fingerprints and counts (5 / 68 / 37 / 34, cursor 478318, 2 / 66 / 33, 0 locks) unchanged.
- 33 journal records byte-identical, with no temporary or attempt files and no lock. 244 wallet-directory files byte-identical.
- 18 / 18 evidence files; reviewed plan `968a482f…`, backup `a3de5e40…` and report `23b7d5e6…` unchanged; `tmp/m06` unchanged.
- The real wallet was never opened. No transaction was signed with it, and no Cardano or Midnight transaction was submitted.

**Remaining limitations:**
- **Discovery scope:** anchors are discovered through one public provider, for the anchoring address only, within its default 1,000-row page.
- **Journal integrity:** fee accounting trusts the durable journal. A deleted journal record is detected only if its anchor is on chain.
- **Cache use:** Step 6 collection uses the verified block cache for the 1,545 already-verified finalized blocks, plus fresh indexer and node queries (latest action, finalized head, canonical hashes). A completely cache-free rescan is not an option of the CLI.
- **Static guard:** the plan-file test checks the CLI source, because the CLI is not dependency-injected.
- **Track:** LIVE `track` is not pinned (it never builds).
- **Still open:** EX-01, EX-02, the Preview HTTP 403, the 16.530 / 16.535 tDUST discrepancy, the cache-dependent tests not run and the five mandatory frontend corrections.

**Proposed commit message (Step 5B, not executed):**

    feat: pin LIVE anchoring to the reviewed plan and enforce transaction safety

**Proposed Step 6 command** (after Step 5A acceptance, the Step 5B commit with green CI and a Step 6 authorization; 4 Preprod transactions within 250,000 lovelace each and 1,000,000 in total):

    pnpm build:packages && node packages/contracts/midnight/src/procurement/audit-anchor.mjs run --scenario m06b3 --limit 4 --expect-plan tmp/m06/anchor-plan-m06b3.reviewed-968a482f.json --expect-sha256 968a482fcb48871bcc7f21a66a81f998a99b7c40c12361aad54feed4de0cbeef

followed by `node packages/contracts/midnight/src/procurement/audit-anchor.mjs track --scenario m06b3` until depth 10. In LIVE mode, `track` never builds a new attempt.

### 21.17 Step 5A accepted; Step 5B final review, corrections, commit and CI (2026-12-11)

**Decision:** the architect accepted Step 5A at implementation level and conditionally approved Step 5B only: final architectural review, narrow safety corrections, offline regression tests, documentation, one commit, a push to `feature/m06-live-integration` and CI verification. Step 6 remains unauthorized. No real blockchain transaction was constructed, signed or submitted, and the operator wallet was never opened.

**Baseline:**
- HEAD and remote `65f81de1252c…`; develop `f85278e` and main `2066563` unchanged.
- Only the Step 4C, 5 and 5A files were modified; grants disabled (`YC={}`); no indexing, anchoring or verification process running.
- The review covered the incremental diff against `65f81de`.

**1. Cache reuse (architect decision: a cache-free rescan is not required).** LIVE collection (`collectTenders` in `audit-source.mjs`, called through `collectAuditSources` with `requireTerminal: true`) reads only one kind of value from the git-ignored cache `tmp/m03/indexer-blocks`: whole indexer blocks (block hash, transactions and their contract actions), used to discover which transactions touched the contract.

A cached block is used only if all of these hold, and otherwise it is discarded and refetched:
- schema `TenderShield.indexer-block-cache.v1`;
- its height equals the file's height;
- the SHA-256 of the stored block JSON matches;
- the block's height and hash equal the entry's;
- its height is at or below the **fresh** node finalized height;
- its hash equals the **fresh** node canonical hash for that height (`chain_getBlockHash`).

Cache entries are whole blocks bound to their height and canonical hash, not to an address filter, so a cached block is valid for any contract.

**Obtained fresh on every run:**
- the node finalized head (`chain_getFinalizedHead` + `chain_getHeader`);
- the deployment transaction (`fetchTransaction`);
- the latest contract action (`contractAction`), which the scan must reach exactly;
- blocks not in the cache;
- for **every** contract action, the indexer transaction (status, raw bytes, block height and hash, per-transaction contract actions and post-state), followed by raw decoding (`verifyRaw`), binding the scanned action to the live record (`bindLiveAction`) and the node canonical hash at the action's height.

`verifyChain` then requires:
- success status;
- finalized, canonical blocks;
- block identity equal to the scan;
- the locked operations (verifier-key digests);
- continuous state transitions.

After that, `sourceBindingProblems` requires the approved network, contract, deployment and tender, and a terminal lifecycle. Finally the pin requires exact deterministic equality with the reviewed plan, allowing only a newer finalized height.

**Trust boundary:** a locally edited cache file with a recomputed digest could hide a block's actions. Such an omission could not pass the fresh latest-action check, the state-continuity check and the exact four-event comparison unless the edit removed nothing relevant. This collection is therefore **not** described as cache-free.

**2. Anchor discovery completeness (correction).** `anchorHistory` previously read `address_txs` once. The Koios API documentation (OpenAPI spec, Pagination section) states that responses are limited to 1,000 rows per request and carry a `Content-Range` header such as `0-999/*`. A saturated page could therefore have been read as "no anchor". `assertCompleteList` (`koios.ts`) now fails closed with `ProviderUnavailable`: no verdict, exit 3, nothing submitted. It refuses when:
- the response is not a list;
- it has 1,000 or more rows;
- the `Content-Range` is malformed, not the first page, or inconsistent with the rows returned;
- the `Content-Range` reports a larger total.

Further checks:
- Listed hashes must be distinct 64-hex values.
- The spec does not say whether `tx_metadata` returns a row for a transaction without metadata, so any listed transaction missing from `tx_metadata` is looked up with `tx_info` (`_metadata: true`). A transaction that neither returns, or an unexpected or repeated row, is a refusal.
- Provider 403, 429 and 5xx remain `ProviderUnavailable`.
- No pagination or provider redesign. The Cardano Koios client never implemented Retry-After, and that is unchanged; the Midnight adapter's Retry-After handling is unchanged.
- The single-provider limitation remains.

**3. Submission and recovery paths.** Every call to `destination.submit` is one of three, and these are the only routes:

| Path | Where | LIVE protections |
| --- | --- | --- |
| New transaction (PENDING) | `submitNew` → `prepare` → `submit(cborHex)` | Pin and fresh comparison before any Cardano object exists. Plan scope checked in `step` before any record. `livePrecheck` required. Wallet must be the approved address. Existing-anchor adoption only with exact metadata. Single sequential worker. Pre-sign shape and fee checks; post-sign shape, TTL, inputs, balance and fee checks. The bytes are read once and are the ones journalled and submitted. |
| Same-input replacement (EXPIRED) | same path, with `spend` = the expired attempt's inputs | All of the above, plus identical inputs (ledger-level mutual exclusion). |
| Identical-byte rebroadcast (SIGNED / SUBMITTED, unexpired, `--rebroadcast`) | `reconcile` | **Corrected:** LIVE track returns `rebroadcast-not-permitted` and never submits. A LIVE run requires `livePrecheck` and re-validates the recovered bytes (below) before submitting them. |

Paths that never submit: observation and reconciliation (`reconcile` inclusion lookup, rollback detection, expiry with `isUnspent`, which only decides EXPIRED versus FAILED); `track` depth confirmation; LIVE `track` (`allowNewSubmissions: false`, now also refused with `--rebroadcast` at argument level); `preview` / `preflight` (sign only, never journal or submit; a LIVE preflight now also requires the pin).

Recorded-only execution keeps the M03 behaviour: no pin, the 2 ADA ceiling, and `--rebroadcast` and expired-attempt replacement as before.

**Recovered-attempt binding (correction).** `recoveredProblems` runs in `livePrecheck` for every attempt of every planned key, and again before any LIVE rebroadcast. The journalled signed bytes must:
- decode;
- match the journalled transaction id, fee, TTL and inputs;
- carry a fee within 250,000;
- pass the strict signed shape for the record's approved metadata, the anchoring address and the payment key (one valid witness).

`livePrecheck` also requires every planned record's metadata to equal the plan's. Spentness is not required during reconciliation: an included attempt's input is legitimately spent, and this is tested.

**4. Fee accounting review** (unchanged algorithm; see §21.16):
- **Limits:** 250,000 lovelace per LIVE transaction; 1,000,000 for the reviewed plan.
- **When checked:** before building, before signing (unsigned fee) and after final validation, before the SIGNED journal write and submission.
- **Protocol minimum:** `minFeeA × size + minFeeB` is validated independently in `validate`.
- **Own attempts:** a confirmed own attempt counts once, at max(highest own attempt fee, chain fee). Unresolved, signed, submitted and expired attempts count, and none is free. Same-input replacements count once, at the highest fee.
- **External anchors:** an adopted or observed external anchor adds its chain (`tx_info`) fee on top of any own attempt, because mutual exclusion between them is not established.
- **Refused as undetermined:** FAILED records, different inputs, unreadable fees.
- **Restart:** totals are recomputed from the durable journal and chain each run.
- **Consistency:** recovered bytes, fee and id must now agree with each other (above).
- **Limitation:** arbitrary journal deletion or rollback remains outside the local durable-journal trust model.

**5. Decoder and signer review:**
- The production `MeshSigner.build` calls `beforeSign(unsigned)` after `complete()` and before `wallet.signTx`, and asserts that signing did not change the body hash.
- A new test runs the **production** `MeshSigner` (a throwaway wallet generated per run in a private temporary directory and deleted afterwards; an offline fake Mesh provider), the production `inspectSigned` decoder and `liveShapeProblems` through the LIVE coordinator `preview`. It proves:
  - a pre-signing refusal means `signTx` is never called;
  - the hook sees the unsigned bytes first;
  - a real Mesh-built anchor passes every LIVE check with a fee within the limit;
  - a wallet that is not the approved address is refused.
- The decoder requirements of §21.16 are unchanged and covered by real-decoder tests.

**6. Destination binding:**
- The network (Koios `genesis`: Preprod, magic 1) and the Koios endpoint are code constants.
- The anchoring address comes only from the tracked `m06-live-sources.json` (validated loader). It must equal the wallet's change address, which must equal the wallet's `public.json`, and it is checked in `livePrecheck` and before every build.
- No command-line option sets the address, network, label or fee limits.
- Changing the wallet directory contents to another wallet changes its address and is refused.

**7. Fixture security:**
- `packages/blockchain/cardano/test-fixtures/m06b3-anchor-plan-reviewed.json` (6,693 bytes) is byte-identical to the reviewed plan (`968a482f…beef`).
- Contents: the finalized height and four public events (identifiers, rules, a bid commitment hash, the revealed-set digest and the public award outcome).
- It contains no keys, credentials, recovery phrases, vault contents, opening secrets, URLs, signed bytes or machine paths.
- The registration fixture `m06b3-step3-registration-report.json` is unchanged (`23b7d5e6…`).

**Tests added in Step 5B** (all offline):
- 13 LIVE recovery tests: identical-byte rebroadcast after re-validation; rebroadcast without the pre-check refused; LIVE track never rebroadcasts; 8 tampered recovered attempts refused at pre-check and before rebroadcast; read-only reconciliation with a spent input; journal metadata mismatch.
- 4 discovery-completeness tests with stubbed `fetch`: complete history; saturated or truncated history; `tx_metadata` gaps resolved through `tx_info` or refused; provider failures.
- 1 production-signer test.
- Plan-pin argument and CLI cases: LIVE preflight without a pin; LIVE track with `--rebroadcast`. The child-process tests now have an explicit 60 s timeout, because nine CLI processes exceeded vitest's 5 s default under full parallel load.

**Validation (2026-12-11, final implementation):**
- **Passed:** `pnpm typecheck` 0; `pnpm lint` 0; `pnpm build` 0 (default, `YC={}`); `pnpm db:check` 0; `pnpm test:integration` 0; `git diff --check` clean.
- **`pnpm test` 0:**
  - shared 23, API 17;
  - web 201 passed and 3 skipped (existing skips);
  - cardano **146** (67 before M06-C5A + 79 new: plan-pin 13, LIVE 66);
  - coordinator **81** (80 existing, including the 39 registration-pin tests, + 1 cross-check).
- **Offline source tests:** `audit-sources-tests.mjs` passed 10 / 10 with network blocked. `audit-source-tests.mjs` was **not** completely executed: it stops at its single designed live read-only fetch, which was blocked (exit 1). Its offline sections before that point ran without failure, and its network-dependent sections were not executed.
- **E2E** (`pnpm test:e2e`, default freshness threshold): 59 passed, **1 failed**. The failure is the disclosed pre-existing stale-index `/auditor` 320 px overflow (`foundation.spec.ts:24`, narrow project), not hidden and not changed.
- **Static source-level check:** the plan-file write rule.

**Preservation (after validation):**
- 248 row hashes and 12 fingerprints unchanged; 5 tenders, 68 actions, 37 events, 34 anchors, cursor 478318, 2 / 66 / 33, 0 locks.
- 33 journal records byte-identical, no lock or attempt files; 244 wallet-directory files byte-identical; 18 / 18 evidence files.
- Reviewed plan `968a482f…`, backup `a3de5e40…` and report `23b7d5e6…` unchanged; `tmp/m06` unchanged.
- No Midnight or Cardano transaction submitted.

**Remaining limitations:**
- Single public provider for discovery, at the anchoring address only. Histories of 1,000 or more rows now fail closed instead of paginating.
- The local durable-journal trust model.
- Verified-cache reuse (above).
- The static plan-file check.
- Still open: EX-01, EX-02, the unexplained Preview HTTP 403, the 16.530 / 16.535 tDUST fee discrepancy, the unrun cache-dependent tests, and the five mandatory frontend corrections (including the stale-index 320 px overflow).

**Commit:** one commit on `feature/m06-live-integration`, "feat: pin LIVE anchoring to the reviewed plan and enforce transaction safety". It contains the Step 4C, 5, 5A and 5B documentation, the source, tests and the public fixture. Its hash and CI run are in the Step 5B completion report and in `git log`. **Step 6 requires that CI run to be green and a separate authorization.**

**Exact Step 6 command (not run; reviewed plan path and hash unchanged):**

    pnpm build:packages && node packages/contracts/midnight/src/procurement/audit-anchor.mjs run --scenario m06b3 --limit 4 --expect-plan tmp/m06/anchor-plan-m06b3.reviewed-968a482f.json --expect-sha256 968a482fcb48871bcc7f21a66a81f998a99b7c40c12361aad54feed4de0cbeef

**Confirmation tracking (part of Step 6, not run):**

    node packages/contracts/midnight/src/procurement/audit-anchor.mjs track --scenario m06b3

- Repeat until all four records are CONFIRMED at depth 10.
- LIVE `track` observes and reconciles only: it never builds, signs or rebroadcasts, and `--rebroadcast` is refused.
- Stop and report on any `submission-uncertain`, `failed-needs-review`, `duplicate-detected`, `inputs-spent-elsewhere`, `rollback-detected` or refusal.
- Exit codes: 2 for a safety refusal, 3 when the provider or history is unavailable.

### 21.18 Step 5B accepted; Step 6 M06-B3 Cardano Preprod anchors executed and confirmed (2026-12-10 20:27–20:46Z)

**Decision:** the architect accepted Step 5B and authorized Step 6 only: the single pinned LIVE `run` (four Preprod anchor transactions), submission-disabled `track`, read-only verification and documentation. No Midnight transaction, index mutation, verification refresh or git operation was authorized or performed. All times are UTC (`date -u`); the operator machine is UTC+05:30.

**Baseline (20:1xZ):**
- Branch `feature/m06-live-integration`; local and remote HEAD `1b107b2bbaf1…`; CI 48631713000 success on that commit (66 LIVE, 13 plan-pin, the cross-package fixture and 39 registration-pin tests executed). Develop `f85278e` and main `2066563` unchanged.
- Clean tree, grants disabled (`YC={}`), no operator process, no worker lock.
- Index: 5 tenders, 68 actions, 37 events, 34 anchors, 2 verification runs, 66 event verifications, 33 coordination records, cursor 478318; 248 row hashes and 12 fingerprints equal the accepted baseline.
- The four M06-B3 events had no anchor, verification or coordination row, and none of their keys was in the journal (33 records, byte-identical).
- 244 wallet-directory files and 18 / 18 evidence files unchanged. Reviewed plan `968a482f…`, backup `a3de5e40…` and report `23b7d5e6…` verified.

**Persistence review before execution:** `run` and `track` never open the database (no Prisma or database import). They write only:
- journal records `wallets/m01-cardano-preprod/audit/<key>.json` (ignored);
- the worker lock `audit.lock`, created and removed;
- uncached blocks into the ignored cache `tmp/m03/indexer-blocks`. All 1,545 blocks in 476774–478318 were already cached, so none were expected.
- a `.rejected` plan file, only on a mismatch.

One loop hazard was identified: if an anchor stayed unincluded past its TTL, `run` could build a same-input replacement, which this approval does not cover. The run was therefore started with an external guard that would have stopped the process during its 20-second wait on any `expired` or `provider-unavailable` action. It never fired.

**Readiness** (read-only, paced, about 8 requests):
- **Midnight Preview:** finalized head 485627. The latest contract action is still the award `20d8348c…73cc` at 478318: status SUCCESS, entry point `award`, finalized.
- **Cardano Preprod (Koios):** network preprod, magic 1; tip 5513899. Protocol parameters available (minFeeA 44, minFeeB 155381, maxTxSize 16384, coinsPerUtxoSize 4310).
- **Wallet:** the approved anchoring address, equal to the tracked configuration and `public.json`. Two lovelace-only UTxOs: 9,991,847,518 and 2,000,000 lovelace. The operator wallet secret was opened only by the authorized run.
- **Address history:** passed the completeness guard. 34 label-65536 anchors (33 audit-v1 plus the M01 anchor), none for M06-B3 or the approved keys.

**Executed command (exit 0; 20:27:42–20:38:03Z):**

    pnpm build:packages && node packages/contracts/midnight/src/procurement/audit-anchor.mjs run --scenario m06b3 --limit 4 --expect-plan tmp/m06/anchor-plan-m06b3.reviewed-968a482f.json --expect-sha256 968a482fcb48871bcc7f21a66a81f998a99b7c40c12361aad54feed4de0cbeef

**Fresh Midnight validation and plan comparison:**
- `pin-accepted`: hash and schema valid, 4 events.
- Scan 476774–478318 with a fresh finalized head of 485634: 1,545 verified cache hits, 0 rejected, 0 fetched, 0 written. Each cached block was checked against the fresh canonical hash.
- 8 actions verified with fresh transaction data, raw decoding, post-state binding and canonical hashes; terminal AWARDED.
- `pin-verified`: the deterministic plan is identical; only the finalized height is newer (485634 versus 484125).

**Cardano discovery:** `live-precheck` ran inside the worker lock and passed the completeness guard. It found no existing anchors and no committed fees.

**Anchors:**

| # | Event | Key | Evidence digest | Midnight tx (block) | Cardano tx | Fee | Block (height, hash) | Block time |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | TENDER_CREATED | `b6ec579e3719354c0b4f5edad308eea6bb5c4fef70b0b11f7214bdddc1ee75c0` | `b06a69ececea78d36df330c178ea4a179a14e41bf9e7b3a8f1718315db940682` | `ca1f3ecc…558d` (476867) | `7229c905069b501e82e53e7ad8ad1e3489b37646b97551904dfced712436b8c0` | 181,121 | 5513923 `892a63ad…9748` | 20:36:03Z |
| 2 | BID_COMMITTED | `2991e43f575ae018e2f2f09aa0830947be8891822a54aec9d4e74345b621b6f7` | `f9609c20c2f3a007dd29783d284e815dd90b644f4d0452adf9948cf9ee5ec2f2` | `4169aa1e…e8d5` (476913) | `85237c955733b63646d6f0b9bfba870098109d4719ab834cd82bc9bd12245a1f` | 181,077 | 5513926 `d44c362f…3245` | 20:37:00Z |
| 3 | TENDER_CLOSED | `1caf699dc66ddddbb36f23356d134baf671ac25af7a5201cab9e450862d2ff28` | `75b67913a0d4b7d7bdf862470c9851a6898cc90d07605bbe8622c1db0f045325` | `da2b5da1…f5d7` (478276) | `b54b12c0210f7a5e0ee97de503f79e488b4a253c16485a8bb8f1baa1de785115` | 181,077 | 5513927 `38c475ab…fb22` | 20:37:20Z |
| 4 | TENDER_AWARDED | `d51fef7ae7a0cf95600dbdf9df9bf45a9677a98f9ccad3dfd5e9cc9578e36c40` | `da5e6b8bd8793ad44aee8ed79c868d218ae6123d128fac7d3a627cab5efcf30e` | `20d8348c…73cc` (478318) | `ab605dba1bc07e21433e4ff433dd27594d4d1e9817159dcf0f0f823168cf3b02` | 181,121 | 5513928 `6b85cd05…9a59` | 20:37:43Z |

- **Fees:** 724,396 lovelace in total, exactly the projection, within 250,000 per anchor and 1,000,000 in total. Sizes 584–585 bytes.
- **Spending chain:** each transaction spent the previous change output (`5779fb30…#0` → `7229c905…#0` → `85237c95…#0` → `b54b12c0…#0`).
- **Run log:** one `submitted` per event, one `awaiting-inclusion` for BID_COMMITTED, all INCLUDED before the next event. No uncertain submission, refusal, replacement or rebroadcast. The lock was released.

**Confirmation tracking (exit 0; 20:38:18–20:46:19Z):**

    node packages/contracts/midnight/src/procurement/audit-anchor.mjs track --scenario m06b3

- `allowNewSubmissions: false`; no `--rebroadcast`.
- The same verified-cache collection ran again, with a fresh finalized head of 485740.
- All four records were CONFIRMED on the first pass, at depths 30, 27, 26 and 25.
- `submittedThisRun: 0`; all 37 journal records are CONFIRMED.

**Independent verification** (read-only, paced, after tracking; Koios `tx_cbor`, `tx_info`, `blocks`, `address_txs`, `tx_metadata`, UTxOs; tip 5513953). For each anchor:
- the on-chain CBOR is byte-identical to the journalled signed bytes and decodes to the recorded transaction id;
- the production `liveShapeProblems` check finds no problems: body fields exactly {0, 1, 2, 3, 7}, one valid witness from the approved payment key, auxiliary data bound by its hash, no scripts;
- the only metadata label is `65536`, deep-equal to the reviewed plan's metadata (key and digest equal), and the journal metadata equals the plan;
- the chain fee equals the journalled fee;
- the block is canonical, at depth ≥ 25;
- the input and the single output are at the anchoring address and lovelace-only.

Exactly one anchor exists per approved key, and four for the M06-B3 contract (38 label-65536 transactions at the address). The wallet balance fell by exactly 724,396 lovelace: change UTxO `ab605dba…#0` = 9,991,123,122, plus the untouched 2,000,000.

**Journal and recovery:**
- 37 records: the original 33 byte-identical, plus exactly 4 new, one per approved key.
- Each new record has one attempt (state `included`), no submission error and notes, and inclusion bound to the transaction hashes above.
- No unresolved attempts, no lock, no temporary files.

**Preservation after execution:**
- Public index unchanged: 248 row hashes, 12 fingerprints and counts (34 anchors, 2 runs, 66 verifications, 33 coordination records, cursor 478318). No import, `index:sync` or `verify:refresh` was run, so the new anchors are **not yet indexed**.
- Wallet directory: all 244 baseline files byte-identical (including `wallet.json` and `public.json`) plus the 4 new journal files (248).
- Evidence 18 / 18; reviewed plan, backup and report unchanged.
- Block cache (2,147 files), `tmp/m03` and `tmp/m06` unchanged. Git tree clean at `1b107b2` before these documentation edits.
- No Midnight transaction; no other Cardano transaction.

**Remaining limitations (open):**
- **Not yet verified end to end:** full dual-chain verification in the public index (auditor verdicts, `VerificationRun`) has not been done; that is Step 7.
- **Discovery and trust boundaries:** the single provider and address-history discovery boundary (histories of 1,000 or more rows fail closed); the durable local journal trust assumption; the verified-cache reuse boundary (§21.17).
- **Still open:** EX-01, EX-02, the unexplained Preview HTTP 403, the 16.530 / 16.535 tDUST fee discrepancy, the unexecuted cache-dependent tests, and the five mandatory frontend corrections (including the stale-index `/auditor` 320 px overflow).

**Proposed Step 7 procedure (not run; needs separate authorization):**
1. Reconfirm the baseline above. Take a new recovery point: `pg_dump` to `tmp/m06/pre-verify-m06b3.dump`, restore-tested, with SHA-256 recorded.
2. Optionally run `pnpm index:sync`. M06-B3 is terminal, so it only re-checks indexed action blocks against the canonical chain and refreshes observation fields. Expected: no new actions, cursor unchanged.
3. `pnpm verify:refresh`. It re-derives every audit payload for all 5 tenders from Midnight, checks the Cardano anchors with the M03 auditor and persists a `VerificationRun`. Expected:
   - COMPLETED, with 37 / 37 VERIFIED;
   - `chainsComplete` and `outcomesAgree` true; no `unexpectedAnchors`, missing anchors or drift;
   - 4 new `CardanoAnchor` rows (34 → 38), 1 new run (2 → 3) and 37 new event verifications (66 → 103).

   **Disclosure:** this updates observation fields (`observedDepth`, `lastObservedAt`) on the existing 34 anchors, so their row hashes change. Deterministic columns must be compared before and after.

   **Architect decision needed:** the default mode is FRESH, a full uncached block scan for all sources, which is a large live scan. `--cached` uses the verified finalized-block cache under the same fresh canonical-binding boundary as Step 6.
4. **Coordination records:** whether to import the 4 new journal records into `AnchorCoordination` (33 → 37) through the existing evidence snapshot / import path. This needs a decision, because those commands were designed for the recorded M04 snapshot.
5. **Independent checks:**
   - the M03 auditor (`audit-verify.mjs`) over all 5 tenders: 37 / 37, M01 anchor classified separately;
   - `m06-lifecycle-verify.mjs` 21 / 21;
   - API `/api/tenders` listing 5, and the M06-B3 detail showing AWARDED, winner `41b59ae1…4917`, 1,650,000,000 cents, the LIVE class and 4 anchors VERIFIED;
   - portal e2e and screenshots;
   - a privacy scan of payloads and index rows.
6. **Stopping rules:** any provider 403 / 429 / 5xx, drift, unexpected anchor, non-VERIFIED verdict or deterministic change to existing rows stops the step for review.
7. Documentation, then a separately authorized commit.

### 21.19 Step 6 accepted; Step 7 index synchronization and verification: stopped incomplete (2026-12-10 21:3x–21:44Z)

**Decision:** the architect accepted Step 6 and approved Step 7 only, with three resolved decisions:
- (A) validated cache mode for verification;
- (B) import the 4 new journal records into `AnchorCoordination` with the existing supported mechanism;
- (C) allow observation-field refreshes on existing anchors.

No blockchain transaction was authorized or made.

**Outcome:** Step 7 **stopped** at the verification refresh, because the Midnight Preview source became unavailable. Per the stopping rules, nothing was retried or rerun. The 4 anchors are **not yet** in `CardanoAnchor`, and no 37-event verdict exists. The independent auditor, lifecycle verifier, API and portal checks, screenshots and privacy review were **not run**.

**Baseline (21:3xZ):**
- HEAD and remote `1b107b2`; CI 48631713000 success; develop and main unchanged; only the 5 M06 docs modified; grants disabled; no operator process; no file or database lock.
- Index 5 / 68 / 37 / 34 / 2 / 66 / 33, cursor 478318; 248 row hashes and 12 fingerprints equal the Step 6 baseline.
- Journal: 37 CONFIRMED records, the original 33 byte-identical. Each of the 4 new records has exactly one included attempt with no error. Their SHA-256 values: `b6ec579e…` → `3f00068b…cac5`, `2991e43f…` → `2436107a…83d5`, `1caf699d…` → `316a2f13…b481`, `d51fef7a…` → `e4ee8302…7148`.
- 244 original wallet files, 18 / 18 evidence files, reviewed plan, backup and report all verified.

**Recovery point:** `tmp/m06/pre-step7-m06b3.dump`.
- Taken from database `tendershield` in Docker project `tendershield` (container `tendershield-postgres-1`, PostgreSQL 16.16) with `pg_dump -Fc` under `noclobber`; exit 0.
- 74,039 bytes, mode 0600, SHA-256 `ab1b6d639905611a5bf5bc5d67707da0046a17ab0c7cde7573ffd090d7e2dbd1`.
- `pg_restore -l` lists 11 table-data entries.
- Restored into the temporary database `ts_restore_step7_20261210213843`: exit 0. All 248 rows (full per-row JSON) and 11 table fingerprints were identical to the active database. The temporary database was then dropped.

**Write-path review (before any write):**
- **Mechanism for decision B:** `index:sync` does **not** synchronize coordination records. It refreshes `Tender` observation fields (`midnightFinalizedHeight`, `observationKind`, `sourceMode`, `observedAt`) for all tenders, which is outside the allowlist, so it was **not run**. The supported mechanism for decision B is `pnpm evidence:import` (`scripts/import.mjs`).
- **`evidence:import`, first pass:** re-imports the recorded snapshot in one serializable transaction that refuses conflicts. It was predicted to be a no-op: the recorded tenders were observed at 11:48:55Z and the anchors at 11:53:14Z, both after the snapshot's 11:42:11Z; the recorded run id `recorded-ff894cf9…` exists; the snapshot's highest block, 437001, is below the cursor.
- **`evidence:import`, second pass:** under a fenced database worker lease (a `WorkerLock` row created and deleted), it imports journal records insert-once. Existing records are compared and never merged; a divergence is reported as a conflict. Signed bytes go to the private 0700 vault `wallets/m01-cardano-preprod/signed`, never to the database.
- **`verify:refresh --cached`:** Midnight collection with the verified cache, then one database transaction writing anchor observation fields (`observedDepth`, `lastObservedAt`, `observationKind`), new anchors, 1 `VerificationRun` and `EventVerification` rows for indexed keys. On a Midnight outage it writes only 1 UNAVAILABLE run (`recordSourceUnavailable`); on a Cardano failure, 1 FAILED or UNAVAILABLE run.
- **Neither command** builds, signs or submits a transaction, opens wallet credentials, writes plans or evidence, or relabels tenders. M06-B2 is not a configured source. Historical runs are never modified.

**Mutation allowlist:**

| Table | Before | Allowed change | Expected after |
| --- | --- | --- | --- |
| Tender, ContractAction, AuditEvent, IndexerCursor, `_prisma_migrations` | 5, 68, 37, 1, 2 | none | unchanged |
| AnchorCoordination | 33 | +4 (approved keys, CONFIRMED, Step 6 transactions) | 37 |
| CardanoAnchor | 34 | +4 (Step 6 transactions); on existing rows only `observedDepth`, `lastObservedAt`, `observationKind` | 38 |
| VerificationRun | 2 | +1 run covering 37 events | 3 |
| EventVerification | 66 | +37 for the new run | 103 |
| WorkerLock | 0 | transient only | 0 |

Total: 248 → 294. Filesystem: +4 vault files; possible new verified-cache blocks.

**Readiness** (read-only):
- **Midnight:** finalized head 486347; the latest action is still the award at 478318, with status SUCCESS.
- **Cardano:** Preprod magic 1; history complete (38 label-65536 transactions); exactly one anchor per approved key.
- **The four anchors:** canonical at depths 168–173. On-chain bytes equal the journal, and the metadata, key and digest equal the plan.

**Synchronization (21:40:00–21:40:05Z):** `pnpm evidence:import`, exit 0.
- Snapshot pass: no change (4 tenders, 60 actions and 33 events unchanged; 0 anchors created or refreshed; recorded run not recreated).
- Journal pass: 4 created, 33 unchanged, **no conflicts**; 37 records, all CONFIRMED.
- The full-row diff against the pre-import snapshot shows **exactly 4 added rows and no changed or removed row**. They are the 4 `AnchorCoordination` records for the approved keys, each CONFIRMED with one included attempt (`7229c905…`, `85237c95…`, `b54b12c0…`, `ab605dba…`), inclusion at 5513923 / 5513926 / 5513927 / 5513928 and version 1. Each attempt stores a vault reference, not the bytes.
- 4 new vault files (0600) for those already-confirmed transactions.
- The runtime journal is byte-identical.

**Verification refresh (21:40:20–21:43:44Z):** `pnpm verify:refresh --cached`, exit **3**.
- It logged the recorded-group scan 436400–437001 (`sourceMode: verified-cache`, fresh finalized head 486361), then `UNAVAILABLE`, provider midnight, "transport: TypeError after 6 attempts", verdicts none issued.
- Database effect: exactly **1 added row**, `VerificationRun cached-4656ebc7-992d-4595-b2b5-705681297453` (kind CACHED, status UNAVAILABLE, no heights, empty summary, reason recorded). No anchor, event-verification or other change. The two historical runs remain the latest completed results.
- No block-cache write (2,147 files), no `tmp/m03` change. The Cardano side was not reached.
- Following the stopping rules, the command was **not rerun**, and the provider was not probed further.

**State now:**
- **Index:** 253 rows. Tender 5, ContractAction 68, AuditEvent 37, CardanoAnchor 34, VerificationRun 3 (2 COMPLETED + 1 UNAVAILABLE), EventVerification 66, AnchorCoordination 37, cursor 478318, WorkerLock 0. All original 248 rows are byte-identical.
- **Journal and wallet:** 37 records unchanged; no lock; 244 original wallet files unchanged plus the 4 Step 6 journal files and the 4 new vault files.
- **Evidence and artifacts:** 18 / 18; reviewed plan, both backups and report unchanged; grants disabled; no transaction.
- **Not run:** the M03 auditor, which would also overwrite the ignored M03 report `tmp/m03/auditor-report.json` (a copy should be preserved first); `m06-lifecycle-verify.mjs` (1,545-block paced scan, the same scope as its accepted run); API and portal checks; screenshots; privacy review; e2e.

**Proposed resumption** (needs an architect decision):
1. Confirm Preview indexer and node availability with one minimal read.
2. Run a **single** `pnpm verify:refresh --cached`. The UNAVAILABLE run stays as history; it is never deleted.
3. Continue with the remaining Step 7 checks as authorized.

The pre-Step-7 backup is restore-tested and must not be applied without approval. If preferred, the 4 imported coordination rows can stay; they are correct and independent of the failed refresh.

**Limitations (unchanged and open):**
- EX-01, EX-02, the unexplained Preview HTTP 403 (and now a Preview transport outage), the tDUST fee discrepancy, the unexecuted cache-dependent tests.
- The single-provider and address-history discovery boundary, the local durable-journal trust assumption, the verified-cache validation boundary.
- The Step 6 external stop guard was an operational measure that never fired, not an implementation-level guarantee.
- The five mandatory frontend corrections.

### 21.20 Step 7 recovery: one controlled verification retry and the remaining checks (2026-12-10 22:1x–23:0xZ)

**Decision:** the architect **partially accepted** Step 7 (§21.19). Accepted: the restore-tested backup, the coordination-record import, the exact mutation checks and the fail-closed outage handling. Approved:
- one minimal readiness round;
- **exactly one** `pnpm verify:refresh --cached` retry;
- the remaining Step 7 checks.

The interrupted attempt and its UNAVAILABLE run stay as history. Not repeated: the import, the restore test, registration, `index:sync`, anchoring and wallet operations. No database restoration, no blockchain transaction, no signing.

**Outcome:** the retry **completed, 37 / 37 VERIFIED**, and every remaining Step 7 check passed. A successful retry does **not** show that the Preview transport issue is resolved; it may recur.

**Recovery baseline (before any action):**
- **Git:** branch `feature/m06-live-integration`; HEAD and remote `1b107b2bbaf149297d15f5037a212a2f46aafafb`; develop `f85278e` and main `2066563` unchanged; only the 5 M06 docs modified.
- **Runtime:** grants disabled (`YC={}` in the build); no operator process, file lock or `WorkerLock` row.
- **Index:** 5 / 68 / 37 / 34 / 3 / 66 / 37 = 253 rows, cursor 478318. The original 248 rows are byte-identical to the pre-Step-7 snapshot. The full 253-row dump is byte-identical to the recorded stopped state: the 4 coordination rows and the UNAVAILABLE run `cached-4656ebc7…`. A full row dump and table fingerprints were captured before the retry.
- **Artifacts:** `pre-step7-m06b3.dump` (74,039 bytes, SHA-256 `ab1b6d63…dbd1`), `pre-register-m06b3.dump` (`a3de5e40…b7d4`), the reviewed plan (`968a482f…eeef`) and the Step 3 report (`23b7d5e6…65b9`) are unchanged; 18 / 18 evidence files.
- **Journal and wallet:** 37 journal records unchanged; the wallet directory, including the 4 new vault files, unchanged. No new backup was needed.

**Readiness round** (read-only; one request each):
- **Midnight Preview node and indexer:** finalized head 486755. The M06-B3 latest action is still the award `20d8348c…73cc` at 478318: SUCCESS, finalized.
- **Representative read** through the same transport path as the failed collection (`audit-source.mjs` `latestAction` + `fetchTransaction` on the recorded primary tender): latest action at 436922, SUCCESS, heights consistent.
- **Cardano Preprod (Koios):** tip 5514208; history complete (38 label-65536 transactions); exactly one anchor per approved key; all four anchors canonical at depths 280–285; bytes, metadata, key and digest exact.

**Verification retry (22:20:53–22:33:04Z):** `pnpm verify:refresh --cached`, **exit 0**, `sourceMode: verified-cache`, run `cached-13d9f7a0-278c-4a11-b764-9ffafa7bf540`.

| Item | Result |
| --- | --- |
| Run | COMPLETED, kind CACHED |
| Midnight finalized head | 486766, fresh; each group re-validated against a fresh head (486766 and 486801) |
| Cardano tip | 5514242 |
| Required depth | 10 (unchanged) |
| Recorded group | blocks 436400–437001: 602 cache hits, 0 fetched, 0 rejected, 0 written; primary 12, capacity 37, empty 5 and withheld 6 actions verified |
| M06-B3 group | blocks 476774–478318: 1,545 cache hits, 0 fetched, 0 rejected, 0 written; 8 actions verified |
| By class | RECORDED_DEMONSTRATION 4, LIVE 1 |
| Verdicts | **37 VERIFIED**; missing, pending, invalid, conflicting and unavailable all 0 |
| Checks | chains complete true; outcomes agree true; index drift 0; unexpected anchors 0; chain problems none |
| Block cache | unchanged (2,147 files; no write) |

No criterion, depth or freshness setting was changed. There was no fallback to earlier results or unvalidated cache.

**Database after the retry (column-level diff against the 253-row baseline):**

| Table | Before → after | Changes |
| --- | --- | --- |
| Tender, ContractAction, AuditEvent, IndexerCursor, `_prisma_migrations` | 5, 68, 37, 1, 2 | none |
| AnchorCoordination | 37 → 37 | none (the 4 Step 7 rows unchanged) |
| CardanoAnchor | 34 → 38 | +4 (below). On the 34 existing rows **only** `observedDepth`, `lastObservedAt` and `observationKind` changed (now CACHED); `txHash`, `classification`, `eventKey`, `blockHeight`, `blockHash`, `feeLovelace`, `metadata` and `firstObservedAt` are identical |
| VerificationRun | 3 → 4 | +1 COMPLETED run. The two original completed runs and the UNAVAILABLE run are unchanged |
| EventVerification | 66 → 103 | +37 for the new run (37 unique keys); the existing 66 unchanged |
| WorkerLock | 0 → 0 | none |

Total **295 rows**, cursor 478318; no disallowed column change. The database was unchanged by every later check (row dump compared after the tests and at the end).

**Verdicts (run `cached-13d9f7a0…`):** each event has exactly one anchor, bound to its own key.
- **Recorded tenders:** primary 7 / 7, capacity 19 / 19, empty 3 / 3, withheld 4 / 4 VERIFIED, depths 9583–9662, each bound to its M03 anchor.
- **M06-B3:** 4 / 4 VERIFIED.

| M06-B3 event | Key | Cardano transaction (Step 6) | Block | Depth | Digest |
| --- | --- | --- | --- | --- | --- |
| TENDER_CREATED | `b6ec579e…75c0` | `7229c905069b501e82e53e7ad8ad1e3489b37646b97551904dfced712436b8c0` | 5513923 | 319 | `b06a69ec…0682` |
| BID_COMMITTED | `2991e43f…b6f7` | `85237c955733b63646d6f0b9bfba870098109d4719ab834cd82bc9bd12245a1f` | 5513926 | 316 | `f9609c20…c2f2` |
| TENDER_CLOSED | `1caf699d…ff28` | `b54b12c0210f7a5e0ee97de503f79e488b4a253c16485a8bb8f1baa1de785115` | 5513927 | 315 | `75b67913…5325` |
| TENDER_AWARDED | `d51fef7a…6c40` | `ab605dba1bc07e21433e4ff433dd27594d4d1e9817159dcf0f0f823168cf3b02` | 5513928 | 314 | `da5e6b8b…f30e` |

The 4 new anchors are classified `audit-v1` with the journal fees (181,121 / 181,077 / 181,077 / 181,121 lovelace). The M01 feasibility anchor stays separate and is not an audit event.

**Independent M03 auditor (22:34:59–22:46:50Z):** `node packages/contracts/midnight/src/procurement/audit-verify.mjs --cached`, exit 0. It uses no wallet and no coordinator state.
- **Scans:** both groups re-validated against fresh finalized heads (486907, 486942), all from verified cache (602 + 1,545 hits, 0 rejected, 0 written).
- **Results:** 5 tenders, **37 / 37 VERIFIED**, outcomes agree, chains complete, 0 unexpected audit anchors, 0 malformed. M06-B3 depths 347–352.
- **Reports:** the earlier runtime report was first preserved byte-identically as `tmp/m06/m03-auditor-report.pre-step7.json` (SHA-256 `d3351635…0e98`, 32,414 bytes, mode 0600). The new ignored `tmp/m03/auditor-report.json` has SHA-256 `bcb8956b…5248`.

**Lifecycle verifier (22:46:55–22:54:46Z):** `node packages/contracts/midnight/src/procurement/m06-lifecycle-verify.mjs --out <scratch>`, exit 0, **21 / 21 checks**, finalized head 487026.
- **Scan:** the paced scan ran once, in full: blocks 476774–478318 (1,545 blocks), exactly the 8 recorded actions. It was not skipped.
- **Steps:** 8 steps, each one SUCCESS, finalized, canonical, with one DUST spend and no token transfer.
- **Fees and keys:** fee totals equal the claims; the proof-bearing count is exact; nothing after the award; verifier keys equal the pinned manifest.
- **Authority and rules:** maintenance authority revoked to an empty committee; rules unchanged since deploy; deadline ordering holds.
- **Bids and outcome:** registry exact; one sealed commitment (unrevealed amount 0 at submit); reveal reproduces the commitment; EVALUATED, then **AWARDED** to `41b59ae1…4917` at **1,650,000,000 cents (LKR 16,500,000.00)** within budget.
- **Limitation (unchanged):** the experience and warranty claims are validated through the proof but are not readable from stored state.
- **Evidence:** the committed `evidence/m06b3-verification.json` was not overwritten.

**API and portals** (default build, read-only API on the active index):
- **API:** `/api/health` 200 (database connected). `/api/tenders` lists 5 tenders: 4 RECORDED_DEMONSTRATION plus 1 LIVE (`m06b3`); evidence class distinguishable.
- **`/api/audit/summary`:** 37 events; last-run counts VERIFIED 37; 38 anchors (1 M01 feasibility, 0 unexpected); outcomes agree. Freshness FRESH: last completed run = last attempt = 2026-12-10 22:32:47Z (CACHED, COMPLETED), Midnight 486766, Cardano 5514242.
- **M06-B3 detail:** LIVE, AWARDED, 8 actions, outcome bid #0, 1,650,000,000 cents. 4 events, each VERIFIED with its Step 6 transaction, metadata digest equal to the expected digest, observation CACHED at 22:32:47Z (the run's time, which covers every event), and coordination CONFIRMED (1 attempt).
- **Browser:** the browser digest recomputation on the M06-B3 audit tab gave **4 of 4 match**.
- **Auditor overview:** 5 indexed (4 recorded · 1 live), 37 events, 68 actions, 38 anchors; "Last completed run" and "Last attempt" both 22:32 UTC; providers available.
- **Buyer:** read-only public view.
- **Supplier:** submission "not authorized for this tender".
- **Guided demo:** the 4 recorded scenarios only, labelled recorded evidence.

**Tests** (default freshness; no threshold change):
- `pnpm test:integration`: exit 0. API version and health 200 and 503 with redacted logs; public index (isolated `ts_test_*` database) idempotent import, 5 read-only endpoints, privacy scan, fail-closed inputs, RECORDED → FRESH → UNAVAILABLE.
- `pnpm test:e2e`: **60 / 60** (30.6 s).
- The 320 px `/auditor` check passes now **only because the index is fresh**. The stale-index overflow (§21.5, §21.9) is **not fixed**: it returns once the last completed run is older than 24 h, and the same badge prefix is expected (not observed) while the latest attempt is UNAVAILABLE.

**Screenshots** (`tmp/m06/screenshots/`, git-ignored, fresh browser context with no storage or wallet, public data only):
- `step7-auditor-overview.jpg`
- `step7-m06b3-audit-evidence-digests.jpg`
- `step7-buyer-portal.jpg`
- `step7-supplier-portal.jpg`
- `step7-guided-demo.jpg`

**Privacy:** no match for signed bytes or vault references (`cborHex`, `signedRef`), opening nonce, witness, secret, passphrase, mnemonic, password, database URL or signing-key patterns in:
- the API responses (7 endpoints);
- the import, verification, auditor, lifecycle and integration logs (the only e2e matches are test names);
- the `AnchorCoordination.attempts` column.

The coordination API exposes only status, attempt count, anchor transaction and update time. Signed bytes stay in the 0700 vault. The revealed amount, winner and outcome are expected public data.

**Preservation (end state):**
- **Index:** 295 rows; WorkerLock 0; cursor 478318. Runs: `recorded-ff894cf9…` and `live-a982db2e…` COMPLETED, `cached-4656ebc7…` UNAVAILABLE (kept), `cached-13d9f7a0…` COMPLETED.
- **Journal and wallet:** 37 journal records unchanged; the wallet directory (244 originals + 4 Step 6 journal files + 4 vault files) unchanged.
- **Artifacts:** 18 / 18 evidence files; both backups, the reviewed plan, the Step 3 report and the preserved auditor report unchanged; block cache unchanged.
- **Runtime:** grants disabled; no transaction, signing or wallet access; no server or operator left running.

**Limitations (all retained):**
- EX-01, EX-02.
- The unexplained Preview HTTP 403, and the Preview transport failure of 21:43Z. The latter is not known to be resolved; a later collection may fail again and would again record an UNAVAILABLE run.
- The tDUST fee discrepancy; the unexecuted cache-dependent tests.
- The single Cardano provider and address-history discovery boundary; the local durable-journal trust assumption.
- The verified-cache boundary: blocks are re-checked for integrity and canonicality against a fresh finalized head; this is not a full re-fetch.
- The Step 6 external stop guard was operational only, never fired, and is not an implementation-level guarantee.
- The five frontend corrections below.

#### 21.20.1 Proposed pre-release frontend corrections (not implemented)

Correction 5 needs a small public-contract addition (`packages/shared`, `apps/api`); the others are web-only. All five are needed before release.

**1. Stale or unavailable index: `/auditor` overflows at 320 px.**
- **Cause:** `.badge` has `white-space: nowrap` (`apps/web/src/index.css:93`). The verdict-table badges carry the "Last run (stale): " prefix, or "Last completed run: " while the latest attempt is UNAVAILABLE (`lib/status.ts` `verdictDisplay`), in `pages/auditor.tsx` `SummaryBody`.
- **Change:** let badges inside data tables wrap (`table.data .badge { white-space: normal; overflow-wrap: anywhere; }`), so the prefix text is kept.
- **Regression test:** in `tests/e2e/m05-portals.spec.ts`, use `mockApi` with the summary fixture's freshness set to STALE and, separately, UNAVAILABLE. Assert no horizontal overflow on `/auditor` in the narrow project. This makes the check time-independent.

**2. "No events" shown for events without verdicts.**
- **Cause:** `components/tender.tsx` `VerdictCounts` prints "No events" when every count is 0, even when `audit.events > 0`.
- **Change:** pass `events` and use a pure helper in `lib/status.ts` (`verdictSummary(counts, events)`):
  - 0 events → "No events";
  - events but no verdicts → "Not yet verified";
  - fewer verdicts than events → append "k not covered by the last completed run".
- **Tests:** `lib/status.test.ts` cases for all three; an e2e assertion with a tender fixture whose counts are zero.

**3. "Recorded tenders" heading includes LIVE tenders.**
- **Cause:** `pages/auditor.tsx:45,48`.
- **Change:** rename the heading and caption to "Indexed tenders"; the evidence column already labels each tender's class. The buyer callout "Recorded tenders belong to the 2026-12-07 demonstration buyer identity" stays: it refers only to recorded tenders.
- **Test:** e2e asserts the heading, and that a mocked LIVE tender appears under it with its "Live" class.

**4. Lifecycle stepper says "Recorded" on a LIVE tender.**
- **Cause:** `components/tender.tsx` `LifecycleStepper` uses `aria-label="Recorded lifecycle"` and labels completed steps "Recorded".
- **Change:** use `aria-label="Lifecycle"` and label completed steps "Completed". Evidence class remains shown by the tender badge.
- **Test:** e2e on a mocked LIVE tender detail: the stepper list is named "Lifecycle", shows "Completed", and does not show "Recorded".

**5. Last-run time shown on events that run did not cover; latest attempt vs latest completed run.**
- **Cause:** `apps/api/src/public-index.ts` `getVerification` gives an uncovered event the run's `completedAt` as its observation, with verdict UNAVAILABLE ("no completed verification run recorded for this event"). The web then shows the run time and "No anchor recorded in the last completed run" (`components/tender.tsx:240–241`), although that run predates the event. UNAVAILABLE here also conflates "not yet covered" with "provider unavailable".
- **Change:**
  - add `covered: z.boolean()` to `eventVerificationSchema` (`packages/shared/src/public-api.ts`);
  - set it in the API to whether the last completed run has a result for the event; update the `docs/api-examples` fixtures (strict schema);
  - in the web, show an uncovered event as a neutral "Not yet verified" badge, with "Indexed after the last completed run (time)", and hide the anchor and verification lines.
- **Latest attempt vs latest completed run:** when freshness is UNAVAILABLE (as between 21:43Z and 22:32Z on 2026-12-10, after the failed attempt), per-event lines and the overview's "Verified at last run" (`pages/Home.tsx:41`) must name the **last completed** run and its time, never the failed attempt. The `FreshnessCallout` keeps stating the failed attempt separately. Rename Home's label to "Verified at last completed run". The API already separates `lastAttemptAt` / `lastAttemptStatus` from `lastSuccessfulAt` (`freshnessOf`), so no API change is needed for this part.
- **Tests:** API unit test for `covered` (covered event, uncovered event, no completed run); `tests/integration/public-index.mjs` with an event indexed after the last run; e2e for the uncovered-event rendering and for an UNAVAILABLE latest attempt (badge prefix, callout text, Home label).

**Scope:** about 8 files plus tests; no database schema, dependency, contract or verification-criteria change. Gates: `pnpm -r typecheck`, lint, unit tests, `test:integration`, `test:e2e` at default freshness. Each correction needs separate implementation authorization.

### 21.21 Step 7 accepted; Step 7A pre-release correctness and presentation fixes (2026-12-11)

**Decision:** the architect **formally accepted Step 7** (§21.19–§21.20). The five mandatory pre-release corrections of §21.20.1 were approved for local implementation and validation as **M06-C Step 7A**. This included a narrow additive shared-type and public-API extension for F5. Not authorized:
- blockchain transactions, signing, `verify:refresh` or provider scans;
- active-database mutations, schema migrations, dependency or contract changes;
- grant activation;
- git staging, commits, pushes, PRs or merges;
- Step 8.

§21.19 and §21.20 stay as historical records.

**Outcome:** all five corrections are implemented and validated locally. Each has deterministic regression tests that **fail on the previous build and pass on the corrected build**, and the full local suite passes. The accepted 295-row index and all evidence were unchanged throughout. **Nothing is staged or committed.**

#### 21.21.1 Baseline (before implementation)

- **Repository and branch:** CoinCeylon/TenderShield, `feature/m06-live-integration`.
- **Commits:** HEAD and remote `1b107b2bbaf149297d15f5037a212a2f46aafafb`; CI run 48631713000 success on that SHA; develop `f85278e` and main `2066563` unchanged.
- **Working tree:** only the 5 M06 docs modified.
- **Runtime:** grants disabled; no indexing, verification, anchoring or registration process; no lock.
- **Index:** 5 / 68 / 37 / 38 / 4 / 103 / 37, cursor 478318, **295 rows**, byte-identical to the accepted Step 7 state.
  - Full row dump SHA-256 `1a1c2aac…a0c2`; table fingerprints captured.
  - Runs: `recorded-ff894cf9…` and `live-a982db2e…` COMPLETED, `cached-4656ebc7…` UNAVAILABLE, `cached-13d9f7a0…` COMPLETED with 37 / 37 VERIFIED.

#### 21.21.2 Root causes and corrections

| | Defect | Root cause | Correction |
| --- | --- | --- | --- |
| F1 | `/auditor` overflows the 320 px viewport when results are not FRESH | `.badge` has `white-space: nowrap`. In the overview's verdict table (`pages/auditor.tsx` `SummaryBody`, a plain `table.data`) every badge carries the historical prefix from `lib/status.ts` `verdictDisplay`: "Last run (stale): " (STALE) or "Last completed run: " (UNAVAILABLE). "Last run (stale): Pending anchor" is wider than a 320 px cell, so the table widened the page. | `apps/web/src/index.css`: `table.data td .badge { white-space: normal; max-width: 100%; }`. Badges inside table cells wrap; the full text and tone stay visible. No `overflow-x: hidden`, no font change, no threshold change; badges outside tables are unchanged. |
| F2 | "No events" for tenders whose events have no verdicts | `components/tender.tsx` `VerdictCounts` printed "No events" whenever every verdict count was 0, without looking at `audit.events`. | New pure helper `coverageSummary(counts, events)` in `lib/status.ts`. The counts are the latest completed run's results for the tender's events, so their sum is the covered count. It distinguishes:<br>• "No audit events"<br>• "Not yet verified" (neutral badge)<br>• partial: "k of n events covered by the last completed run (m not covered)"<br>• complete: "n events covered by the last completed run"<br>Unsuccessful verdicts count as coverage and keep their own badges. The auditor overview adds an "Event coverage" row. |
| F3 | Overview heading "Recorded tenders" over a list that includes the LIVE tender | `pages/auditor.tsx` heading and table caption. | Both renamed "Indexed tenders". Each row keeps its evidence-class badge (Recorded demonstration / Live). The buyer callout and workflow text about recorded tenders are accurate and unchanged; the guided demo still lists only recorded scenarios. |
| F4 | The lifecycle stepper says "Recorded" for reached phases, which reads as provenance on a LIVE tender | `components/tender.tsx` `LifecycleStepper`: `aria-label="Recorded lifecycle"` and done-label "Recorded". | `aria-label="Contract lifecycle"`, done-label "Completed". The phase logic is unchanged: a step is Completed only when it precedes the indexed contract phase (from finalized Midnight state), or is the terminal AWARDED / NO_AWARD step. Provenance stays on the evidence-class badge. Contract phases and submission behaviour are not modified. |
| F5 | Events not covered by the last completed run showed that run's timestamp, a placeholder UNAVAILABLE verdict and "No anchor recorded in the last completed run" | `apps/api/src/public-index.ts` `getVerification` attached the latest completed run's `completedAt` as the observation of **every** event, including events without a result in that run, and returned verdict UNAVAILABLE for them. The web could not tell "not covered" from "provider unavailable". | **API:**<br>• new per-event `covered` = whether the latest completed run holds **this event's own** `EventVerification` row (never inferred from runs, events, anchors, freshness or older verdicts);<br>• uncovered events get the tender's index observation instead of the run time, and detail "not covered by the last completed verification run" (or "no completed verification run recorded for this event" when no run has completed).<br>**Web:**<br>• uncovered events show a neutral "Not yet verified" badge and "Not yet verified: the last completed verification run has no result for this event.", with no run time and no "No anchor…" claim; indexed anchors are labelled "(indexed, not checked by a completed run)" without a depth or time;<br>• covered events show "Result of the run completed ⟨time⟩; ⟨kind⟩" and keep any unsuccessful verdict;<br>• `FreshnessCallout` no longer claims a completed run when none exists ("No verification run has completed, so no verification result is shown.");<br>• Home renames "Verified at last run" to "Verified at last completed run", shows "None completed" when there is none, and adds "Latest verification attempt: ⟨time⟩ (unavailable / failed)" whenever the latest attempt did not complete. |

Freshness calculation and threshold (24 h), verdict calculation, verification persistence, evidence generation and depth rules are unchanged.

#### 21.21.3 Shared and public-API contract change (additive)

- **`packages/shared/src/public-api.ts`:** `eventVerificationSchema` gains `covered: z.boolean().optional()`.
  - It is optional so that responses captured before the field existed (the sanitized `docs/api-examples`, left unchanged) still validate.
  - The web treats an absent field exactly as before.
  - The API always emits it, and every response is still parsed against the same strict schema before sending (API) and after receipt (web).
- **Semantics change for uncovered events only:** `observation` describes the tender's index observation, never a verification time.
- No other response field, route or status code changed; no database schema or migration.

#### 21.21.4 Files changed

**Source:**
- `packages/shared/src/public-api.ts`
- `apps/api/src/public-index.ts`
- `apps/web/src/index.css`
- `apps/web/src/lib/status.ts`
- `apps/web/src/components/tender.tsx`
- `apps/web/src/pages/auditor.tsx`
- `apps/web/src/pages/Home.tsx`

**Tests:**
- `apps/web/src/lib/status.test.ts` (extended)
- `apps/web/src/components/tender.test.ts` (new; static rendering with the existing `react-dom/server`, no new dependency)
- `tests/e2e/m06-verification-semantics.spec.ts` (new)
- `tests/integration/verification-coverage.mjs` (new)
- `package.json` (`test:integration` also runs the new integration file)

**Docs:** the five M06 documents. No dependency or lockfile change: `pnpm install --frozen-lockfile` passes.

#### 21.21.5 Verification-semantics test matrix

All tests below are deterministic, use fixtures or temporary `ts_test_*` schemas only, and contact no provider.

| # | Case | Isolated-DB API test (`verification-coverage.mjs`) | E2E (`m06-verification-semantics.spec.ts`) and component tests |
| --- | --- | --- | --- |
| 1 | No indexed audit events | events 0, all counts 0, no items | "No audit events"; `VerdictCounts` |
| 2 | Events, no verification run | NEVER_VERIFIED; all `covered: false`; tender observation | "Not yet verified" with "4 events" |
| 3 | Only an UNAVAILABLE run | UNAVAILABLE, `lastSuccessfulAt` null; nothing covered; attempt time never on events | callout "No verification run has completed…"; Home "None completed" plus "Latest verification attempt … (unavailable)" |
| 4 | Completed run covers all | 7 / 7 covered, observation = run time | "7 events covered by the last completed run"; real index 37 / 37 |
| 5 | Run covers a subset | 3 of 7 covered (incl. one MISMATCH), LIVE tender 1 of 4; summary counts from the latest run only | "11 of 19 events covered … (8 not covered)"; overview "33 of 37 events covered" |
| 6 | Event inserted after the latest run | `covered: false`, placeholder detail, tender observation (not the run time) | "Not yet verified", no run time, no "No anchor…" line |
| 7 | Covered event, unsuccessful verdict | MISMATCH kept, `covered: true` | "Mismatch" / "Pending anchor" badges, never "Not yet verified" |
| 8 | Completed run, then UNAVAILABLE attempt | UNAVAILABLE, attempt time and status separate, results keep the run time | callout shows attempt and completed run; "Last completed run: Verified"; Home and auditor show both |
| 9 | Completed run, then FAILED attempt | as 8 with `lastAttemptStatus: FAILED` | "ended failed"; Home "(failed)" |
| 10 | Multiple completed runs | latest selected; older verdicts never fill gaps | — |
| 11 | Stale completed results | STALE; results and times retained | "Last run (stale): Verified" with run time |
| 12 | Fresh completed results | FRESH | "Verified" without prefix |
| 13 | Mixed LIVE and RECORDED | 4 recorded + 2 live listed with own class | "Indexed tenders"; 4 recorded + 1 live rows; demo recorded-only |
| 14 | 320 px, long STALE / UNAVAILABLE labels | — | no overflow on `/auditor`, `/auditor/tenders`, tender evidence, back navigation; all five long badges visible (FRESH, STALE, UNAVAILABLE) |

The isolated-DB test made **26 checks**; both temporary schemas were dropped every run (0 `ts_test_*` schemas remain). Component tests: 13 (`tender.test.ts`); unit tests: 4 new (`status.test.ts`).

#### 21.21.6 Regression evidence against the previous behaviour

**Method:**
1. The 7 changed source files were backed up (SHA-256 verified).
2. The HEAD versions were put in place temporarily and rebuilt.
3. The **final** new spec was run against that build: **37 failed, 5 passed**.
4. The corrected files were restored (7 / 7 hashes verified) and rebuilt.

**What passed on the previous build:**
- the three FRESH F1 controls (FRESH did not overflow);
- F1 STALE and UNAVAILABLE in the `mobile` (touch-emulation) project only.

**F1 STALE and UNAVAILABLE failed in the `desktop` and `narrow` projects:** `/auditor` horizontal-overflow assertion, `Expected: true, Received: false`.

**Other failures on the previous build:**
- F2: "7 verified7 events · Freshness: Fresh" lacked the coverage wording, and "No events" appeared.
- F3: no "Indexed tenders" heading.
- F4: no "Contract lifecycle" list; "Recorded" labels.
- F5: placeholder "Unavailable" badges and the run time on uncovered events; no attempt row; no completed-run label for no-run states.

**On the corrected build:** 42 / 42.

#### 21.21.7 Final validation (corrected implementation, default freshness)

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | pass |
| `pnpm typecheck` | pass |
| `pnpm lint` | pass. The first run flagged only an unused-variable pattern and a stale directive in the new test files, both corrected and rerun. |
| `pnpm test` | pass: shared 23, api 17, cardano 146 (including the LIVE and plan-pin regression tests), coordinator 81 (including the registration-pin, registration and anchor-plan fixture tests), **web 218 passed, 3 skipped** |
| `pnpm build` | pass, with the existing Vite warning that some chunks exceed 500 kB (unchanged) |
| `pnpm db:check` | pass (read-only connectivity and schema check) |
| `pnpm test:integration` | pass: compiled API (health 200 / 503, redacted logs, SIGTERM); public index (idempotent import, 5 endpoints, privacy scan, fail-closed inputs, RECORDED → FRESH → UNAVAILABLE); verification coverage (26 checks) |
| `pnpm test:e2e` | **102 / 102** (60 existing + 42 new), 0 skipped |
| Offline `audit-sources-tests.mjs` | 10 / 10 (network blocked inside the test) |
| `git diff --check` | clean |

**Skipped and not executed:**
- **Web skips (3, pre-existing and unchanged):** `proving.integration.test.ts` (2; genuine local proving, needs the proof server and toolchain) and `publication.live.test.ts` (1; live Preview read).
- **Not executed:** the cache-dependent sections of `audit-source-tests.mjs` remain unexecuted (§21.5) and are not claimed.
- **Accessibility:** no dedicated accessibility tool (for example axe) exists in the project. The established checks are role- and name-based Playwright assertions, which the new tests extend: the named "Contract lifecycle" list, the "Indexed tenders" heading and caption, and the alert role for unavailable verification. Text labels never rely on colour alone.

#### 21.21.8 Browser validation and screenshots

**Build:** the default build, submission-disabled. Grants are disabled: the build inlines an empty Vite env object (now minified as `QC={}`, previously `YC={}`), so `grantsEnabledInBuild()` is false.

**Real accepted index (read-only API; 29 / 29 scripted checks):**
- **Home:** "Verified at last completed run 37 of 37", last completed 10 Dec 2026, 22:32 UTC, no failed-attempt row; 4 recorded + 1 live.
- **Auditor:**
  - "Indexed tenders" (no "Recorded tenders" heading);
  - 4 Recorded demonstration + 1 Live rows;
  - "All 37 events covered by the last completed run";
  - last completed run and last attempt both 22:32 UTC (cached / completed);
  - no "No events".
- **M06-B3:** stepper 5 × "Completed" under "Contract lifecycle", with the Live badge; 4 VERIFIED events, each "Result of the run completed 10 Dec 2026, 22:32 UTC"; no uncovered events; browser digests 4 of 4 match.
- **Recorded primary:** stepper "Completed" with the Recorded demonstration badge.
- **Portals:** buyer read-only; supplier "Public submission is not authorized for this tender"; live demonstration page submission-disabled; guided demo options exactly primary, capacity, empty, withheld.
- **320 px:** no overflow on `/`, `/auditor`, `/auditor/tenders` and the M06-B3 page. The index was FRESH at the time; the stale and unavailable states are covered by the fixtures.

**Fixture states (mocked API, clearly simulated):**
- 320 px STALE and UNAVAILABLE `/auditor`: no overflow;
- uncovered event: "Not yet verified" without the run time;
- FAILED latest attempt after a completed run: attempt and completed run shown separately on the evidence tab and Home.

**Screenshots** in `tmp/m06/screenshots/` (git-ignored, mode 0600, fresh browser context with no storage or wallet, public data only). Fixture images carry a visible "FIXTURE DATA — simulated state …, not an observed network condition" banner and `FIXTURE` in the name.
- **Real index:**
  - `step7a-overview-real.jpg`
  - `step7a-auditor-overview-real.jpg`
  - `step7a-m06b3-detail-real.jpg`
  - `step7a-buyer-real.jpg`
  - `step7a-supplier-real.jpg`
  - `step7a-guided-demo-real.jpg`
- **Fixtures:**
  - `step7a-FIXTURE-320px-stale-auditor.jpg`
  - `step7a-FIXTURE-320px-unavailable-auditor.jpg`
  - `step7a-FIXTURE-uncovered-event.jpg`
  - `step7a-FIXTURE-failed-attempt-evidence.jpg`
  - `step7a-FIXTURE-failed-attempt-home.jpg`

**Preservation (end of Step 7A):**
- **Index:** 295 rows byte-identical to the baseline; table fingerprints identical; cursor 478318; WorkerLock 0; all 4 runs (3 COMPLETED + 1 UNAVAILABLE) unchanged; 0 leftover `ts_test_*` schemas.
- **Journal and wallet:** 37 journal records unchanged; the wallet directory (244 originals + 4 Step 6 journal files + 4 vault files) unchanged; no new coordinator record, attempt or lock.
- **Evidence and artifacts:** 18 / 18 evidence files; the reviewed plan, Step 3 report, both restore-tested backups, both auditor reports and the verified block cache (2,147) unchanged.
- **Runtime:** no transaction, signing, wallet access or `verify:refresh`; no server or operator left running.

**Remaining limitations (all retained):**
- EX-01, EX-02.
- The unexplained Preview HTTP 403 and the Preview transport outage (not known to be resolved).
- The Midnight (tDUST) fee discrepancy; the unexecuted cache-dependent tests.
- The single Cardano provider and address-history discovery boundaries; the verified-cache validation boundary; the durable local-journal trust assumption.
- The Step 6 external stop-guard limitation (operational only).
- The existing build-size warning; the 3 pre-existing skipped web tests.
- The index's last completed run becomes STALE after 2026-12-11 22:32Z. The UI now handles that state at 320 px, and no new refresh is authorized.

**The five frontend defects of §21.20.1 are resolved locally;** their deterministic regression tests pass. They were accepted on 2026-12-11 and committed in Step 8A (§21.22).

#### 21.21.9 Proposed Step 8 release procedure (not executed; each step needs approval)

1. **Branch review.** Review `origin/develop...HEAD` (9 commits, 115 files, about +15,200 / −400 lines) plus the uncommitted Step 6–7A changes:
   - code review of the whole branch, with a security pass on the wallet submission, grant, anchoring and pin paths;
   - confirm docs and evidence match the code;
   - confirm every disclosure is present.
2. **Exclusion checks before staging:**
   - `git ls-files` and the staged diff contain no `tmp/`, `wallets/`, `.env`, `*.dump`, `*.cbor`, generated contract output or screenshots;
   - secret-pattern scan of the staged diff (mnemonic, `xsk` / `skey`, signing keys, database URLs with passwords, API keys);
   - no secret in any `VITE_` variable;
   - default build has grants disabled;
   - the verifier keys and evidence files are the 18 pinned files.
3. **Proposed commits** on `feature/m06-live-integration`, with no history rewrite:
   - (a) `fix: correct verification coverage, timestamps and auditor presentation (M06-C Step 7A)`: the shared, API and web sources, tests and `package.json`;
   - (b) `docs: record M06-C Steps 6–7A anchoring, verification and pre-release corrections`: the 5 docs.
4. **Push and CI:** push the branch and require the full CI workflow to pass on the new head: install, typecheck, lint, test, build, db:check, test:integration including the new coverage test, and e2e.
5. **PR** `feature/m06-live-integration` → `develop`.
   - **Description:** M06 scope (A, B1–B3, C1–C7A), the trust model, evidence index (§19–§21), test results and limitations.
   - **Acceptance checklist:**
     - CI green;
     - no secrets or generated artifacts;
     - grants disabled by default;
     - 37 / 37 dual-chain verification evidence referenced;
     - EX-01 / EX-02 and every limitation disclosed;
     - no mainnet or paid resources;
     - docs updated;
     - owner approval.
6. **Merge into develop** through the PR after approval, with a merge commit (no squash or force push). Then fast-forward local `develop` and confirm develop CI.
7. **Release and submission (separate approval).** After develop is validated:
   - a PR `develop` → `main`, with CI;
   - optionally an annotated tag for the competition submission;
   - the submission package links the public evidence (contract addresses, Cardano Preprod transactions, the M06_EVIDENCE sections) and states the competition-MVP limits: test networks only, no security certification, single-provider observation, and no offline proof verification (EX-01).

### 21.22 Step 7A accepted; Step 8A final review, commits and PR into develop (2026-12-11)

**Decision:** the architect **formally accepted Step 7A** (§21.21). The accepted evidence:
- the regression comparison: 37 failures against the previous implementation, 42 / 42 after the correction;
- 485 passing unit tests, 102 / 102 E2E;
- the isolated-database checks and the preservation results.

**Step 8A only** was approved:
- a final engineering, security and reproducibility review of the whole branch against `develop`;
- two reviewed commits;
- a fast-forward push of `feature/m06-live-integration`; feature-branch CI;
- creating the PR into `develop`; observing PR CI.

Not authorized: **Step 8B** (merge), **Step 8C** (competition release into `main`), and also:
- blockchain transactions, signing, `verify:refresh` or provider scans;
- active-database mutations; new dependencies, contracts or features; unapproved corrections;
- grant activation; private evidence export; history rewrite or force-push; auto-merge; changes to `develop` or `main`.

**What TenderShield is.** TenderShield is a **competition MVP operating on test networks** (Midnight Preview, Cardano Preprod):
- **Midnight is authoritative** for procurement decisions (contract state and finalized transactions).
- **Cardano Preprod anchors** deterministic audit-evidence digests.
- The application performs **dual-chain evidence verification**: each audit event rebuilt from finalized Midnight evidence must match a sufficiently deep Cardano anchor.

What it is not:
- Cardano does **not** verify Midnight zero-knowledge proofs.
- The anchoring is **not** a trustless bridge.
- TenderShield is **not** a production-certified procurement system.
- No mainnet transaction and no procurement payment was executed at any point.

#### 21.22.1 Confirmed baseline (before Step 8A work)

- **Repository and branch:** CoinCeylon/TenderShield, `feature/m06-live-integration`.
- **Commits:** local and remote HEAD `1b107b2bbaf149297d15f5037a212a2f46aafafb`; develop `f85278eb1d17fe0c762137c8d0943eddda4dc5c4`; main `2066563afefddb33a202f3ebbe144e8f41ae689f`; CI 48631713000 success on HEAD.
- **Working tree:** exactly 14 modified files and 3 new test files; nothing staged.
- **Runtime:** no operator process, server or worker lock; demonstration grants disabled.
- **Active index:** 295 rows, byte-identical to the accepted baseline (full row dump and table fingerprints).
  - 5 tenders, 68 contract actions, 37 audit events, 38 Cardano anchors.
  - 4 verification runs (recorded and live COMPLETED, `cached-4656ebc7…` UNAVAILABLE, `cached-13d9f7a0…` COMPLETED 37 / 37).
  - 103 event verifications, 37 coordination records, cursor 478318.
- **Artifact fingerprints captured before any work:**
  - the 37 journal records and the 252-file wallet directory;
  - 18 / 18 evidence files;
  - the reviewed plan `968a482f…`, the registration report `23b7d5e6…`, the backups `ab1b6d63…` and `a3de5e40…`;
  - the auditor reports `d3351635…` and `bcb8956b…`;
  - the 2,147-file block cache.

#### 21.22.2 Full-branch engineering review

**Scope:** `origin/develop...HEAD` (9 commits, 115 files, about +15,200 / −400 lines) plus the uncommitted Step 7A changes. Areas reviewed:
- the browser wallet connector and Midnight procurement runner;
- local proving and the artifact manifest;
- the encrypted vault (identity and bid openings), import and export;
- the transaction journal and state machine; signed-intent integrity;
- the owner demonstration grant; the default submission-disabled build;
- contract and source binding; registration-report and anchor-plan pinning;
- LIVE Cardano fee exposure, coordinator locking, idempotency and recovery;
- verified-cache integrity; Cardano metadata verification;
- database import and synchronization; verification coverage and timestamps;
- shared response schemas; browser digest recomputation;
- recorded and LIVE classification; responsive UI; tests and CI configuration.

The security-critical modules (M06-A, M06-B1, C1–C7A) were each reviewed and accepted when introduced. This pass rechecked their invariants against the final code; it did not repeat every earlier line-by-line review.

| # | Finding | Class |
| --- | --- | --- |
| R1 | **Clean-checkout reproducibility of the five-tender, 37 / 37 demonstration is incomplete** (§21.22.4). | **Release blocker** (not a code defect) |
| R2 | `evidence:import --snapshot <file>` imports any snapshot with evidence class RECORDED_DEMONSTRATION. Importing the tracked M06-B3 registration report this way would misclassify the LIVE tender. It is an operator-only path, never used for M06-B3; the supported LIVE path is `index:register --apply --expect … --expect-sha256 …`. | Low; documented, not fixed (not authorized) |
| R3 | The active index's last completed run (2026-12-10 22:32Z) becomes STALE after 2026-12-11 22:32Z. Step 7A makes the stale presentation correct at every width; no refresh is authorized. | Documented limitation |
| R4 | The 26 dependency advisories are unchanged (see the dependency review below). | Documented limitation |

No critical, high or medium correctness or security defect was found. No code was changed during Step 8A.

**Dependency review against develop:**
- **Direct additions** (apps/web, all exact pins, all in the lockfile):
  - `@midnight-ntwrk/compact-runtime` 0.21.0
  - `@midnightntwrk/dapp-connector-api` 4.1.0
  - `@midnightntwrk/ledger-v9` 1.0.2
  - `vite-plugin-wasm` 3.6.0
- **Root:** `index:register` script only.
- **Advisories:** `pnpm audit` on 2026-12-11 reports exactly the **26 advisories** assessed in §11 (8 high, 15 moderate, 3 low, 0 critical; identical advisory IDs, all transitive through Cardano/Prisma/Midnight operator tooling). The documented reachability assessment stays accurate: a search of the final production bundle found none of the affected packages (see §21.22.6).

**Step 7A re-review:**
- **F1 (320 px):** the correction is confined to badges inside `table.data` cells. There is no global `overflow-x` and no hidden content; the full label text is asserted visible. The deterministic STALE and UNAVAILABLE tests fail on the previous build (desktop and narrow) and pass now.
- **Uncovered events:** an uncovered event cannot appear verified. The UI shows "Not yet verified" whenever `covered === false`, whatever the placeholder verdict. It never shows that run's time; the API gives it the tender's index observation.
- **Covered events:** a covered event with an unsuccessful verdict keeps its verdict (isolated-DB MISMATCH case; E2E Mismatch and Pending anchor).
- **Runs and freshness:**
  - the latest attempt and the latest completed run are reported separately (API `lastAttemptAt` / `lastAttemptStatus` against `lastSuccessfulAt`; UI callout, Home and auditor rows);
  - stale results carry the "Last run (stale):" prefix and unavailable results "Last completed run:";
  - default thresholds are unchanged.
- **`covered` field:** optional, so the historical `docs/api-examples` captures still validate.
  - A missing `covered` falls back to the response's own verdict and never manufactures success: pre-field responses gave uncovered events the placeholder verdict UNAVAILABLE.
  - The API and the web use the same strict `tenderVerificationSchema`: the API parses before sending, the web after receipt.
- **Integration and cleanup:** the new integration test runs through `pnpm test:integration` (root `package.json`) and drops both isolated schemas.
- **Provenance:** recorded and LIVE provenance stays visible per tender; the guided demo is restricted to the four recorded scenarios.

#### 21.22.3 Security and repository exclusion review

- **Files added in the 9 branch commits and in the final tracked tree:** none match `tmp/`, `temp/`, `wallets/`, `secrets/`, `private-state/`, `.env*` (except `.env.example`), `*.dump`, `*.cbor`, `*.skey`, `*.mnemonic`, `*.seed`, `*.pem`, `*.key`, databases, logs, screenshots, journals or block caches. All are covered by `.gitignore`.
- **Secret-pattern scan** (branch diff plus the Step 7A changes; values never printed):
  - **No matches:** Cardano extended or signing keys, CBOR key envelopes, private-key blocks, 24-word phrases, credentialed database URLs, API-key, password or token assignments, cloud and GitHub tokens.
  - **One hit:** the pattern `mainnet…` matched only the test placeholder `mn_addr1mainnetaddr…`, a deliberately rejected wrong-network address in `wallet.test.ts`.
- **Exact-value screen:** the 40 secret values and prefixes extracted locally were checked against the full tracked tree and the branch diff, with **0 matches**. The sources were the wallet signing-key and mnemonic fields, the signed-CBOR prefixes of the 4 vault files and the anchor store, and credential-like `.env` values.
- **Intentionally tracked public material (reviewed individually):**
  - the 8 Midnight **verifier keys** (`apps/web/src/contract/verifier-keys/*.verifier`; verifier keys are public by design);
  - the generated public contract module (`apps/web/src/contract/procurement/index.js`, `.d.ts`, `.map`);
  - the artifact trust root (`artifact-manifest.json`: compiler 0.36.1, digests and sizes; prover keys and ZKIR are **not** tracked and are staged for hosting by `scripts/m06-artifacts.mjs`);
  - the public test fixtures `m02-balanced-transactions.json` (unsigned, balanced Preview transactions; no keys) and `procurement-golden-vectors.json`;
  - the public evidence files: `m06-live-sources.json`, `m06b3-lifecycle.json`, `m06b3-verification.json`, the M06-B3 anchor-plan fixture (`968a482f…`, public digests and payloads) and the registration-report fixture (`23b7d5e6…`, public index snapshot).

  None contains a wallet secret, bid amount, opening nonce or identity secret.
- **`VITE_` variables** (all public by design): `VITE_API_URL`, `VITE_MIDNIGHT_INDEXER`, `VITE_MIDNIGHT_RPC`, `VITE_ZK_ARTIFACT_BASE` (public URLs) and `VITE_TENDERSHIELD_SUBMISSION_GRANTS` (a public build flag). `.env.example` defines only `VITE_API_URL` (empty); no credential is read through a `VITE_` variable.
- **Grants disabled (behavioural check):** the default production build (`pnpm build`, no grant variable) was served locally with the API mocked unavailable. A forged, structurally complete grant (synthetic values) was placed in browser storage.
  - `/demonstration` still rendered "Submission is disabled in this build." with the full grants-disabled statement.
  - `/supplier` had no enabled submit or sign control and stated that submission is not authorized.
  - The decision path is `checkGrant`, which returns GRANTS_DISABLED before any other check when the build flag is absent (unit-tested in `grant.test.ts`).
  - The check does not rely on a minified variable name.
- **History rewrite:** none; no force-push.

#### 21.22.4 Clean-checkout reproducibility and competition handoff

**Requirements for a fresh checkout:**
- **Toolchain:** Node 22.23.5 (`.nvmrc`), pnpm 10.34.9; Docker with Compose (PostgreSQL via `infrastructure/compose.yaml`).
- **Setup:** `pnpm env:init` writes a local `.env` from `.env.example`; then `pnpm db:up && pnpm index:setup` (migrate and import).
- **Read-only portal and auditor:** no Compact compiler, proof server or wallet is needed. The verifier keys and contract module are tracked.
- **Browser submission:** needs extra components, and is in any case disabled by default.
  - Proving artifacts require the Compact compiler 0.36.1 output (ignored `packages/contracts/midnight/generated/`), verified and staged with `scripts/m06-artifacts.mjs verify|stage`, plus a local proof server (`proof-server` 9.0.2 as documented in M06).
  - A Lace wallet on Midnight Preview with tDUST, and an owner-built grant-enabled bundle.
- **Network-dependent operations:** `index:register`, `index:sync`, `verify:refresh`, `evidence:snapshot`, the lifecycle verifier and the M03 auditor all read Midnight Preview and Cardano Preprod (Koios) public providers. None needs a funded wallet; each is an owner-authorized operator action.

| Target | Fresh checkout, **no network** | Fresh checkout **with public network access** (no wallet, no funds) | Missing from the repository |
| --- | --- | --- | --- |
| **A.** 4 recorded tenders, 33 procurement audit events, their Cardano anchors and the recorded verification snapshot | **Yes.** `pnpm index:setup` imports the tracked `recorded-snapshot.v1.json` (4 tenders, 34 anchor observations, recorded verification results). The coordination journal is local-only and skipped when absent; CI and the integration tests import the same snapshot. Shown as the historical RECORDED snapshot of 2026-12-08, not as new verification. | Yes (plus optional fresh verification) | Coordination records: the M03 journal is private and ignored (operational metadata only; verification does not depend on it) |
| **B.** M06-B3: 8 finalized Midnight actions, 4 audit events, 4 Cardano anchors, successful verification | **No.** No supported offline import exists for a LIVE tender (R2). | **Yes, as newly obtained evidence:**<br>1. `pnpm index:register --apply --expect packages/blockchain/coordinator/test-fixtures/m06b3-step3-registration-report.json --expect-sha256 <accepted SHA-256>` (full hash `23b7d5e6b99ab5a7b4d2ff8be00de68e3e7387f6e9423ed0337b5886c15e65b9`; fresh Midnight collection must match the tracked accepted report);<br>2. `pnpm index:sync` (observes the 4 public Preprod anchors);<br>3. `pnpm verify:refresh` (new verification).<br>Without the local verified block cache the Midnight scan is a large provider scan, and it depends on provider availability (EX-02, Preview outage). | The historical 2026-12-10 verification results; the 4 Step 6 coordination records (journal, private) |
| **C.** The 37 / 37 verification view | **No.** | Only as a **new** verification at the time it is run, if both providers are available and nothing changed on chain. It is not the historical 2026-12-10 22:32Z result. | The historical run `cached-13d9f7a0…` and its 37 results exist **only in the active local PostgreSQL database** (not in a tracked file or a backup; the pre-Step 7 dump predates it). It is described textually in §21.20, and its inputs are public (tracked evidence and the public Midnight and Cardano transactions). |

**Release blocker RB-1.** A clean checkout cannot reproduce the five-tender demonstration, or the historical 37 / 37 verification view, without network access and new operator runs. The historical verified state of the fifth tender depends on local-only state. Consequences:
- The PR may be prepared.
- **No merge or competition-release readiness claim is made until RB-1 is resolved or explicitly accepted.**

**Smallest safe resolutions (for the architect's decision; none implemented):**
1. **Documentation only** (no code or evidence change). Adopt the network-dependent reconstruction above as the supported procedure. State that a reconstruction yields **newly obtained** verification, and that the historical 37 / 37 result is evidenced by this document, the tracked public evidence and the public transactions. Optionally, accept that the competition demonstration is served from the owner-operated index.
2. **Historical public snapshot as documentation.** Capture the read-only public API responses for the M06-B3 tender, events and verification (and the audit summary) from the accepted local index. Label them "historical verification snapshot, 2026-12-10 22:32Z" under `docs/api-examples/`, in the same sanitized form as the existing captures, which are public data only.
   - This makes the historical result inspectable from a fresh checkout without a database.
   - It does not make the portal itself display it offline.
   - It needs approval as a new tracked artifact.
3. **Offline LIVE-snapshot import.** Requires a new import path that preserves LIVE classification and historical runs. That is a new feature, **not proposed for the competition MVP**.

#### 21.22.5 Final local validation (Step 8A source, default freshness, no refresh)

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | pass (no lockfile change) |
| `pnpm typecheck` / `pnpm lint` | pass / pass |
| `pnpm test` | pass: shared 23, api 17, cardano 146 (LIVE, plan-pin and fee-exposure regression tests), coordinator 81 (registration-pin, registration, anchor-plan fixture), web 218 + **3 skipped**; **485 passing** |
| `pnpm build` | pass; the existing Vite warning that some chunks exceed 500 kB remains |
| `pnpm db:check` | pass (read-only) |
| `pnpm test:integration` | pass: API, public index and **verification coverage 26 / 26** (two isolated `ts_test_*` schemas, dropped) |
| `pnpm test:e2e` | **102 / 102** (including the 42-case Step 7A suite), 0 skipped |
| Offline `audit-sources-tests.mjs` | **10 / 10** (fixture-based, no network) |
| `git diff --check` | clean. The first run flagged one whitespace-only line in this section, which was fixed and rechecked. |
| Production bundle advisory check | none of `undici`, `@fastify/busboy`, `ip-address`, `@effect/platform` or `effect` Schema code found in `apps/web/dist/assets` |

**Skipped:** the 3 pre-existing web tests (2 genuine-proving integration tests needing the proof server; 1 live Preview read).

**Not executed:** the cache-dependent `audit-source-tests.mjs` sections, and every network-dependent operation (`verify:refresh`, `index:sync`, registration, lifecycle and auditor scans), none of which was authorized.

**Accessibility:** role- and name-based Playwright assertions only; no accessibility certification is claimed.

#### 21.22.6 Preservation and screenshots

**Preservation (after validation and before staging):**
- **Index:** 295 rows byte-identical to the Step 8A baseline; table fingerprints identical; cursor 478318; 4 verification runs (including the UNAVAILABLE run), 37 coordination records, 0 worker locks; 0 leftover `ts_test_*` schemas.
- **Journal and wallet:** 37 journal records and the 252-file wallet directory (including the 4 vault files) unchanged.
- **Evidence and artifacts:** 18 / 18 evidence files; the reviewed plan, registration report, both restore-tested backups and both auditor reports unchanged; the 2,147-file block cache unchanged by content hash.
- **Runtime:** no transaction, signing, wallet access, verification run, coordination attempt or lock; no server or operator left running.

**Screenshots:** the Step 7A inventory (§21.21.8) is unchanged:
- 6 real-index images;
- 5 images labelled `FIXTURE` (simulated states, not observed network conditions);
- all in the ignored `tmp/m06/screenshots/`, mode 0600, not committed.

#### 21.22.7 Step 8A status, remaining limitations and proposed Steps 8B and 8C

**Step 8A status.** This section is committed in the second Step 8A commit, before the push. The commit hashes, the feature-branch and PR CI runs and the PR number therefore appear in the PR and in the Step 8A completion report, not here.

**Remaining limitations (all retained):**
- EX-01, EX-02.
- The unexplained Preview HTTP 403 and the Preview transport outage (not known to be resolved).
- The Midnight (tDUST) fee discrepancy; the unexecuted cache-dependent tests.
- The 3 skipped frontend tests (2 proving integration, 1 live Preview read); the existing build-size warning.
- The single Cardano provider and address-history discovery boundaries; the verified-cache validation boundary; the local durable-journal trust assumption.
- The Step 6 external stop-guard limitation.
- The STALE transition of the local index after 2026-12-11 22:32Z (R3); the 26 tooling advisories (R4).
- Role- and name-based accessibility checks only; **no accessibility certification**.
- Release blocker RB-1.

**Proposed Step 8B (merge into develop; separate approval):**
1. Confirm that RB-1 is resolved or explicitly accepted by the architect and owner.
2. Re-confirm the PR head equals the reviewed head, the PR CI is green on it and the branch has no new commits.
3. Confirm `develop` has not moved (or rerun CI after updating the PR through a normal merge of `develop`, without a rebase).
4. Merge through the GitHub PR with a **merge commit** (no squash, no rebase, no force-push, no auto-merge).
5. Confirm develop CI succeeds on the merge commit; then fast-forward local `develop` only.
6. Record the merge hash and CI run in STATUS and HANDOFF (a separately authorized documentation change).

**Proposed Step 8C (competition release into main; separate approval):**
1. After develop CI is green, open a PR from `develop` into `main`.
2. Review that its diff equals the accepted M06 content; require CI on the PR head; merge with a merge commit after owner approval.
3. Optionally create an annotated release tag on the `main` merge commit (owner approval).
4. Prepare the competition submission from tracked public material only:
   - the public evidence references (contract addresses, Midnight Preview and Cardano Preprod transaction IDs, M06_EVIDENCE §19–§22);
   - the RB-1 resolution;
   - the stated MVP limits: test networks only; no mainnet, payment or security certification; Midnight authoritative; Cardano anchors digests; no trustless bridge; EX-01 and EX-02.
5. No deployment, paid resource or new transaction is part of 8C unless separately authorized.

### 21.23 Step 8A accepted; Step 8A-RB1 reproducibility packaging (2026-12-11)

**Decision:** the architect accepted Step 8A.
- **PR status:** [PR #8](https://github.com/CoinCeylon/TenderShield/pull/8) stays unmerged; Step 8B is not authorized until RB-1 is resolved.
- **Approved for RB-1:** Option 1 (documented wallet-free network reconstruction) and Option 2 (sanitized, explicitly historical public evidence captures).
- **Rejected:** Option 3 (a new offline LIVE import).
- **Not authorized:** live provider scans, `verify:refresh`, blockchain or wallet operations, active-database mutation, new dependencies or features, merge, and changes to `develop` or `main`.

#### 21.23.1 Baseline and previous PR CI

- **Git:** HEAD and remote `f526627b9f78002b36fb2c020c2119f4b50d17eb`; PR #8 open and unmerged; develop `f85278eb…`, main `2066563a…`; working tree clean; grants disabled.
- **CI:** PR-specific CI run **48741376676** (pull_request, head `f526627`) completed **success**, including integration and E2E.
- **Index:** the active index was byte-identical to the 295-row baseline.

#### 21.23.2 What a clean checkout needs (from the implementation)

- **Recorded scenarios (offline).** `pnpm index:setup` runs `db:migrate` and then `evidence:import`, which imports the tracked `recorded-snapshot.v1.json`. The private coordination journal is skipped automatically when absent.
- **The generated contract.** The Midnight collector (`audit-source.mjs`) statically imports `packages/contracts/midnight/generated/procurement/contract/index.js` (ignored) and reads its verifier keys. `index:register`, `index:sync` and `verify:refresh` therefore need the Compact 0.36.1 procurement compile:
  - `node scripts/m01-compile.mjs` (compiler download, macOS ARM64, checksum-pinned);
  - `node scripts/m02-compile.mjs procurement`;
  - `node scripts/m06-artifacts.mjs verify` (byte-for-byte check against the tracked manifest).

  No scripted compiler install exists for other platforms (documented limitation).
- **`index:sync` is not required.** It only re-checks indexed Midnight actions, refreshes observations and re-collects tenders with new actions. It imports neither Cardano anchors nor journal records, and cannot reconstruct the journal.
- **How anchors reach a fresh index.** `verify:refresh` discovers the Cardano anchors through Koios address history and creates `CardanoAnchor` rows during verification (`src/verification.ts`). This is how the four M06-B3 anchors enter a fresh index.
- **Coordination records.** They come only from the private journal. A clean reconstruction has none, and verification does not depend on them.
- **Supported LIVE registration.** The supported path for M06-B3 is the pinned `index:register --apply` against the tracked report fixture `packages/blockchain/coordinator/test-fixtures/m06b3-step3-registration-report.json` (SHA-256 `23b7d5e6…65b9`, identical to the accepted report). `evidence:import --snapshot` would misclassify the tender as RECORDED (R2).
- **Wallet-free.** No funded wallet, signing key, recovery phrase, supplier secret, bid-opening material, browser vault or journal is required. **The wallet-free reconstruction is supported**, subject to the compiler requirement above and provider availability.

#### 21.23.3 Clean-checkout assessment (performed; no network reconstruction)

**Setup:**
- A fresh `git clone` of `feature/m06-live-integration` at `f526627` into a scratch directory, without `tmp/`, `wallets/`, `.env` or `generated/`. The new guide and evidence files were copied in.
- A separate Compose project `tendershield-rb1` on port 55433 with its own random `.env`, and the API on port 4100.
- `fetch` and `WebSocket` were replaced by a refusing stub for the registration and sync attempts. The active database, wallet directory and ignored local files were not used.

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile`, `pnpm env:init`, `docker compose -p tendershield-rb1 … up --wait`, `pnpm index:setup`, `pnpm build` | all exit 0. The journal was skipped ("no local M03 journal"). |
| Resulting isolated index | 4 tenders (all RECORDED_DEMONSTRATION), 60 actions, 33 events, 34 anchors, 1 recorded run with 33 verifications, 0 coordination records |
| API (`/api/tenders`, `/api/audit/summary`) | 4 tenders with freshness RECORDED; 33 VERIFIED, 33 events, 34 anchors |
| Evidence package | `shasum -a 256 -c SHA256SUMS` OK (9 files); digest recomputation 4 / 4 match; all 5 captures validate against the shared schemas |
| `node scripts/m06-artifacts.mjs verify` without a compile | exit 1: "Missing local compile output; run the M02 compile first" (expected; documents the compiler requirement) |
| Pinned `index:register … --apply --expect <tracked fixture> --expect-sha256 23b7d5e6…` without a compile | exit 2, refused at module loading (`generated/procurement/contract/index.js` not found); no provider request reached the stub; nothing imported |
| `index:sync` without a compile | exit 1 at module loading; no provider request |
| Pin path (offline, compiled coordinator) | `pinArgumentProblems` returns none for the documented arguments. The tracked fixture parses as a pinned report (1 tender m06b3, 8 actions, 4 events); a wrong SHA-256 is refused with `PinnedReportError`. |
| Cleanup | Compose project removed with volumes (`down -v`), clone deleted, no API left running |

**Not performed (not authorized):**
- the compiler download and compile in the clone;
- registration with network access, `verify:refresh`, and any provider read.

**An end-to-end network reconstruction from a fresh checkout has therefore not been executed.**

**Proposed procedure for separate approval:**
- **Setup:** a fresh clone in a scratch directory with a separate Compose project and ports, as above.
- **Commands:** `node scripts/m01-compile.mjs && node scripts/m02-compile.mjs procurement && node scripts/m06-artifacts.mjs verify`, then the pinned `pnpm index:register … --apply …` and then `pnpm verify:refresh`, followed by a check of the 5 / 68 / 37 / 38 counts and the 37 / 37 result.
- **Network workload:**
  - one compiler download from GitHub;
  - a paced Midnight Preview scan of about 1,545 blocks for registration (about 8 minutes) and about 2,150 blocks for verification (about 11–12 minutes), at about 3 requests per second with the default pacing;
  - a handful of Koios address-history and transaction requests;
  - no wallet, no signing and no submission.
- **Isolation:** no access to the active database, wallet directory or `tmp/`. Afterwards, remove the scratch project with `down -v` and delete the clone.

#### 21.23.4 Historical public evidence package (`docs/evidence/m06b3/`)

**How it was captured:** read-only through the public API from the accepted active index (temporary API on port 4000, stopped afterwards), plus one read-only SELECT of the run history.
- Every API `data` object was validated with the shared strict schemas.
- Explicit allowlists were used for the run history (id, kind, status, sourceMode, startedAt, completedAt, result count, verdict counts; no provider reason text) and for the auditor report (public fields only).
- Each file records its own `capturedAt` (2026-12-11T15:5xZ).
- No verdict, observation time or freshness value was edited. Freshness is the API state at capture time (FRESH, within 24 h of the run) and is documented as such.

| File | SHA-256 |
| --- | --- |
| `api-tenders.json` | `4d4b6d09b82841a5767cb60f881153932f6f887e42aa72af7f9a745bff4c10dd` |
| `api-audit-summary.json` | `68597fa24814940bc0b1bfc03111e868221e6e1fd2a5cab7f4b86c3bec0e6cc6` |
| `api-m06b3-tender.json` | `4e3e48926d2cf69a7d59dbfde94f3688ba42b947d91cfe8c30f07208064516be` |
| `api-m06b3-events.json` | `5a7b84c81970b52612a3549c16aab60b4b672b04ab5e7b489d17ddc8f5a55896` |
| `api-m06b3-verification.json` | `ade8f5536faab81eb6d3f0fcb2dced726a965730d9654418d614f8c63cc092b2` |
| `verification-runs.json` | `a4bb55e591b2bb3516a01efec91fa8e5babb616421da7eeb6463f9967f4eba19` |
| `m03-auditor-report.json` | `88f358e765a571fa6bc02709c31e1a56815133f5811e25696ab240713faee1d9` |

`README.md`, `MANIFEST.json` (file list, sizes, hashes, sources, capture times, the historical run and the related tracked evidence with hashes) and `SHA256SUMS` complete the package. The lifecycle claims, the lifecycle verifier result (21 / 21), the registration report and the anchor plan are already tracked; they are referenced with hashes, not duplicated.

#### 21.23.5 Evidence consistency (17 / 17 checks pass)

The checks used the captures, the tracked evidence, the M03 `buildPayload` and the browser digest code (`apps/web/src/lib/digest.ts`).

**Tenders and actions:**
- 5 indexed tenders: 4 RECORDED_DEMONSTRATION, and M06-B3 the only LIVE tender.
- The 8 M06-B3 actions equal the accepted lifecycle evidence (transaction, height, order) and the registration report.
- The contract ends in phase 4, AWARDED; the winning amount is 1,650,000,000 cents (LKR 16,500,000.00).

**Events and anchors:**
- The 4 events equal the payloads rebuilt with M03 `buildPayload` from the registration report's source evidence (key, digest, payload). The first check compared against a field the report does not contain, because it stores source evidence rather than payloads; the check was corrected, not the data.
- The 4 digests and payloads equal the reviewed anchor plan `968a482f`.
- Browser digest recomputation matches 4 / 4.
- The 4 anchor transactions are exactly the accepted Step 6 transactions; each anchor's metadata digest equals its event digest.
- M06-B3 shows 4 VERIFIED, covered by the run completed 2026-12-10T22:32:47.639Z.

**Runs and auditor:**
- The historical run `cached-13d9f7a0…` holds 37 VERIFIED results.
- The summary reports 5 tenders, 37 events, 38 anchors and 37 VERIFIED at that run.
- The UNAVAILABLE attempt `cached-4656ebc7…` (0 results) is preserved among the 4 runs.
- The independent auditor reports 37 / 37 VERIFIED, with M06-B3 bound to the Step 6 transactions.

Nothing historical was unavailable and nothing was filled in.

#### 21.23.6 Privacy and exclusion review of the new files

- **Pattern scan:** no absolute or `tmp/` paths, wallet references, `.env` or credential terms, seeds, keys, nonces, openings, secrets, signed or CBOR bytes, journal or vault content, e-mail addresses or local hosts. The only match was the word "PostgreSQL" in the source descriptions.
- **Exact-value screen:** the 40 local secret values (wallet key and mnemonic fields, signed-CBOR prefixes, credential-like `.env` values) gave 0 matches.
- **Content:** only public testnet identifiers, digests, synthetic public identities and the already revealed synthetic bid amount.

#### 21.23.7 RB-1 status

**What is now resolved:**
- **Wallet-free reconstruction** is documented and its offline part was validated on a clean checkout.
- **The historical 37 / 37 result** is inspectable offline as sanitized, schema-validated, hash-manifested historical evidence.

**What remains open:**
- **Network reconstruction not executed.** The end-to-end network reconstruction (compile, pinned registration, new verification) has **not** been executed from a fresh checkout; it needs separate approval (§21.23.3).
- **Platform limitation.** The scripted compiler install is macOS ARM64 only.

**RB-1 is therefore not marked fully resolved;** the decision rests with the architect.

#### 21.23.8 Validation and preservation (Step 8A-RB1)

**Validation:**
- frozen-lockfile install, typecheck, lint, build and `db:check`: pass;
- unit tests: **485 passing** (shared 23, api 17, cardano 146, coordinator 81, web 218), plus the 3 disclosed skips;
- integration: pass, including verification coverage 26 / 26;
- **E2E 102 / 102**; offline audit-source tests 10 / 10;
- `git diff --check`: clean;
- evidence package: `SHA256SUMS` verified, digests recomputed 4 / 4, all captures schema-valid.

The thresholds are the defaults. There was no refresh and no provider read.

**Preservation:**
- the active index's 295 rows and table fingerprints are identical, and the 4 runs (including the UNAVAILABLE run) are preserved;
- the 37 journal records, the 252-file wallet directory, the 18 evidence files, the reviewed plan, the registration report, both backups, both auditor reports and the 2,147-file block cache are unchanged;
- there are 0 `ts_test_*` schemas and 0 worker locks;
- the temporary API and the isolated Compose project were removed.

### 21.24 Step 8A-RB1 accepted; Step 8A-RB1-NET wallet-free network reconstruction (2026-12-11)

**Decision:** the architect accepted Step 8A-RB1 and independently confirmed:
- CI 48820477563 and 48820482825 succeeded;
- PR #8 is open, mergeable and unmerged at `1d51af9`;
- develop is unchanged.

One complete wallet-free network reconstruction from an isolated fresh checkout was approved. Step 8B remains unauthorized.

**Result:** the reconstruction **succeeded on the first and only attempt**:
- 5 tenders, 68 actions, 37 events, 38 anchors;
- a **newly obtained 37 / 37 VERIFIED** run;
- the four M06-B3 events bound to the accepted Step 6 Cardano transactions (full hashes).

The original environment is byte-identical.

#### 21.24.1 Baseline and isolation

- **Original environment:**
  - `~/Developer/TenderShield` on `feature/m06-live-integration`; local and remote HEAD `1d51af94e002bfd342dea069d1de239f83400a2e`; working tree clean; develop and main unchanged.
  - Grants disabled; no operator process or lock.
  - Fingerprints captured: 295 rows and table fingerprints, 4 runs, 37 journal records, 252 wallet files, 18 evidence files, registration report, anchor plan, both backups, both auditor reports, 2,147-file cache, and the historical evidence package (9 files).
- **Fresh clone:** `git clone --branch feature/m06-live-integration https://github.com/CoinCeylon/TenderShield.git` into a scratch directory. HEAD `1d51af94e002…`, with no `tmp/`, `wallets/`, `.env` or `generated/`. Nothing was copied from the original repository: no `.env`, data, backups, `tmp/`, wallet, journal, vault, generated contract, cache or reports.
- **Isolated infrastructure:**
  - an independent `.env` from `pnpm env:init` (random credentials) with `PORT=4100`, `POSTGRES_PORT=55433` and CORS for `127.0.0.1:5273`;
  - Compose project `tendershield-rb1net`, started with `docker compose -p tendershield-rb1net --env-file .env -f infrastructure/compose.yaml up -d --wait`.

  `pnpm db:up` was not used because of the fixed project name. The resolved configuration and the actual connections confirmed the isolation:

  | | Isolated | Original (untouched) |
  | --- | --- | --- |
  | Container | `tendershield-rb1net-postgres-1` (`89dedaa9…`) | `tendershield-postgres-1` (`85f97ee2…`) |
  | Volume | `tendershield-rb1net_postgres_data` | `tendershield_postgres_data` |
  | Port | 127.0.0.1:55433 | 127.0.0.1:5433 |
  | Resolved `DATABASE_URL` | 127.0.0.1:55433 / `tendershield`; empty schema before setup | |

- **Web:** a separate frontend port, 5273. The API ran on 4100.

#### 21.24.2 Setup, compiler and initial state

- **Toolchain and setup:** Node v22.23.5 and pnpm 10.34.9. `pnpm install --frozen-lockfile` exited 0; `pnpm env:init` exited 0.
- **Initial import:** `pnpm index:setup` exited 0: migrations, then import of the tracked recorded snapshot; journal skipped ("no local M03 journal"). The **historical imported evidence** was:
  - 4 tenders (all RECORDED_DEMONSTRATION), 60 actions, 33 events, 34 anchors;
  - 1 recorded run (`recorded-ff894cf9…`, RECORDED) with 33 VERIFIED results;
  - 0 coordination records, 0 locks, no wallet material.
- **`node scripts/m01-compile.mjs`:** exit 0 in 60 s. The Compact archive was downloaded and checksum-verified; the compiler is **0.36.1 (7fa3a117c 2026-11-11)**.
- **`node scripts/m02-compile.mjs procurement`:** exit 0 in 12 s.
- **`node scripts/m06-artifacts.mjs verify`:** exit 0, `{"verified":true,"circuits":8,"manifestSha256":"a0edb75d…d6bd"}`. The generated contract module (`08a1acb4…34ea`) and the prover and verifier keys of the 8 circuits were produced in the clone and match the pinned manifest byte for byte. No key material or private secret was involved.

#### 21.24.3 Provider readiness (one round, 2026-12-11T16:35:44Z)

The round used the default endpoints and no credentials.
- **Midnight Preview node:** reachable, finalized head 497702.
- **Indexer:** reachable. The M06-B3 latest action is still the accepted award `20d8348c…73cc` at height 478318; the deployment `de3cfc8b…9a73` is discoverable.
- **Koios (Preprod):** reachable, tip 5517237. All four Step 6 anchors were found at heights 5513923, 5513926, 5513927 and 5513928, with label 65536 digests matching the reviewed plan.

#### 21.24.4 Pinned registration (executed once)

```
pnpm index:register --contract b16b5e1665643a3a47a24191a6bd522d386ba2a17ec4f068ce7436a1713f7612 --deploy-tx de3cfc8b2783dbe7d1d853fe173a1e37f7739eb6e012a1cd0ef15a06218c9a73 --scenario m06b3 --apply --expect packages/blockchain/coordinator/test-fixtures/m06b3-step3-registration-report.json --expect-sha256 23b7d5e6b99ab5a7b4d2ff8be00de68e3e7387f6e9423ed0337b5886c15e65b9
```

The command ran from 16:36:04 to 16:44:04Z and exited 0.
- **Collection:** a fresh paced scan of 476774–478318 (1,545 blocks fetched, 0 cache hits, 0 cache writes; finalized head 497706).
- **Verification:** `verified` m06b3 with 8 actions; terminal chain required.
- **Pin:** the tracked fixture with SHA `23b7d5e6…65b9`, `deterministicEvidence: identical`.
- **Import:** 1 tender created (LIVE), 8 actions and 4 events created, phase 4.

**Post-registration state:** 5 tenders (4 RECORDED_DEMONSTRATION + 1 LIVE), 68 actions, 37 events, 34 anchors, 1 run, 0 coordination records. `index:sync` and `evidence:import --snapshot` were not run.

#### 21.24.5 Fresh verification (executed once)

`pnpm verify:refresh` (default fresh path) ran from 16:44:04 to 16:57:04Z and exited 0.
- **Run:** `live-cdff17d8-167c-4976-a3f5-a809db414b55` (LIVE, fresh), started 2026-12-11T16:56:09.352Z, completed **2026-12-11T16:56:46.144Z**.
- **Midnight scan:** 2,147 blocks fetched, 0 cache hits, 2 groups; finalized height 497787. Cardano tip 5517285.
- **Result:**
  - counts `{"VERIFIED":37}`; anchor states verified 37, missing, pending, invalid, conflicting and unavailable all 0;
  - `chainsComplete: true`, `outcomesAgree: true`, `indexDrift: 0`, `unexpectedAnchors: 0`;
  - 0 DUPLICATE; 37 audit anchors bound to 37 distinct events (exactly one per event), plus the one known M01 feasibility anchor, for **38 anchor records**.

**M06-B3 bindings in the isolated index.** The key, digest and Cardano transaction were compared as full values with the tracked anchor plan and the historical evidence package; 4 / 4 are equal.

| Event | Cardano Preprod transaction | Block | Depth at the new run | Digest |
| --- | --- | --- | --- | --- |
| TENDER_CREATED | `7229c905069b501e82e53e7ad8ad1e3489b37646b97551904dfced712436b8c0` | 5513923 | 3362 | `b06a69ec…0682` |
| BID_COMMITTED | `85237c955733b63646d6f0b9bfba870098109d4719ab834cd82bc9bd12245a1f` | 5513926 | 3359 | `f9609c20…c2f2` |
| TENDER_CLOSED | `b54b12c0210f7a5e0ee97de503f79e488b4a253c16485a8bb8f1baa1de785115` | 5513927 | 3358 | `75b67913…5325` |
| TENDER_AWARDED | `ab605dba1bc07e21433e4ff433dd27594d4d1e9817159dcf0f0f823168cf3b02` | 5513928 | 3357 | `da5e6b8b…f30e` |

**Final isolated counts:** 5 tenders, 68 actions, 37 events, 38 anchors, 2 runs (recorded and the new LIVE run), 70 event verifications (33 + 37, all VERIFIED), 0 coordination records, 0 locks. Run IDs, times, depths and totals differ from the original index, as expected.

#### 21.24.6 API and browser validation (22 / 22)

**How it was served:**
- **Build:** the clone's default, submission-disabled build (`pnpm build`, no `VITE_` variable in its `.env`), served with `vite preview --port 5273`.
- **API:** the compiled API on 4100 against the isolated database.
- **Browser:** a clean Playwright context with no wallet. Because the app's `/api` proxy is fixed to port 4000, the test harness forwarded the page's `/api` requests to 4100; 23 requests were forwarded and the browser contacted no other host.

**Results:**
- **API:** health ok; 5 tenders, 37 events, 38 anchors (no unexpected or malformed, 1 M01 feasibility), 37 VERIFIED.
- **Run state:** the latest completed run is the new run (FRESH, attempt COMPLETED).
- **M06-B3 data:** LIVE, 8 actions, AWARDED, supplier `41b59ae1…4917`, 1,650,000,000 cents.
- **Pages:**
  - Home: 4 recorded + 1 live, "Verified at last completed run 37 of 37".
  - Auditor: "Indexed tenders", "All 37 events covered by the last completed run", 4 Recorded demonstration + 1 Live rows.
  - M06-B3: Awarded, Live badge, synthetic label; stepper 5 Completed; Midnight actions (8); Outcome tab LKR 16,500,000.00 (contract and browser reference agree).
- **Audit evidence:** 4 Verified; browser digest recomputation 4 of 4; all four Step 6 transactions shown; results tied to the new run (11 Dec 2026), not the historical 10 Dec run.
- **Portals:** buyer read-only; supplier "not authorized"; "Submission is disabled in this build."; guided demo limited to the 4 recorded scenarios.
- **Storage:** no wallet, vault or grant storage created.

The first run of the script passed 18 of 20 checks. Both failures were assertion errors, fixed before the 22 / 22 rerun:
- `anchors.unexpected` and `malformed` are arrays, not counts;
- the award amount is on the Outcome tab, not the overview tab.

**Screenshots** (ignored `tmp/m06/screenshots/`, mode 0600, each with a "NEW RECONSTRUCTION — fresh clone, isolated database, verification newly obtained 2026-12-11 (not the historical capture)" banner):
- `rb1net-overview.jpg`
- `rb1net-auditor-summary.jpg`
- `rb1net-m06b3-awarded.jpg`
- `rb1net-m06b3-anchor-bindings.jpg`

A sanitized report with public identifiers, counts and timings only is at `tmp/m06/rb1net-reconstruction-report.json` (ignored, 0600). The historical evidence package was not modified.

#### 21.24.7 What was not used, workload, cleanup and preservation

- **Not used:** no wallet, Lace, signing key, recovery phrase, supplier secret, bid opening, browser vault, journal, original cache, original `.env`, original generated contract or report. No transaction was submitted or signed on either chain.
- **Network workload (as authorized, no failures, no retries needed):**
  - one compiler download;
  - one readiness round (2 Midnight RPC or indexer reads, 1 transaction fetch, 1 Koios tip and 4 Koios transaction reads);
  - one registration collection (1,545 blocks);
  - one verification (2,147 blocks plus Koios address history).

  No 403, 429 or outage occurred. No lifecycle or auditor scan was run.
- **Cleanup:**
  - API and preview stopped by PID or port; ports 4100 and 5273 free.
  - `docker compose -p tendershield-rb1net … down -v` ran only after verifying the target's project label and volume name; the container, volume `tendershield-rb1net_postgres_data` and network were removed. No global prune was used.
  - The clone was deleted, including its `.env`, compiler, generated contract and registration report.
  - The original `tendershield-postgres-1` stayed up and healthy throughout.
- **Original environment (byte-identical):**
  - 295 rows and table fingerprints; 4 runs including the UNAVAILABLE run; 0 locks; 0 `ts_test_*` schemas;
  - 37 journal records; 252 wallet files; 18 / 18 evidence files;
  - registration report, anchor plan, both backups, both auditor reports; the 2,147-file cache;
  - the historical evidence package (9 files); no new file in `tmp/m06/registrations`.

#### 21.24.8 RB-1 status and remaining limitations

**Every acceptance criterion of the reconstruction is met.** At the time of writing RB-1 was ready for architect closure; it was closed on 2026-12-12 (§21.25). An independent developer on macOS ARM64 can reproduce the five-tender demonstration and a new 37 / 37 dual-chain verification from the repository and public testnet evidence alone, without any wallet or private state.

**Remaining limitations:**
- The scripted compiler install is macOS ARM64 only; Linux, Windows and Intel macOS are untested.
- Reconstruction depends on the availability of the Midnight Preview and Koios providers. Provider reliability issues (the HTTP 403 and the transport outage) are **not** known to be resolved.
- Results are newly obtained and time-dependent: depths grow, and later anchors at the address would be reported as unexpected.
- The portal's `/api` proxy is fixed at port 4000.
- All earlier disclosures remain (§21.22.7).

### 21.25 Step 8A-RB1-NET accepted; release blocker RB-1 closed (2026-12-12)

**Decision.** The architect formally accepted Step 8A-RB1-NET and **closed release blocker RB-1**. The architect independently confirmed that PR #8 was open, mergeable and unmerged, with head `1d51af94e002bfd342dea069d1de239f83400a2e` and base `f85278eb1d17fe0c762137c8d0943eddda4dc5c4`.

**Acceptance basis** (§21.24):
- Compact 0.36.1 was downloaded and compiled from the clean checkout, and the 8 circuits match the pinned manifest.
- The reconstruction produced 5 tenders (4 RECORDED_DEMONSTRATION, 1 LIVE synthetic), 68 Midnight actions, 37 audit events and 38 Cardano anchor records.
- A fresh verification gave **37 / 37 VERIFIED**: run `live-cdff17d8-167c-4976-a3f5-a809db414b55`, completed **2026-12-11T16:56:46.144Z**.
- All four M06-B3 anchor bindings equal the accepted Step 6 evidence (full hashes). The outcome is AWARDED at LKR 16,500,000.00.
- Browser validation passed 22 / 22.
- No private wallet, journal, browser vault or original cache was needed, and nothing was submitted or signed.
- The original environment was preserved, and the isolated resources were removed.

**Approved scope for this closeout:**
- final RB-1 documentation;
- one documentation commit and a fast-forward push of `feature/m06-live-integration`;
- an update to the PR #8 description;
- CI observation.

Step 8B (merge) and Step 8C (release) remain unauthorized. No further provider reads, compilation, registration, verification refresh, reconstruction or lifecycle scan was performed for this closeout.

#### 21.25.1 Two distinct records

| | Historical evidence package | New reconstruction result |
| --- | --- | --- |
| Where | `docs/evidence/m06b3/` (tracked, unchanged; §21.23) | `tmp/m06/` (ignored, not committed) |
| Source | API captures from the original index | Fresh clone, isolated database, new provider reads |
| Verification run | `cached-13d9f7a0-278c-4a11-b764-9ffafa7bf540`, 2026-12-10T22:32:47.639Z | `live-cdff17d8-167c-4976-a3f5-a809db414b55`, 2026-12-11T16:56:46.144Z |
| Result | 37 / 37 VERIFIED | 37 / 37 VERIFIED |
| Counts | 5 tenders, 68 actions, 37 events, 38 anchors | 5 tenders, 68 actions, 37 events, 38 anchors |

The run IDs, timestamps and confirmation depths differ by design. A fresh verification always records a new run, and the depths grow with each Cardano block.

#### 21.25.2 Reconstruction artifacts (kept outside Git)

All five files are in the ignored `tmp/m06/` directory, mode 0600. They are not committed and need separate approval before they are added to the repository.

| File | Bytes | SHA-256 |
| --- | --- | --- |
| `tmp/m06/rb1net-reconstruction-report.json` | 6,437 | `744c4f7a86bbea90bea751403a1c9ed6638be03793f850af4dbbca5aab03ffee` |
| `tmp/m06/screenshots/rb1net-overview.jpg` | 176,214 | `821220f48521a437fc9d5153acecd1bcc41a6877dc3056bd6a62c96bd2ba16bf` |
| `tmp/m06/screenshots/rb1net-auditor-summary.jpg` | 301,416 | `abb9772c8a131d6922e3a655ceb6536c96bdf22c5d87befcabd1053478459fa0` |
| `tmp/m06/screenshots/rb1net-m06b3-awarded.jpg` | 111,004 | `3b309f46c42b77371a02f6226a2c0a77be310b0c23d50fc602c29421843cffbb` |
| `tmp/m06/screenshots/rb1net-m06b3-anchor-bindings.jpg` | 241,143 | `eddd98a73540d6315c18fbcc7832410d4da4080622b90e64c968c507d106405b` |

**Privacy review (2026-12-12):**
- **Report:** public identifiers, counts, heights, timings and comparison flags only. It contains no credential, connection string, filesystem path or environment value.
- **Screenshots:** public testnet data and UI text only, with the abbreviated public anchoring address. They show no wallet, vault, account, personal data or local path. Each carries the "NEW RECONSTRUCTION … not the historical capture" banner.

#### 21.25.3 Browser validation notes (unchanged from §21.24.6)

- **Assertion failures:** the first run passed 18 of 20 checks. Both failures were errors in the test script's assertions, not application defects:
  - the API returns `anchors.unexpected` and `anchors.malformed` as arrays, not counts;
  - the award amount appears on the M06-B3 **Outcome** tab, not on the default tab.

  The assertions were corrected and the rerun passed 22 / 22. **No application code was changed during the reconstruction.**
- **API port:** the web application's `/api` proxy is fixed at port 4000, and its CSP allows only same-origin connections. The isolated API ran on 4100, so the browser test harness forwarded the page's `/api` requests to it. Running the API on an arbitrary port was **not** demonstrated without that routing.
- **Ordinary startup still accurate:** the documented clean-checkout procedure (`pnpm db:up` with API port 4000 and the web dev server) remains correct when no other TenderShield instance is running. The reconstruction used the same commands, except for an explicit Compose project name and alternative ports to isolate it from the original environment.

#### 21.25.4 Disclosures that remain

- The reconstruction was performed on **macOS ARM64** only; Linux, Windows and Intel macOS are untested. The scripted compiler install supports macOS ARM64 only.
- Network reconstruction depends on the availability of the Midnight Preview node and indexer and of Koios. The earlier **HTTP 403** and **transport outage** remain unresolved reliability disclosures; one successful run does not establish provider reliability.
- Fresh verification produces new timestamps and confirmation depths, and anchors added later at the address would be reported as unexpected.
- **Cardano anchors audit evidence digests.** Cardano does not independently execute or verify Midnight zero-knowledge proofs, and the anchors are not a trustless bridge. EX-01 and EX-02 remain.
- TenderShield remains a **competition MVP on test networks**: it is not production software and has no security certification.
- All earlier disclosures in §21.22.7 and §21.23 remain.

### 21.26 Step 8B: PR #8 merged into develop; M06 closed (2026-12-12)

**Decision.** The architect accepted the RB-1 closeout and approved Step 8B; the repository owner authorized the merge. On 2026-12-12 the architect accepted Step 8B and **closed M06 as an engineering milestone**. The competition MVP implementation is functionally frozen.

**Pre-merge baseline.** All of the following were confirmed before merging:
- feature HEAD `a8734ef` locally and on the remote; develop `f85278eb`; main `2066563a`;
- PR #8 open, mergeable and CLEAN, from `feature/m06-live-integration` into `develop`, with both `verify` checks successful and no auto-merge set;
- demonstration grants not set; no worker locks;
- all protected fingerprints matching.

`develop` has no branch-protection rules (the API returns 404), so no bypass was possible or used.

**Merge.** Command: `gh pr merge 8 --merge --match-head-commit a8734ef1999ca48b5fded96a2e8f6a2ca3a03fbc`, a standard merge commit with a head-SHA guard. No squash, rebase, force-push, auto-merge or administrative bypass was used, and the feature branch was kept.

| | |
| --- | --- |
| Merged at | 2026-12-12T10:00:51Z |
| Merge commit | `5d223dce4f8124f665b3c575f456737746105df9` |
| Parent 1 (develop) | `f85278eb1d17fe0c762137c8d0943eddda4dc5c4` |
| Parent 2 (feature) | `a8734ef1999ca48b5fded96a2e8f6a2ca3a03fbc` |
| Merged tree | `7cbd68246b3a997f2d5ac99ddda3269b5143b053`, identical to the feature tree |
| Main | `2066563afefddb33a202f3ebbe144e8f41ae689f` (unchanged) |

Local `develop` was fast-forwarded to `5d223dc`. The feature head is an ancestor of the merge commit, and the working tree is clean.

**Post-merge develop CI.** Run [48960795235](https://github.com/CoinCeylon/TenderShield/actions/runs/48960795235) (push to `develop` at `5d223dc`) succeeded. Every step succeeded, in order:
- frozen-lockfile install, `env:init`, `db:up`, `db:migrate`;
- typecheck, lint, unit tests, build, `db:check`;
- integration tests;
- Playwright install, then E2E.

| Suite | Result |
| --- | --- |
| Shared | 23 passed |
| API | 17 passed |
| Cardano | 146 passed |
| Coordinator | 81 passed |
| Web | 218 passed, 3 skipped (disclosed) |
| **Unit total** | **485 passed, 3 skipped** |
| Integration coverage | 26 checks |
| E2E | 102 / 102 passed |

The existing build-size warning is still reported.

**Preservation.** Checked before the merge and again after switching to `develop`; everything was unchanged:
- the 295 database rows and all table fingerprints;
- the 4 verification runs, including the UNAVAILABLE run; 0 worker locks;
- the 37 journal records, 252 wallet files and 18 baseline evidence files;
- the reviewed anchor plan, accepted registration report, both restore-tested backups and both auditor reports;
- the 2,147-block cache, the historical evidence package, and the sanitized reconstruction report and 4 screenshots (§21.25.2).

No provider scan, verification refresh, reconstruction, transaction, signing or wallet operation was performed.

**Release steps.** Step 8C was subdivided:
- **8C-A** (approved 2026-12-12): final release documentation through a documentation PR into `develop`, then the develop-to-main release PR, which is not merged;
- **8C-B**: merge into `main` and validate main CI;
- **8C-C**: an annotated release tag.

8C-B, 8C-C and M07 need separate approval. The final release documentation commit and its documentation PR are recorded in that PR and in the release PR rather than here.

**Limitations retained:**
- EX-01 and EX-02.
- The Preview HTTP 403 and transport outage, not known to be resolved.
- The Midnight fee discrepancy.
- The unexecuted cache-dependent tests and the 3 skipped tests.
- The 26 assessed tooling advisories and the build-size warning.
- The provider, discovery, verified-cache and local-journal trust boundaries.
- The Step 6 stop-guard limitation.
- Reconstruction tested on macOS ARM64 only, and the API proxy fixed at port 4000.
- Role- and name-based accessibility checks only.
- The operator commands are local CLIs: registration, verification and anchoring run on an operator workstation, and anchoring requires the local durable journal and wallet.

TenderShield remains a competition MVP on test networks. Midnight is authoritative; Cardano anchors deterministic audit-evidence digests. Cardano does not verify Midnight zero-knowledge proofs, and the anchors are not a trustless bridge.
