# Research and evidence register

As of 2026-12-01 (Asia/Colombo).

## Verified frontend guidance

- Tailwind official Vite integration: https://tailwindcss.com/docs/installation/using-vite — use tailwindcss, @tailwindcss/vite and @import "tailwindcss". Checked during M00.
- React Router declarative installation: https://reactrouter.com/start/declarative/installation — BrowserRouter with component routes. Checked during M00; exact installed package versions are recorded in the lockfile.

## M01-A evidence update — 2026-12-02

See [M01_EVIDENCE.md](M01_EVIDENCE.md): native ARM64 compiler and proof-server execution, genuine keys/proof generation and invalid-preimage rejection are now locally observed. Independent completed-proof verification, wallet compatibility and public execution remain unverified. All earlier research leads below are retained as historical planning context, not current acceptance results.

## Original unvalidated M01 gates

Do not treat these as implemented or proven compatible:
- Apple Silicon Compact compiler, Midnight SDK, Lace and local Docker proof server compatibility; record a tested version matrix.
- Supported Midnight test network, funding, endpoints and deployment process.
- Contract clock/deadline enforcement, buyer authorization and bidder identity semantics.
- Supported commitment primitives, deterministic encoding, domain separator and protocol version.
- Genuine contract compilation, proof generation and network execution.
- Mesh/Blockfrost versions, Cardano metadata limits, transaction confirmation and retry behavior; submit a genuine preprod anchor.
- Contract/reference evaluator consistency and deterministic submission ordering.

## Claims requiring evidence

PROMISe, SAP Ariba, blockchain tender research and existing Midnight sealed-bid implementations are owner-provided research leads. Competitor comparisons, market demand and novelty are unvalidated. Do not claim first-of-kind status or elimination of all corruption.

ZK predicates validate supplied inputs, not real-world credential authenticity. A clearly labeled test supplier registry is the proposed MVP fallback; issuer-backed credentials remain future work.

## Verified M00 tooling

Prisma CLI/client/adapter 7.10.1 with Node 22.23.5, TypeScript 5.9.3 and local PostgreSQL 16.16 was compiled and queried successfully. Sources and commands are recorded in M00_VERIFICATION.md. This is database tooling verification only; at the M00 checkpoint none of the M01 blockchain feasibility gates had been attempted. The M01-A update above records subsequent work.

## M01-B verification limitation — 2026-12-03

The installed Ledger 9 WASM accepted a completed-proof mutation despite enabled verification flags. Official ledger source gates real proof verification behind `proof-verifying`; WASM disables ledger default features. Do not count local `wellFormed` or reference-state application as cryptographic verification. See M01_EVIDENCE.md for exact provenance, reproducible diagnostic and the outstanding public-network path. Preview endpoints responded, but manual faucet CAPTCHA blocks funding/deployment. Mesh 2.0.0 provider 1.9.0-beta.101 additionally uses common/core-cst 1.9.0-beta.100; experimental compatibility remains unverified. No Cardano installation or execution occurred.

## M01-B Preview execution — 2026-12-03

The owner completed the manual faucet step. Genuine DUST registration, contract deployment and proof-bearing invocation were independently confirmed on Preview, including node finality, historical counter transition 0 → 1 and compiled/deployed verifier-key equality. See M01_EVIDENCE.md for exact evidence. This supersedes the historical funding blocker above, not the WASM standalone-verification limitation or the outstanding Cardano/procurement feasibility requirements.


## M01-C runtime research — 2026-12-04

Mesh core 2.0.0 with provider 1.9.0-beta.101 passed the scoped Preprod network/protocol/UTxO reads and synthetic local metadata build/sign experiment. Its installed wallet export is MeshWallet; current website examples differ. Preserve the transitive crypto peer warning and avoid general compatibility claims. [Official Blockfrost homepage](https://blockfrost.io/) indexed content corroborates the 2026-12-30 Preprod shutdown; live new-free-project onboarding remains unverified during dashboard maintenance. [Mesh Koios documentation](https://meshjs.dev/providers/koios) supports the tested free fallback. Using its network constructor avoids the URL-constructor undefined authorization header. This is a replaceable feasibility adapter, not an approved permanent architecture change.

[CIP-10](https://cips.cardano.org/cip/CIP-10) supports private-use label 65536 for the experimental digest record. Live Koios genesis confirms Preprod magic 1; the single disposable wallet is unfunded. See [M01_EVIDENCE.md](M01_EVIDENCE.md) for exact versions, serialization, real Midnight source, warnings, regression results and manual faucet prerequisite. No Cardano transaction inclusion or independent on-chain metadata retrieval has yet been demonstrated.


## M01-C genuine execution findings — 2026-12-04

Provider-backed Mesh 2.0.0 complete() balanced and submitted a genuine Preprod metadata transaction; completeSync() only serialized an unbalanced zero-fee body and was rejected locally before submission. Explicit core-cst 2.0.0 decoding verified signed metadata/fee accounting. Koios transaction, block membership and two metadata queries confirmed inclusion and matching evidence digest. Default tx_info omits metadata unless requested. See M01_EVIDENCE.md for the exact hash, fee and observed depth. The earlier faucet blocker is resolved; provider-observed inclusion is not absolute finality, independent node validation or Midnight proof verification.
