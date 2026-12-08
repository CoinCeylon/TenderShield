# TenderShield — Architecture

## Current implementation note — M05, 2026-12-08

M05 (conditionally accepted) builds the browser application in `apps/web` on top of M04:

```
Browser (apps/web)
  api.ts ── GET only, zod-validated ──▶ M04 read-only API (5 endpoints)
  digest.ts ── sha256(canonical(payload)) vs recorded digest (evidence matching, not proof verification)
  vault/ ── PBKDF2 + AES-GCM ──▶ IndexedDB "tendershield-vault" (ciphertext only; never sent to the API)
  wallet.ts ── window.midnight discovery (connector API 4.x); no live wallet validated
```

The browser never decides an outcome; it shows the contract outcome beside the reference evaluation and reports disagreement. Bid material stays in the encrypted vault and is never sent to the API. Write controls are disabled until a wallet and browser transaction builder are validated (see M05_EVIDENCE.md and M06_HANDOFF.md).

## Implementation note — M04, 2026-12-08

M04 (integrated into develop) adds the planned `packages/blockchain/coordinator` package and a read-only API:

```
Midnight Preview (authoritative) ──▶ M03 source adapter (audit-source.mjs, unchanged checks)
Cardano Preprod (digest anchors) ──▶ Koios destination + M03 auditor
                    │  operator commands only: evidence:snapshot / evidence:import / index:sync / verify:refresh
                    ▼
packages/blockchain/coordinator  ─▶ PostgreSQL (non-authoritative public index + coordination journal)
  snapshot validation (payloads rebuilt with M03 code), idempotent import, cursor,
  PrismaCoordinationStore (signed bytes in an ignored 0700 vault, never in PostgreSQL),
  verification runs (UNAVAILABLE never replaces the last completed results)
                    ▼
apps/api (Express, GET-only) ─▶ /api/tenders, /api/tenders/:contract{,/events,/verification}, /api/audit/summary
  responses parsed by strict shared zod schemas (packages/shared/src/public-api.ts); no chain calls per request
```

PostgreSQL stores only public, re-derivable data: decoded public state fields, state hashes (not state bytes), canonical audit payloads, anchors and verdicts. It never decides an outcome; a disagreement surfaces as MISMATCH. There is no background worker, authentication or write endpoint. The Midnight integration remains the M03 `.mjs` adapter, used by the operator scripts. Details are in M04_EVIDENCE.md, and the API contract is in M05_HANDOFF.md.

## Implementation note — M03, 2026-12-08

The approved M02 architecture below is now implemented in `packages/contracts/midnight/src/procurement/` and validated on Midnight Preview (see M02_EVIDENCE.md). Its statement that M02 had not started is historical. M03 (conditionally accepted) added the Cardano audit layer inside `packages/blockchain/cardano/src/audit/` rather than a separate `packages/blockchain/coordinator` package. It includes an audit schema, metadata, a single-worker coordinator with **file-based** persistence, and a read-only auditor. A Midnight source adapter and CLIs are in `packages/contracts/midnight/src/procurement/audit-*.mjs` (see M03_EVIDENCE.md). PostgreSQL persistence, the Midnight integration package, procurement APIs and portals are not yet implemented; the plan is in M04_HANDOFF.md.

## Owner-approved M01 closeout / M02 architecture — 2026-12-06

M01 is conditionally accepted subject to final validation and integration, with approved EX-01/EX-02 in M01_ACCEPTANCE_EXCEPTIONS.md. M02_ENGINEERING_CONTRACT.md is the authoritative approved specification; *_PROPOSED.md documents are historical. M02_HANDOFF.md contains implementation order and acceptance gates. No M02 implementation has started.

