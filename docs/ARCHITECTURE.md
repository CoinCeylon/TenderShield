# TenderShield — Architecture

Source: owner engineering handoff, 2026-12-01 (Asia/Colombo). Requirements below describe the target product, not implemented guarantees. Current implementation is limited to the frontend foundation; blockchain feasibility remains unvalidated.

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
