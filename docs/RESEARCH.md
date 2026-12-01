# Research and evidence register

As of 2026-12-01 (Asia/Colombo).

## Verified frontend guidance

- Tailwind official Vite integration: https://tailwindcss.com/docs/installation/using-vite — use tailwindcss, @tailwindcss/vite and @import "tailwindcss". Checked during M00.
- React Router declarative installation: https://reactrouter.com/start/declarative/installation — BrowserRouter with component routes. Checked during M00; exact installed package versions are recorded in the lockfile.

## Unvalidated M01 gates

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

Prisma CLI/client/adapter 7.10.1 with Node 22.23.5, TypeScript 5.9.3 and local PostgreSQL 16.16 was compiled and queried successfully. Sources and commands are recorded in M00_VERIFICATION.md. This is database tooling verification only; none of the M01 blockchain feasibility gates have been attempted.