Approved decisions: one Midnight contract per tender; frozen 16-supplier buyer-approved test registry with manual credential/Sybil trust; secret-possession authorization; v2 domain/network/contract/tender/supplier-bound persistentCommit; independent 32-byte nonces; integer LKR cents; public amounts immediately on accepted reveal; immutable deadlines; all-slot deterministic amount/index selection; buyer acknowledgment only of computed winner; draft-only cancellation; deployment verification and finalized maintenance revocation before official-client publication. The publication gate remains a client trust boundary, not demonstrated contract self-verification. Withholding/selective reveal and buyer non-acknowledgment remain liveness limitations.

Retain the modular architecture and exact dependency pins. Midnight is authoritative; PostgreSQL holds public indexing/coordination data; Cardano uses a replaceable provider boundary for asynchronous digest anchors, not proof verification or a trustless bridge. Private inputs remain user-controlled and locally proved; authenticated encrypted storage/backup needs implementation and tests before secure-application claims. Authoritative contract-context address support and 16-slot proof performance must be validated in M02; unsupported binding requires review, not caller-provided substitution. Historical decisions below remain preserved.

Source: owner engineering handoff, 2026-12-01 (Asia/Colombo). Requirements below describe the target product, not implemented guarantees. The M00 implementation provides application and database foundations; procurement and blockchain functionality remain unimplemented and blockchain feasibility is unvalidated.

## 4. Approved technology stack

- Node.js 22.23.5.
- pnpm 10.34.9.
- TypeScript 5.9.3.
- React 19.
- Vite 7.
- Tailwind CSS.
- shadcn/ui where appropriate.
- React Router.
- Express.
- PostgreSQL 16.
- Prisma.
- Midnight Compact.
- Midnight.js and compatible SDK packages.
- Midnight-compatible Lace wallet.
- Local Midnight proof server using Docker.
- Cardano Mesh SDK.
- Blockfrost.
- Cardano preprod testnet.
- Compatible Midnight test network, to be verified.
- Vitest.
- Playwright.
- GitHub Actions.
- Vercel for potential frontend deployment.

Use a modular monolithic application within a pnpm monorepo.

Do not replace the agreed stack without a documented technical justification.

Verify current SDK documentation and package compatibility before implementing blockchain functionality. Never invent SDK methods or contract syntax.

## 5. Architecture

Repository modules:

- apps/web: React frontend.
- apps/api: Express REST API.
- packages/contracts/midnight: Compact smart contracts and tests.
- packages/blockchain/cardano: Cardano integration.
- packages/blockchain/midnight: Midnight integration.
- packages/blockchain/coordinator: Cross-chain synchronization.
- packages/database: Prisma and PostgreSQL.
- packages/shared: Shared types, validation and deterministic evaluation.
- infrastructure: Docker Compose and infrastructure configuration.
- tests/integration: Integration tests.
- tests/e2e: End-to-end tests.
- docs: Engineering documentation.
- .github/workflows: Continuous integration.

Midnight is the authoritative procurement contract and privacy layer.

Cardano is the independent public audit anchoring layer.

PostgreSQL is used for public metadata, application indexing, sessions and coordination. It must not become the authoritative source for blockchain procurement outcomes.

The initial MVP uses application-level cross-chain coordination, not a fully trustless blockchain bridge.

Cardano metadata anchors do not independently verify Midnight proofs. The auditor must verify records from both networks.

A separate Aiken contract is not required for the initial MVP.

## Implemented M00 boundaries

`apps/web` → same-origin `/api` Vite proxy → `apps/api` Express → `packages/database` Prisma/PostgreSQL. The health route executes a real query and returns 200/503; the version route is independent of database availability. `packages/shared` supplies public Zod contracts and TypeScript types to both apps. No procurement or chain actions are present.

Workspace package exports point to compiled ESM/declarations. pnpm builds database/shared before their dependents; Prisma generation precedes package builds. Development watches app source after an initial library build. A library source change requires rebuilding packages. Production frontend hosting must provide SPA fallback and an API proxy or explicitly configured public API origin/CORS pair.

Compose uses PostgreSQL 16 with a persistent named volume and loopback-only host port. The only initial table is AppMetadata. Migrations are versioned; generated Prisma code, build output and local credentials are ignored.
