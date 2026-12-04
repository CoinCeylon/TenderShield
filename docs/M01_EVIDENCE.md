# M01-A local feasibility evidence

Observed 2026-12-02, Asia/Colombo. Branch: `feature/m01-blockchain`.
Starting HEAD: `650c62aa027839e9b5d7df6db6eaff1e578788f5`; clean develop and official origin verified before branch creation. [Foundation CI 46889272250](https://github.com/CoinCeylon/TenderShield/actions/runs/46889272250) succeeded for that exact starting SHA. The results below are new local executions, not inferred from that CI.

## Result and boundaries

Native ARM64 compilation, key generation and genuine local proof generation passed. Both the generated circuit and proof-server preimage check reject an inconsistent private witness. **Independent verification of the completed proof remains unverified.** No wallet was created, no contract deployed, and no public-network transaction submitted. M01 is not complete.

The fixture checks a private field element squared against a public field element and increments a counter. This is an arithmetic feasibility circuit, not authentication, bid confidentiality, commitments, eligibility or procurement logic. A public square is not a secure bid-hiding commitment. The harness creates an ephemeral random witness in memory; it never prints or persists witness values, preimages or proof bytes. Dummy addresses/public-key context values are explicitly local execution placeholders, not transaction evidence.

## Official sources checked

- [Compatibility matrix](https://docs.midnight.network/relnotes/support-matrix) and [ledger 9 upgrade](https://docs.midnight.network/relnotes/ledger-9): candidate component alignment.
- [Compiler release](https://github.com/midnightntwrk/compact/releases/tag/compactc-v0.36.1), [developer tools](https://github.com/midnightntwrk/compact/releases/tag/compact-v0.5.1), [installation](https://docs.midnight.network/getting-started/installation): artifacts and installation behavior.
- [Local proving](https://docs.midnight.network/guides/local-proving): proof-provider flow, endpoints, sensitive preimages and platform support. Older code snippets use ledger-8 APIs; the ledger-9 notice and installed declarations take precedence.
- [Network endpoints](https://docs.midnight.network/relnotes/network), [funding](https://docs.midnight.network/guides/acquire-tokens), [deployment](https://docs.midnight.network/guides/deploy-and-operate), [browser wallet limitations](https://docs.midnight.network/guides/browser-dapp).
- [Mesh standalone](https://meshjs.dev/guides/standalone), [transaction builder](https://meshjs.dev/apis/txbuilder), [Blockfrost API](https://docs.blockfrost.io/), [Cardano faucet](https://docs.cardano.org/cardano-testnet/tools/faucet/).
- Exact package metadata checked with `npm view <package>@<version> version engines dependencies --json`. Installed `.d.ts` and provider implementation were inspected to resolve API differences and verification limits. Release assets inspected using `gh api`; image manifests using `docker buildx imagetools inspect`.

## Compatibility matrix

| Component | Candidate / resolved version | Actual evidence |
| --- | --- | --- |
| Node / pnpm / TypeScript | 22.23.5 / 10.34.9 / 5.9.3 | Preserved; local regressions pass |
| Compact developer tools | 0.5.1 | ARM64 release metadata checked; not installed, direct compiler suffices |
| Compact compiler | 0.36.1, commit 7fa3a117c, build 2026-11-11 | Installed and executed natively on macOS ARM64 |
| Compact language / runtime | 0.28.0 / 0.21.0 | Compiler and runtime execution passed |
| HTTP proof provider | @midnight-ntwrk/midnight-js-http-client-proof-provider 5.0.1 | Installed; real check/prove passed; Node >=22.12 |
| Node ZK config provider | @midnight-ntwrk/midnight-js-node-zk-config-provider 5.0.1 | Installed; compiled artifacts loaded; Node >=22.12 |
| On-chain runtime | @midnightntwrk/onchain-runtime-v4 4.0.2 | Pinned; used through Compact runtime |
| Ledger JS | @midnightntwrk/ledger-v9 1.0.2 | Installed for API inspection; no full transaction validation executed |
| Compact JS / Platform JS | 3.0.2 / 3.0.0 candidate | Compact JS resolved transitively; no independent application-level acceptance claimed |
| Midnight.js | 5.0.1 | Only necessary provider packages installed directly; protocol/types/utils resolve 5.0.1 |
| Proof server | 9.0.2 | Actual /version; /proof-versions returns V2,V3; native linux/arm64 in Docker |
| Wallet SDK / connector API | 2.0.1 / 4.1.0 | Registry versions verified, not installed or exercised |
| Network node / indexer | 2.1.101 / 4.4.101 | Official matrix only; not installed or contacted for acceptance |
| Mesh core / wallet / transaction | 2.0.0 / 2.0.0 / 2.0.0 | Registry candidates only; not installed |
| Mesh provider | 1.9.0-beta.101 | Dependency declared by core 2.0.0; prerelease compatibility requires later review/testing |

Only five direct dependencies were added to the private experiment package; the lockfile adds resolutions without changing existing M00 entries. SDK transitive compatibility includes ledger-8 support packages; their presence does not mean ledger-8 execution was tested or selected. The optional `msgpackr-extract@3.0.7` build script remains blocked by the existing allowlist; proving succeeds without enabling it. No global dependency-script approval was added.

## Provenance and installation

Compiler URL:
https://github.com/midnightntwrk/compact/releases/download/compactc-v0.36.1/compactc_v0.36.1_aarch64-darwin.zip

SHA-256, verified against GitHub release asset digest:
`96ee68a59d9e8b093f05c97479a4cf08c79760015dcc26ecc797ec0160ca27f9`

Project storage: `tmp/m01/tooling/compiler.zip`, extracted `tmp/m01/tooling/compiler/`; public compiler parameters under `tmp/m01/cache/`. The compile script verifies the archive before extracting and executes the native compiler directly. No developer-tools installer, shell-profile edits, global tooling changes or emulation used.

Proof image: `midnightntwrk/proof-server:9.0.2`

- Manifest-list digest: `sha256:787ef99db4b4706eb14d94ad389ca45f1c09bcdf740afecb01899bfbda63dc64`
- ARM64 manifest: `sha256:aa9a984102f3ba0d2de1c63ee36ea91f2129a20ed8c74d16475141d5545b7ba9`
- Actual image inspection: `arm64 linux`.
- Optional Compose service publishes only `127.0.0.1:6300`, one proving worker, queue capacity two, verbose logging disabled. Public parameters persist in ignored `tmp/m01/proof-cache`.

Reproduce from repository root after loading NVM / `.nvmrc`:

```sh
pnpm install --frozen-lockfile
pnpm --filter @tendershield/contracts-midnight compile
mkdir -p tmp/m01/proof-cache
docker compose -f infrastructure/compose.midnight.yaml up -d
curl --fail http://127.0.0.1:6300/version
curl --fail http://127.0.0.1:6300/ready
# Wait for startup/public parameter downloads if either readiness check fails.
pnpm --filter @tendershield/contracts-midnight prove
docker compose -f infrastructure/compose.midnight.yaml down
```

The compiler script downloads the pinned archive if absent, validates SHA-256, extracts it, sets only the child process's XDG_CACHE_HOME, and compiles without skip/mock flags. It rejects non-macOS/non-ARM64 hosts rather than silently selecting an untested platform. Optional local experiments are separate from root M00 build/test and existing CI; no compiler download or prover requirement was added to Foundation CI.

## Compilation and proving observations

Measured reproducible compile: 2,899 ms including genuine key generation (cached public parameters).

| Generated artifact | Bytes | SHA-256 |
| --- | --- | --- |
| demonstrate.prover | 58,264 | d2bd0f92f4840850e4e6b43c24f3208a97e13ebfd52690d3b2eea1ae796f9bff |
| demonstrate.verifier | 1,353 | 88c0b419f6a965f5dfb9c5a1d92af746c0a4143ef4c09f695e1644c7bc525948 |
| demonstrate.bzkir | 200 | af2d89508362564b46e07fbc6a62afe2b3c9ed27058095b7079a7a8127f4e1c3 |

Generated JavaScript executed the valid fixture and updated the local counter. The harness uses ledger-9 `queryContexts`, asynchronous circuits and `callProofDataTrace`; older documentation snippets used removed fields. These local state operations are simulation, reported separately from proving.

The HTTP provider called the real server with compiler-generated keys, ZKIR and serialized proof preimage. First genuine proof: **3,852 bytes in 4,074 ms**, SHA-256 `9ddeec92e85376dda3fab9b74be234d3406d5bfd0656e6665b312e63a06a86ad`. Subsequent run: 139 ms. After switching from the temporary container to the committed Compose configuration: **3,852 bytes in 134 ms**, SHA-256 `433bc6d3a66a7353d456042a0daa4b3e6e2f7744b724a17809a6729c0a4cbc57`. Proof randomness and ephemeral witnesses mean proof hashes are not reproducibility expectations. No proof bytes were persisted.

Negative tests passed:

1. Alter the public square relative to the same witness: generated circuit assertion rejects `invalid private factor` before contacting the server.
2. Preserve valid public input/transcript but replace the private witness output: the real provider `/check` call rejects with HTTP 400. This is a constraint/preimage rejection, not a tampered-proof verification result.

## Completed-proof verification limitation

The installed HTTP provider exposes `check`, `prove`, and key lookup, with no completed-proof verification method. The official proof-server endpoint list has no `/verify`; `/check` evaluates a preimage, not an existing proof. `Proof.deserialize` is parsing, not cryptographic verification. The installed ledger exposes `Transaction.wellFormed(ref_state, strictness, tblock)` and proof-checking flags; it requires a correctly constructed transaction and reference ledger state, not just the returned circuit proof bytes.

No independent completed-proof verifier was implemented or claimed. This is a limitation of this selected minimal experiment, not a claim that verification is impossible in the ecosystem. Recommended resolution: validate the supported transaction/ledger verification path under a separately scoped local experiment, or confirm the proof-bearing contract call through genuine authorized test-network execution. Do not disable proof checks or substitute mock proving. M01-A's proof-verification criterion remains outstanding.

## M00 regression results — new local executions

| Command | Actual result |
| --- | --- |
| pnpm install --frozen-lockfile | Passed, six workspace projects |
| pnpm typecheck | Passed existing application/package/tool TypeScript checks |
| pnpm lint | Passed, including new authored .mjs scripts |
| pnpm test | 21/21 passed: shared 12, API 6, web 3 |
| pnpm build | Frontend/backend and dependent packages passed |
| pnpm db:check | Genuine PostgreSQL and migrated Prisma query passed |
| pnpm test:integration | Both healthy/unavailable database scenarios passed, including safe logs and shutdown |
| pnpm test:e2e | 12/12 passed, 5.3 seconds |

The Compact experiment has its separate compile/prove commands; it is not silently counted among TypeScript build or Vitest tests. Existing ESLint deprecation, Zod PURE annotations and Playwright color-environment warnings remain non-blocking. No new CI run exists because nothing was pushed.

## Public-network preparation — researched, not executed

Midnight Preview candidate: network ID `preview`; RPC `https://rpc.preview.midnight.network`; GraphQL `https://indexer.preview.midnight.network/api/v4/graphql`; faucet `https://midnight-tmnight-preview.nethermind.dev/`; explorer `https://preview.midnightexplorer.com/`. These are official documented endpoints, not live deployment acceptance evidence. The network relaunched in November; old balances/contracts must not be assumed valid.

Use ledger-9 wallet SDK 2.0.1 and connector API 4.1.0. Browser documentation explicitly warns that its Lace 2.4.3 example is ledger-8-era; an exact ledger-9-compatible Lace extension release still requires confirmation before installation/use. Do not assume its old default indexer works. Obtain free tNIGHT for an authorized test wallet, register it for tDUST generation and wait for sufficient DUST and synchronization. No wallet/faucet registration was performed. Preprod would require a separate Midnight Preprod Blockfrost token; this is distinct from Cardano preprod access.

The documented deployment path uses `CompiledContract`, `deployContract`, `findDeployedContract` and `callTx`, with ZK configuration, local proving, private-state, indexer, wallet and submission providers. Verify the 5.0.1 declarations before implementing. Record real deployment/call identifiers and independently observed finalized state. Explicitly review maintenance authority: default deployment can create an authority that changes circuit keys, relevant to immutable procurement guarantees.

Cardano candidates: `@meshsdk/core@2.0.0`, wallet/transaction packages 2.0.0. Mesh documentation specifies Node 18+; inspected package metadata has no engine/TypeScript peer constraint. Therefore Node 22.23.5 is a plausible candidate, but TypeScript 5.9.3/build/native dependencies are **not yet experimentally validated**. Core declares provider 1.9.0-beta.101; review that dependency rather than silently replacing it.

Later use a free Blockfrost **Cardano preprod** project at `https://cardano-preprod.blockfrost.io/api/v0`, an authorized test wallet and faucet tADA for outputs/fees. The official [builder basics](https://meshjs.dev/apis/txbuilder/basics) documents `metadataValue(customLabel, payload)`, followed by output/change/UTXO selection and `complete()`; validate these against the pinned declarations before use. Enforce the documented 64-byte UTF-8 message-string limit and the broader Cardano metadata constraints. Build metadata using the pinned Mesh builder, inspect encoded metadata before signing, submit only after authorization, then independently retrieve `GET /txs/{hash}` and `GET /txs/{hash}/metadata` (and CBOR when needed), matching the intended digest/payload. A returned submission hash is not confirmation. Enforce metadata encoding/size rules using the actual pinned API and current protocol parameters. No Cardano package was installed, wallet created or transaction constructed/submitted here.

## Issues, security and next assignment

Initial compiler key generation failed because sandbox networking prevented the public parameter download; rerunning with authorized network access and project cache passed. The proof server initially returned an empty response while fetching parameters, then answered 9.0.2 and V2/V3. Two initial harness errors reflected old context/proof-data fields; inspecting installed declarations resolved them. No versions were downgraded or errors hidden.

Generated artifacts, tool downloads and caches are ignored. Private environment files and database schema were untouched. Prover request bodies contain private witnesses; loopback binding and disabled verbose logging are mandatory. The proof service was stopped after validation; its public cache remains in project storage. Existing PostgreSQL was left intact. Preliminary credential-pattern review is not a security audit.

No deadlines, caller authorization, replay resistance, maintenance restrictions, confidential bid scheme or deterministic award ordering has been validated by this arithmetic fixture. Preserve those as later M01 experiments. No architecture change, stage, commit, push, PR or public transaction occurred; main/develop refs are unchanged.

Recommended next assignment: review this local proving evidence and resolve the independent proof-verification path; verify an exact ledger-9 wallet release/provider combination, then authorize a minimal Preview deployment/invocation and separate Cardano preprod metadata experiment. Public actions and wallet creation need new owner authorization. Do not begin M02.

## Final changed-file inventory

`.gitignore`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `infrastructure/compose.midnight.yaml`, `scripts/m01-compile.mjs`, `packages/contracts/midnight/package.json`, `packages/contracts/midnight/src/feasibility.compact`, `packages/contracts/midnight/src/prove.mjs`, `docs/M01_EVIDENCE.md`, `docs/STATUS.md`, `docs/HANDOFF.md`, `docs/RESEARCH.md`.

Final whitespace check passed; preliminary credential patterns found no matches in these 12 files. No staged changes. HEAD and develop remain `650c62aa027839e9b5d7df6db6eaff1e578788f5`; main remains `2066563afefddb33a202f3ebbe144e8f41ae689f`. All existing M00 manifests, application/shared/database sources and CI configuration are unchanged.

## M01-B continuation — 2026-12-03

This section supersedes M01-A's next-action authorization and wallet-status statements; the earlier measurements remain historical evidence. Work remains uncommitted on `feature/m01-blockchain`, HEAD `650c62aa027839e9b5d7df6db6eaff1e578788f5`. The original twelve files were preserved. No M00 application, schema, dependency manifest or CI configuration was changed.

### Verification experiment: acceptance is still incomplete

`src/verify-ledger.mjs` uses the installed Ledger 9 declarations: `ContractOperation.verifierKey`, `ContractDeploy`, `Intent`, `PreTranscript`, `PrePartitionContractCall`, `Transaction.prove`, `bind`, `wellFormed`, `LedgerState.blank`, and `LedgerState.apply`. It constructs an in-memory deployment using the compiled verifier key and a fresh genuine transaction-bound proof. The reference ledger applies the counter transition 0 → 1. It disables fee balancing only for this unfunded local fixture; contract/native proof, signature and limits flags remain enabled. This fixture is not a funded or publicly valid transaction.

**This is NOT evidence of independent cryptographic verification.** The negative experiment mutates one byte in the middle of the completed proof returned by the real provider, asserts that exactly one proof was altered, and assembles/binds that transaction. `wellFormed` still accepts it. The diagnostic intentionally exits 2, leaving the acceptance criterion visibly incomplete. Earlier attempts mutated the last byte and tried unbound transactions; neither produced the required rejection. Do not treat the successful positive path or returned `VerifiedTransaction` type as proof verification.

Official source explains a relevant build distinction: [ledger-wasm/Cargo.toml](https://github.com/midnightntwrk/midnight-ledger/blob/main/ledger-wasm/Cargo.toml) disables ledger default features; [ledger/src/structure.rs](https://github.com/midnightntwrk/midnight-ledger/blob/main/ledger/src/structure.rs) implements `ProofMarker::proof_verify` as `Ok(())` without `proof-verifying`, and real verifier-key verification with that feature. [ledger-wasm/src/tx.rs](https://github.com/midnightntwrk/midnight-ledger/blob/main/ledger-wasm/src/tx.rs) delegates to ledger well-formedness. These are reviewed upstream main sources (tree `730dba0875e75bb317e3ac81200326ef634249be`), not a reproducible build attestation of the npm binary. The installed 1.0.2 negative result is the direct experimental evidence. No supported standalone completed-proof verifier was found in the inspected JS exports. No custom verifier or native rebuild was attempted. Public-network execution remains the preferred next verification path.

The original M01-A standalone proof was not persisted and is not retrospectively verified by this new experiment. The fixture's random witness was narrowed from 16 to 15 bytes in both proving scripts: squaring a 16-byte integer could exceed the field range and `bigIntModFr` rejected it. This corrects intermittent fixture failures without changing the Compact contract or approved versions. The square relation is not a secure bid commitment.

### Exact additional dependencies and compatibility

Installed from the npm registry with `pnpm add --save-exact`, exclusively in the Midnight workspace; integrity records are in `pnpm-lock.yaml`:

- `@midnightntwrk/wallet-sdk` 2.0.1.
- `@midnight-ntwrk/midnight-js-contracts` 5.0.1.
- `@midnight-ntwrk/midnight-js-indexer-public-data-provider` 5.0.1.
- `@midnight-ntwrk/midnight-js-protocol` 5.0.1.

Existing direct pins remain Compact runtime 0.21.0, HTTP proof provider 5.0.1, Node ZK config provider 5.0.1, onchain-runtime-v4 4.0.2 and ledger-v9 1.0.2. Compiler 0.36.1 and digest-pinned proof-server 9.0.2 are unchanged. Wallet SDK resolves facade 5.0.1, HD 4.0.0, shielded/unshielded wallets 4.0.1, DUST wallet 5.1.0, capabilities 4.0.1, runtime/node/indexer/prover clients 2.0.1, address format 4.0.1, abstractions 3.0.0 and utilities 1.3.1. Its compatibility dependencies also include ledger-v8; this is not an application migration to Ledger 8. The optional `msgpackr-extract@3.0.7` build script remains blocked; no allowlist was broadened.

Checked [Ledger 9 release guidance](https://docs.midnight.network/relnotes/ledger-9), [support matrix](https://docs.midnight.network/relnotes/support-matrix), [network reference](https://docs.midnight.network/relnotes/network), and deployment/wallet/funding guides. The Node wallet tutorial includes Ledger 8 examples; actual installed Ledger 9 declarations were used for seed derivation and keystore creation. The remaining deploy/provider adapter is **not implemented or validated end to end**; work stopped at the explicit manual-faucet prerequisite rather than claiming a working public harness.

### Live Preview prerequisites and wallet

- RPC `https://rpc.preview.midnight.network`: `system_chain` returned `Midnight Preview`.
- HTTP indexer `https://indexer.preview.midnight.network/api/v4/graphql`: `{ __typename }` returned `Query`.
- WebSocket `wss://indexer.preview.midnight.network/api/v4/graphql/ws`: `graphql-transport-ws` handshake returned `connection_ack`.
- These read-only calls required no provider credentials. No Mainnet endpoints were used.
- Local proof service remains 9.0.2, bound only to `127.0.0.1:6300`, without verbose witness logging.
- Faucet `https://midnight-tmnight-preview.nethermind.dev/` returned HTTP 403 to the automated request. The official [funding guide](https://docs.midnight.network/guides/acquire-tokens) requires CAPTCHA completion. No bypass was attempted.

`pnpm --filter @tendershield/contracts-midnight prepare:preview` verifies the fixed Preview identity and HTTP indexer before exclusive wallet creation. It refuses an existing wallet directory, verifies Git ignore coverage, and uses the official `WalletSeeds.fromMasterSeed` / Schnorr `createKeystore` APIs. A new disposable wallet was created in ignored `wallets/m01-preview/` (0700); seed and public descriptor files are 0600. The seed was never printed. Existing wallets and environment files were not read or modified. Do not rerun creation for this existing wallet.

Public unshielded address (not a credential):

`mn_addr_preview128nhr8zsg62tm5t7fkgyz632c90nll5ue4rwzk8r4n4f7xu5857qglcky7`

**Owner prerequisite:** open the Preview faucet, paste this public address, complete its CAPTCHA and request free tNIGHT. Never upload or paste the seed. Retain only the public funding transaction identifier for follow-up. Funding has not been requested or confirmed here. DUST registration, balance/synchronization, fee sufficiency and deployment remain outstanding; tNIGHT alone does not generate DUST until registered. No browser extension is required by the prepared Node wallet route.

Deployment transaction ID, public contract address and invocation ID: **none**. No public submission, inclusion, execution, final confirmation or independently retrieved contract state exists. No public transaction payload is available for a witness-disclosure review. Local scripts do not log witnesses; this is not a proof of production confidentiality or secure procurement functionality.

### Commands and actual results

Load Node using `source "$HOME/.nvm/nvm.sh"` and `nvm use` (22.23.5); pnpm remains 10.34.9, TypeScript 5.9.3.

```sh
docker compose -f infrastructure/compose.midnight.yaml up -d
pnpm --filter @tendershield/contracts-midnight prove
pnpm --filter @tendershield/contracts-midnight verify:ledger
# One-time only; already executed successfully:
pnpm --filter @tendershield/contracts-midnight prepare:preview
```

`prove` generated a genuine proof and passed the circuit/preimage negative checks; those are not completed-proof verification. `verify:ledger` intentionally exits 2 for the unrejected altered proof. Wallet preparation passed. The proof service is stopped after checks; public caches remain ignored.

All M00 regressions rerun after dependency/script additions: frozen-lockfile installation, typecheck, lint, unit tests (21), production builds, genuine database query, compiled API integration (healthy/unavailable scenarios), and Playwright (12) passed. No remote CI was triggered. The blockchain diagnostic is separate and **not** counted as a passing M00 test. Existing Zod annotation/color-environment warnings remain non-blocking.

### Cardano research and remaining scope

Registry metadata reconfirmed `@meshsdk/core@2.0.0` uses common/wallet/core-cst/transaction 2.0.0 but provider `1.9.0-beta.101`. That provider itself depends on common and core-cst `1.9.0-beta.100`, plus cbor `^10.0.9`, axios `^1.7.2`, utxorpc SDK `^0.6.7` and spec `^0.16.0`. This mixed dependency graph needs an isolated TypeScript/runtime integration test before recommending installation; metadata alone does not establish compatibility. No Cardano dependencies were installed or transactions submitted. The genuine metadata transaction still needs a free Cardano-preprod Blockfrost project, isolated authorized wallet, faucet tADA, UTXO/fee/protocol-parameter checks, valid metadata encoding and independent transaction/metadata confirmation. Never put private witnesses in metadata.

M01 remains incomplete. Resume after manual Preview funding to implement and validate wallet synchronization, DUST registration, Midnight.js deployment/invocation and independent indexer confirmation. Do not stage, commit, push, modify main/develop or start M02 without new authorization. No production procurement, deadline/caller/replay enforcement or full cross-chain acceptance is claimed.

M01-B adds `packages/contracts/midnight/src/verify-ledger.mjs` and `packages/contracts/midnight/src/prepare-preview.mjs` to the preceding twelve-file inventory (14 prospective files total). Generated compiler/proving artifacts, wallet files, caches, environments and node_modules remain ignored.

## M01-B funded continuation — 2026-12-03 (public execution confirmed)

The owner reported successful manual faucet submission and authorized resumption with the **existing** disposable wallet. The previous CAPTCHA prerequisite is satisfied; earlier no-funding statements are historical. No new wallet was created. Branch and starting checkpoint remain unchanged.

### Independently observed funding

The public indexer's `unshieldedTransactions` subscription and the wallet's own unshielded synchronization both reported `5000000000` STAR (5,000 tNIGHT). The SDK reported matching node/indexer heights and `InSync`; this was not inferred from the faucet receipt.

- Transaction hash: `062b6f3b0025d8f3f7322da9457d2b183b1428456f30341771567ff0f5fbd643`.
- Identifiers: `001cb2f6a5be5f045960c3256ff2ee045615bb530f650a005367de6e1ef9e35340`, `0043ec4cbc7bf433268f5670d67e3b4eb84877a44cd7f112cd362f2e5b15eca1b1`.
- Block: `369716`, hash `cfd3f8da876cb8df31b05f1d67f8e10300bb070511d114ab0ede1aa9388b90da`.
- Indexer transaction ID: `136455`; protocol version `2001100`; execution status `SUCCESS`.
- Output index 0, intent `db0281e296afa67ea9950e06d771406ad2b0d7f0718fdb9f386048964dc189a8`; initially not registered for DUST.

`preview-funding.mjs` reads only the existing public descriptor and public network data. `preview-wallet.mjs` securely opens the existing seed, checks its derived address against the descriptor, uses fixed Preview endpoints, and restores/saves ignored 0600 wallet snapshots. The initial 180-second synchronization deadline was too short for the DUST history scan; it was extended to 30 minutes with periodic local checkpoints. Intermittent RPC WebSocket normal closures were observed; a direct WebSocket `system_chain` request succeeded and synchronization subsequently progressed. No checks were bypassed.

Added direct dependency `@midnight-ntwrk/midnight-js-types@5.0.1` for the official Ledger 9 wallet/submission adapters; existing pins are unchanged. `preview-providers.mjs` and `preview-run.mjs` prepare SDK balancing/signing, journal-before-submit, public-indexer confirmation and a restricted disposable-fixture private store. The private factor is ephemeral and is not stored. The maintenance signing key is kept only in ignored 0600 local storage. This narrow store is not a production encrypted private-state implementation. No frontend or procurement implementation is added.

Remaining execution results are recorded below only after observation. The standalone/WASM proof-verification limitation remains unchanged.

### Genuine Preview results — completed

The existing wallet synchronized fully and confirmed 5,000,000,000 STAR and zero DUST before registration. The DUST history scan completed without skipping history or bypassing liveness checks. Restoring the checkpoint made subsequent operation startups short. One completed read-only synchronization process retained SDK sockets after shutdown; it was terminated only after its final checkpoint was saved. Registration/deployment/invocation processes exited normally.

DUST registration succeeded, then spendable DUST was observed as `2700085365989433119` SPECK before deployment and `2700338850797844600` SPECK before invocation. Both actual fees were successfully balanced and paid. NIGHT remained 5,000,000,000 STAR at those checkpoints; no real assets or paid infrastructure were used.

Contract address:

`6473edc4cfb43467f9f1a67bbacdabb918dc010be6e5a748e64294fcd6952a2c`

| Operation | Canonical transaction hash | Block | Indexed result | Paid fee (SPECK) |
| --- | --- | --- | --- | --- |
| DUST registration | `718a5b964f3bcef80af2a26fd0f14b347475cec03b466a9c066154a435b27845` | 380597 | SucceedEntirely | 288849010566881 |
| Contract deployment | `4fc5a9d1995b0297d1f3c72f0e5978a3d2d34eb931671a137ca9a843765c51e6` | 380605 | SucceedEntirely | 1077494628571429 |
| Proof-bearing invocation | `3d2095212db933077f95704268b8eb4f021a3488844d473c4b501e77a4f54ef7` | 380613 | SucceedEntirely | 196864914285715 |

Actual identifiers (a balanced transaction can contain multiple identifiers; the submitted identifier need not be the indexer's first identifier):

- Registration: `006ccd54a406d3a2c5ac813ca28df1b6c14aff5f186cd04763ed01f828fb26f153`.
- Deployment submitted: `00ca8a45bd59d3328e61b0d8908aae9c426c4718eb80c3cb85dd4ef0ba4a8c59c4`; also indexed: `00f8f5ff3c4e8ef2a75a0d918faaf413b6a1a3cd0931debce8867a136a941e0b83`.
- Invocation submitted: `00b0d24f22cf2d67b495aec33e1abb781e6f3a3c45122dba5c3cd16df73561aa8e`; also indexed: `002fa0dd7d7a5d2d4f8ef359b9a0c1cf19ec905177079c9b5ac98019e30e267e02`.

The registration block hash is `53d62ae29f64920660bf63a36692256ab0700446aa149fec42ab8d17cd1d9a7a`; deployment is `f1c2caa2fc3751e23c07ea742e4fe8e868bc1636299c4f2945f45eabd6014cc2`; invocation is `7b49b483e7f50bfa5412343cadf745cebdefcb2a0299553043eb4b1874e45914`.

**Independent confirmation:** `preview-confirm.mjs` reread all three indexed transactions after the operation processes exited. All returned `SucceedEntirely`, protocol `2001100`, with no failed segments. It separately queried the Preview node's finalized head (height `380620`), checked that it was past each transaction block, and matched each indexed block hash against `chain_getBlockHash`. Thus evidence covers submission, indexed successful execution, canonical block inclusion and node finality, rather than a submission identifier alone.

Historical contract-state reads at deployment block `380605` returned `accepted = 0`; at invocation block `380613` they returned `accepted = 1`. The independently retrieved invocation contains exactly one call to this contract with a completed proof, serialized size **3,852 bytes**. The deployed `demonstrate` verifier key byte-matches the compiled artifact, SHA-256 `88c0b419f6a965f5dfb9c5a1d92af746c0a4143ef4c09f695e1644c7bc525948`.

This demonstrates genuine Preview execution of the minimal proof-bearing circuit against its deployed key and the expected state transition. It does **not** retrospectively verify the original M01-A standalone proof, fix the WASM verifier limitation, establish a custom cryptographic verifier, or demonstrate full procurement functionality. No deliberately invalid public transaction was submitted.

### Privacy observations and limits

During invocation, the ephemeral private factor remained in memory. The harness inspected independently retrieved public transaction/state bytes for its 32-byte big-/little-endian and ASCII decimal/hex encodings; none were found. Neither fixed-width encoding of the squared argument was found. Public contract-state decoding exposes the intended counter. These are bounded byte/decoded-state observations, not a formal privacy or non-disclosure guarantee. No confidential bid commitment, real bidder data, authorization, deadlines, replay protection or award logic was tested. The arithmetic fixture is not a production confidential-bidding design.

Public addresses, hashes, timing, fees and state transitions remain visible. The default contract maintenance authority remains present, and its signing key is stored only in the ignored restricted fixture store; immutable procurement rules are not demonstrated. Local seed, snapshots, private contract store, proving preimages and witness values are absent from prospective Git changes. The proof service stays loopback-only with verbose logs disabled and is stopped after validation.

### Reproducible operation commands and final checks

After the original one-time wallet creation and manual faucet request (do **not** create a replacement wallet):

```sh
pnpm --filter @tendershield/contracts-midnight preview:funding
pnpm --filter @tendershield/contracts-midnight preview:sync
docker compose -f infrastructure/compose.midnight.yaml up -d
pnpm --filter @tendershield/contracts-midnight preview:register
pnpm --filter @tendershield/contracts-midnight preview:deploy
pnpm --filter @tendershield/contracts-midnight preview:invoke
pnpm --filter @tendershield/contracts-midnight preview:confirm
docker compose -f infrastructure/compose.midnight.yaml stop
```

These commands already executed successfully in this continuation. Deployment/invocation deliberately refuse existing submission journals; do not erase journals to rerun the experiment. `preview:confirm` is read-only against the network and may be rerun. The ignored local evidence directory contains the funding receipt, submission journals with serialized public transactions, confirmation summaries and `final-public-evidence.json`. No private store contents should be pasted into reports or Git.

Regression commands completed successfully: `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, `pnpm test` (21 tests), `pnpm build`, `pnpm db:check`, `pnpm test:integration` (both database scenarios), and `pnpm test:e2e` (12 tests, 5.2 seconds). The new JavaScript harness is linted and exercised by the actual Preview run; it is not claimed to be included in the existing TypeScript package checks. No remote CI ran because nothing was pushed. Optional msgpackr build-script blocking and existing annotation/color warnings remain non-blocking; no versions were upgraded to address them.

The funded continuation adds `preview-wallet.mjs`, `preview-sync.mjs`, `preview-funding.mjs`, `preview-providers.mjs`, `preview-run.mjs` and `preview-confirm.mjs` under `packages/contracts/midnight/src/`. Combined inventory is 20 prospective files: the prior 14 plus these six. The only new direct dependency in this continuation is midnight-js-types 5.0.1. All other exact compiler/runtime/proof-server/package pins remain as recorded above.

M01-B's genuine Preview funding, DUST, deployment, invocation and public confirmation goals are now demonstrated. Full M01 remains incomplete: standalone verification remains limited, Cardano execution is still separate, and procurement-specific enforcement/privacy acceptance remains outstanding. No Cardano tooling or transaction, M02 implementation, staging, commit, push, merge, or main/develop modification occurred.

Final local recheck after public execution: `prove` passed (3,852 bytes, 109 ms); `verify:ledger` again exited 2 because the altered completed proof was accepted by WASM. This remains an explicit failing verification acceptance diagnostic, not a passing test. Final lint, whitespace and preliminary credential-pattern checks passed for all 20 prospective files. The 0700 wallet directory and 0600 seed/snapshot/private-store permissions were verified, along with Git ignore coverage for secrets, generated keys and tooling. The proof container was stopped. No staged changes; HEAD/develop remain `650c62aa027839e9b5d7df6db6eaff1e578788f5`, and main remains `2066563afefddb33a202f3ebbe144e8f41ae689f`.


## M01-C — Cardano Preprod preparation, 2026-12-04

### Scope and actual result

Starting branch `feature/m01-blockchain`, HEAD `650c62aa027839e9b5d7df6db6eaff1e578788f5`. Existing twenty unstaged M01-A/B files are preserved. No genuine Cardano submission, transaction hash, paid fee, inclusion block, confirmation depth, retrieved on-chain metadata or explorer transaction reference exists yet. This checkpoint stops at manual free faucet funding, as authorized. It does not satisfy full M01-C or M01 acceptance.

### Official research and provider lifecycle

Reviewed on 2026-12-04:

- [Mesh standalone](https://meshjs.dev/guides/standalone), [Blockfrost provider](https://meshjs.dev/providers/blockfrost), [Koios provider](https://meshjs.dev/providers/koios).
- [Blockfrost documentation](https://docs.blockfrost.io/) and [official homepage](https://blockfrost.io/). The indexed official homepage announces Preprod API access ending **2026-12-30** (Preview 2026-12-15, Mainnet 2027-01-31). Live dashboard content displayed maintenance; availability of **new free project credentials could not be established**. No credentials were obtained or inspected. The search-index evidence and inaccessible live onboarding must not be conflated.
- [Official faucet](https://docs.cardano.org/cardano-testnets/tools/faucet), [Cardano metadata guide](https://developers.cardano.org/docs/build/transaction-metadata/how-to-create-a-metadata-transaction-wallet/), [CIP-10 labels](https://cips.cardano.org/cip/CIP-10).

A replaceable, experiment-only Koios adapter uses `https://preprod.koios.rest/api/v1`. Live genesis returned Testnet and network magic 1; live protocol parameters and address UTxOs were retrieved without an API key. Network ID 0 alone is insufficient to distinguish Preprod from Preview, hence the genesis check. This fallback is not a permanent architecture decision. Koios submission/confirmation/metadata paths remain untested. The SDK URL constructor sent an invalid `Bearer undefined`; the documented network constructor `new KoiosProvider('preprod')` succeeded without credentials.

### Exact versions and runtime compatibility

Direct dependency: `@meshsdk/core` **2.0.0**. Its common, wallet, core-cst and transaction dependencies resolve to **2.0.0**; provider resolves to **1.9.0-beta.101**, with provider common/core-cst **1.9.0-beta.100**. The lockfile records remaining transitive resolutions. Node **22.23.5**, pnpm **10.34.9**, TypeScript **5.9.3** and existing Midnight/application pins are preserved.

Installed exports expose `MeshWallet`; website examples using `MeshCardanoHeadlessWallet` do not match this release. Actual ESM import, wallet derivation, live reads, CBOR metadata transaction construction and signing passed. The local fixture uses an explicitly nonexistent zero-hash input, is never submitted and proves only the exercised runtime paths. Signing changed witness bytes while preserving the transaction body hash. It does not prove signature validity by independent verification or network acceptance.

Known dependency caveats: `@harmoniclabs/uplc` 1.4.1 reports a crypto peer mismatch (requires ^0.3.0-dev0; resolved 0.2.5). Optional chacha-native 2.0.3 and existing msgpackr-extract 3.0.7 build scripts remain blocked. No allowlist, global configuration or unrelated dependency upgrade was made. Successful tested paths do not establish compatibility of every SDK feature.

### Wallet and funding prerequisite

Exactly one isolated disposable Cardano Preprod wallet was created. Private directory `wallets/m01-cardano-preprod/` is ignored and mode 0700; private wallet JSON is mode 0600. Secret material was not printed. Live lookup returned **0 UTxOs / 0 lovelace**. Public address:

```text
addr_test1qqzlthf4lw3vj8ayp7ve5u4vz7njpe58gh4k4cvynv4jgp5akax8r3dsrad265ccxy6242u0u0fhukvk8ucs7z0vauqq7n0fjp
```

Owner action: open the official faucet above, select **Preprod**, paste this address into the account top-up form, and request **Receive test ada**. Use free test funds only. Do not send mainnet ADA or share wallet files. Resume by querying this same wallet; do not create another. Faucet receipt and balance remain unverified until funding occurs.

### Canonical source and exact payload

Public source: `packages/blockchain/cardano/evidence/midnight-execution-v1.json`. It includes schema version, application, event, Midnight Preview network, actual contract address, canonical deployment/invocation hashes and block hashes/heights, counter strings 0 and 1, and deployed verifier-key SHA-256. Submitted identifiers remain separately documented in the M01-B history; they are not substituted for canonical hashes.

Read-only `preview:confirm` revalidated the existing Midnight deployment/invocation, canonical block hashes, retrieved counter transition and key/proof evidence. Observed finalized height was **387547**. No redeployment or additional public invocation occurred. This does not resolve the original standalone completed-proof verification limitation; WASM `wellFormed` is not independent cryptographic verification.

Serialization: recursively sort object keys lexicographically; preserve array order; compact JSON string escaping; allow strings, arrays, plain objects and safe-integer numbers; UTF-8 with no BOM and no final newline. This restricted experimental format is not a general RFC 8785 implementation. SHA-256 over these exact bytes:

```text
9912a998c19f950412d7808cef92817560820208350ec7f0e10902c831cbe436
```

Metadata label **65536**, within CIP-10's private-use range, is chosen for this experiment only; no globally registered allocation is claimed. Exact intended value:

```json
{"app":"TenderShield","v":1,"event":"feasibility-execution","source":"midnight-preview","sha256":"9912a998c19f950412d7808cef92817560820208350ec7f0e10902c831cbe436"}
```

Individual text/map keys and byte strings are bounded to 64 UTF-8 bytes/bytes. The hexadecimal digest is exactly 64 ASCII bytes and is not truncated. Integer validation intentionally supports a narrower safe-integer subset. Only public evidence is included, with no private witnesses, bid amounts, personal data or credentials.

### Integrity and regression results

Seven Cardano tests passed: stable ordering/digest, changed-source digest, exact metadata matching and rejection of altered/extra/mismatched fields, UTF-8 limits, byte-string/integer constraints, wrong-network rejection, and the genuine source fixture's golden digest. These are local integrity tests, not blockchain consensus validation.

All required commands completed successfully:

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm db:check
pnpm test:integration
pnpm test:e2e
```

28 unit tests passed (Cardano 7, shared 12, API 6, web 3); 12 browser tests passed. Database query and compiled API integration passed. An initial lint attempt included an ignored downloaded research JavaScript file under tmp; renaming that research artifact to .txt resolved the issue without changing lint rules. Existing non-blocking Zod build annotation warnings remain. Midnight proof generation was not repeated; its public source was checked through the read-only confirmation command.

Reproduce the prepared Cardano experiment from the root:

```sh
pnpm --filter @tendershield/cardano-feasibility evidence
pnpm --filter @tendershield/cardano-feasibility prepare:wallet
pnpm --filter @tendershield/cardano-feasibility test
pnpm --filter @tendershield/contracts-midnight preview:confirm
```

### Pending acceptance and security boundaries

After confirmed funding, implement and verify actual UTxO selection, minimum output and live fees (observed fee coefficients A=44, B=155381 are not an actual transaction fee), signed intended metadata, a durable transaction-hash journal, submission, independent canonical inclusion/depth and metadata retrieval. Recompute and compare the digest. Query an uncertain transaction before any retry. Record real paid fee, block hash/height/slot, depth and explorer reference. These items are pending, not passed.

Metadata anchoring records a digest; it does not independently prove the Midnight event or verify its proof and is not a trustless bridge. No absolute finality claim is justified by a single inclusion. Provider availability, SDK prerelease dependencies, untested submission paths and standalone Midnight verification remain limitations. Credential review is preliminary rather than a security audit. No stage/commit/push, main/develop changes, paid resources, application implementation, M02/M03 work or full coordinator work is authorized at this checkpoint.


## M01-C funded execution closeout — 2026-12-04

This section supersedes the preceding manual-funding blocker. No previous work was discarded.

### Genuine funding and anchor evidence

- Faucet hash: `5629c75c69a38f5a2b5946954356bd10ffe2523c04aacfbe4f585522fc45054f`.
- Funding block: 5489696, hash `8c9c2aa4fbfab36e13edd22b8249c5dea585115dc0ce769acc90166e787f5454`, slot 140715640.
- Verified exact wallet output index 0: 10,000,000,000 lovelace (10,000 tADA), initially one unspent ADA-only UTxO. Network genesis was rechecked as Preprod magic 1.
- Anchor hash: `4605cc49cc974f8b2b601ec0a672a90cc7766abfe4a196d5944f2c8835bc080a`.
- [Public Cardanoscan reference](https://preprod.cardanoscan.io/transaction/4605cc49cc974f8b2b601ec0a672a90cc7766abfe4a196d5944f2c8835bc080a). Verification used Koios data, not the explorer page.
- Inclusion block: **5489707**, hash `6f59048cc006c53341bb8f42c44f356e5a977af914b370061c902b6871d7b1e8`, absolute slot **140715919**, epoch 329.
- Actual indexed fee: **176501 lovelace = 0.176501 tADA**; indexed transaction size 479 bytes.
- Outputs return to the same disposable wallet: 2,000,000 and 9,997,823,499 lovelace, total 9,999,823,499 lovelace. No transfer to another wallet, minting or staking operation was requested.
- Observation: **2026-12-04T15:46:39.200Z**, tip height **5489710**, **3 blocks after inclusion**. Block endpoint reported 3 confirmations; these observations are time-sensitive and do not establish absolute finality.

The transaction lookup, block lookup and block transaction list agree on the hash and height. Both explicit `tx_info` metadata and separate `tx_metadata` queries returned exactly:

```json
{"65536":{"v":1,"app":"TenderShield","event":"feasibility-execution","sha256":"9912a998c19f950412d7808cef92817560820208350ec7f0e10902c831cbe436","source":"midnight-preview"}}
```

Recomputed source SHA-256 matches the expected `9912a998c19f950412d7808cef92817560820208350ec7f0e10902c831cbe436`. This anchors the already recorded genuine Midnight deployment/invocation, canonical block references and counter transition. It does not independently prove the Midnight event or its proof.

### Implementation and submission safety

New `packages/blockchain/cardano/src/run.ts` restores only the existing wallet, verifies the exact faucet UTxO, network, source digest and intended metadata, balances with live parameters, signs, then decodes the signed CBOR to inspect metadata and output/fee accounting. The fee must be positive, below 1 ADA and at least the current linear minimum for signed byte size; all outputs return to the same wallet. Mesh's balancing routine enforces minimum outputs and ledger inclusion validates the submitted constraints.

Before submission an exclusive flushed journal records the transaction hash, fee and digest in ignored private storage. Reruns only confirm the recorded transaction, never resubmit. Signed CBOR is retained privately for diagnosis. Never remove the journal to retry after an uncertain result. Exactly one submission was acknowledged; no duplicate or deliberately invalid transaction was sent.

Two pre-submission implementation checks stopped safely: `completeSync()` produced an unbalanced zero-fee transaction, then `complete()` required the provider to resolve its input. The final provider-backed `complete()` produced the accepted balanced transaction. The previous synthetic experiment is still only serialization/signing evidence. Default `tx_info` omits metadata; confirmation explicitly requests it and cross-checks `tx_metadata`. One direct POST query returned 404, while GET queries and the SDK's actual submission succeeded.

Exact direct Cardano dependencies are now `@meshsdk/core` **2.0.0** and `@meshsdk/core-cst` **2.0.0**. The latter declares the already resolved decoder used for pre-submission inspection; no existing application/Midnight version was upgraded. Provider remains **1.9.0-beta.101**. Node 22.23.5, pnpm 10.34.9 and TypeScript 5.9.3 remain unchanged. Previously recorded peer warnings and blocked optional native build scripts remain.

Reproduce read-only confirmation from the repository root:

```sh
pnpm --filter @tendershield/cardano-feasibility build
node packages/blockchain/cardano/dist/run.js
```

The existing ignored journal is required. For a fresh checkout query the public hash directly against Preprod `tx_info`, `tx_metadata`, `block_info` and `block_txs`; do not create another submission. Public raw confirmation snapshot is retained locally at `wallets/m01-cardano-preprod/anchor-public-evidence.json` (ignored). This document preserves the essential public evidence for Git review.

### Regression, privacy and remaining limits

After dependency and harness changes, frozen installation, typecheck, lint, 28 unit tests (including seven Cardano integrity tests), production builds, actual database check, both compiled API scenarios and all 12 browser tests passed. Final confirmation-query changes were additionally built, linted and exercised successfully against the genuine transaction. No additional Midnight deployment/proof-bearing invocation was performed; its functionality and evidence are preserved.

The public metadata has only the five intended fields; no extra witness, amount, credential or personal-data fields were observed. Cardano necessarily exposes the disposable address, UTxOs, amounts and fee. This bounded payload inspection is not a comprehensive confidentiality audit. Confirmation is independent of the submission response but uses the same Koios service family; no separately operated Cardano node or consensus proof was used. SDK prerelease/peer risks and provider lifecycle risks remain. The standalone Midnight verifier limitation remains unresolved; WASM wellFormed is not cryptographic proof verification. No trustless bridge, procurement enforcement or full M01 acceptance is claimed.

Preliminary prospective-file scan found no credential-pattern matches, binary/NUL artifacts or files above 1 MB. Wallets, generated compiler/proving output, downloaded tooling, node_modules, dist and tmp artifacts remain excluded. No unrelated application source change is present. Direct dependencies are used by the scoped tools; broader Mesh transitive dependencies are an SDK cost, not additional implemented capabilities. Whitespace checks passed. All original 30 files are preserved; run.ts brings the inventory to 31. Nothing staged, committed or pushed. HEAD/develop remain `650c62aa027839e9b5d7df6db6eaff1e578788f5`; main remains `2066563afefddb33a202f3ebbe144e8f41ae689f`.

### Proposed Git checkpoint — authorization still required

Recommend two commits, keeping both blockchain package implementations with their shared workspace and lockfile so the first checkpoint remains reproducible:

1. **`feat: add Midnight and Cardano testnet feasibility harnesses`** — `.gitignore`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `infrastructure/compose.midnight.yaml`, `scripts/m01-compile.mjs`, all prospective source/manifest files under `packages/contracts/midnight/`, and all prospective files under `packages/blockchain/cardano/` (including README, public source fixture and tests). Exclude generated output and all ignored private/local artifacts.
2. **`docs: record M01 testnet evidence and verification limitations`** — `docs/M01_EVIDENCE.md`, `docs/STATUS.md`, `docs/HANDOFF.md`, `docs/RESEARCH.md` only.

If separate Midnight and Cardano implementation commits are preferred, split the workspace additions and regenerate/validate an intermediate lockfile during the separately authorized checkpoint; do not place the combined final lockfile into a commit lacking its referenced package. No split, staging or history operation was performed now. Next assignment is architect review and Git checkpoint authorization, not M02.

Final live wallet UTxO query independently returned two unspent outputs from the anchor transaction, totaling **9,999,823,499 lovelace (9,999.823499 tADA)**. This matches the funded balance less the indexed fee.
