# TenderShield

**Private bids. Transparent decisions. Verifiable trust.**

A Hybrid Blockchain-Based Privacy-Preserving and Verifiable Procurement Platform Using Cardano and Midnight. UniHack 2026 · Blockchain for Real-World Adoption.

## Implementation boundary

TenderShield has a working Midnight procurement smart contract: `packages/contracts/midnight/src/procurement/procurement.compact`. It provides immutable tender rules, a frozen test supplier registry, address-bound bid commitments, ledger-time deadlines and deterministic lowest-eligible-bid evaluation. It was validated locally and with 60 finalized transactions on the Midnight Preview test network. In the primary laptop scenario supplier B wins at LKR 16,500,000 and ineligible supplier C cannot reveal. M03 added a Cardano audit layer (`packages/blockchain/cardano/src/audit`, with CLIs in `packages/contracts/midnight/src/procurement/audit-*.mjs`). It derives deterministic `TenderShield.audit.v1` digests from finalized Midnight Preview evidence and anchors them as label-65536 metadata on Cardano Preprod. A file-journalled single-worker coordinator does the anchoring, and a read-only auditor re-verifies it. All 33 approved events of the four M02 tenders are anchored, and the auditor verified all of them. Anchors prove that a digest was published; they are not Midnight proof verification or a bridge. The React frontend, Express API, PostgreSQL/Prisma infrastructure, shared validation and test/CI foundations come from M00. M04 (integrated) adds a non-authoritative PostgreSQL public index, a PostgreSQL coordination journal, and a read-only API (`/api/tenders`, `/api/tenders/:contract`, `…/events`, `…/verification`, `/api/audit/summary`) over the recorded evidence ([M04 evidence](docs/M04_EVIDENCE.md)). M05 (conditionally accepted) adds functional Auditor, Buyer and Supplier portals over that API, browser-side evidence digest matching, local buyer drafts and an encrypted browser bid vault; write controls stay disabled because live wallet integration, browser transaction building and full publication verification are M06 work ([M05 evidence](docs/M05_EVIDENCE.md)). Midnight is authoritative; Cardano provides independent audit anchors; PostgreSQL must not become the source of procurement outcomes. See [status](docs/STATUS.md), [M02 evidence](docs/M02_EVIDENCE.md) and [M03 evidence](docs/M03_EVIDENCE.md) for actual results and limitations (EX-01/EX-02).

## Requirements

- Node.js **22.23.5** (`.nvmrc`), pnpm **10.34.9**.
- Docker Desktop/Engine with Docker Compose, running locally.
- Ports 4000 (API), 5173 (web) and 5432 (database) available.

## Local setup

```sh
source "$HOME/.nvm/nvm.sh"
nvm use
pnpm install --frozen-lockfile
pnpm env:init
pnpm db:up
pnpm db:migrate
pnpm db:check
pnpm dev
```

Visit http://127.0.0.1:5173. The frontend proxies `/api` to http://127.0.0.1:4000. Its footer reports service availability only after a real API/database check.

`env:init` creates a root `.env` with a cryptographically random local database password and mode 0600. It never overwrites an existing file or prints credentials. `.env.example` contains placeholders only. Never commit `.env`, wallet material or private inputs. The frontend does **not** load the root `.env`; only `VITE_API_URL` may be set in an ignored `apps/web/.env.local` for a public API origin when hosting separately. Never prefix credentials with `VITE_`.

The default database bind is `127.0.0.1:5432`. To change it, update `POSTGRES_PORT` and the port in `DATABASE_URL` in your ignored `.env`. If you change the API port, also update the Vite proxy and Playwright server URLs. Docker credentials initialize a new volume only; changing `.env` does not rotate an existing PostgreSQL user's password. Do not remove the volume to troubleshoot without deciding how to preserve its data.

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Generate/build libraries, then start API watch mode and Vite |
| `pnpm dev:api` / `pnpm dev:web` | Start one application |
| `pnpm build` | Generate Prisma and build packages/apps in workspace dependency order |
| `pnpm typecheck` | Prepare libraries and check application, package and test/config types |
| `pnpm lint` | Root/package lint plus frontend React lint |
| `pnpm test` | Prepare libraries and run Vitest API/shared/web tests |
| `pnpm test:integration` | Build and verify compiled API health/version, database failure and graceful shutdown |
| `pnpm test:e2e` | Build, start production API and Vite preview, run Playwright |
| `pnpm start:api` | Run the compiled API (build first) |
| `pnpm db:up` | Start PostgreSQL and wait for health |
| `pnpm db:status` | Inspect the Compose service |
| `pnpm db:migrate` | Apply checked-in migrations |
| `pnpm db:generate` | Generate the ignored Prisma client |
| `pnpm db:check` | Execute a real SQL query and query the migrated model |
| `pnpm db:down` | Stop/remove the container/network; retain the database volume |

Shared and database packages export compiled ESM and declarations. Changes to their source require `pnpm build:packages` (then restart the API if needed); application source itself is watched. No implicit deployment or database reset is performed.

## Reproducing the demonstration

[docs/DEMONSTRATION_REPRODUCTION.md](docs/DEMONSTRATION_REPRODUCTION.md) rebuilds the public demonstration index from a clean checkout **without any wallet**.
- **Offline:** the four recorded scenarios (Part 1).
- **With read-only access to public providers:** the real testnet M06-B3 tender and a newly obtained dual-chain verification (Part 2).

The historical result of the accepted index (37 / 37 VERIFIED at the run completed 2026-12-10 22:32:47Z) is preserved as sanitized public evidence in [docs/evidence/m06b3/](docs/evidence/m06b3/README.md). It is historical evidence, not new verification.

TenderShield is a competition MVP on test networks only:
- Midnight is authoritative.
- Cardano anchors audit-evidence digests.
- Cardano does not verify Midnight proofs.

## Verification

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm db:check
pnpm test:integration
PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright" pnpm exec playwright install chromium
PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright" pnpm test:e2e
```

The E2E suite requires the migrated database to be running and ports 4000/5173 free; it starts and stops its own application servers. Chromium binaries and test reports are ignored. Tests cover desktop (1440px), mobile (375px), narrow (320px), role navigation, reload/back navigation, not-found recovery, skip navigation and frontend-to-backend connectivity. A transport-failure test explicitly injects a failed health request. Unit tests stub only the database boundary; real connectivity is checked separately by `db:check` and E2E tests.

## API

- `GET /api/health`: readiness probe; HTTP 200 only if `SELECT 1` succeeds, otherwise sanitized HTTP 503.
- `GET /api/version`: public application version, independent of database readiness.
- Success: `{ "ok": true, "data": ... }`.
- Error: `{ "ok": false, "error": { "code": "...", "message": "..." }, "requestId": "..." }`.

Environment validation rejects invalid ports, database URLs and non-origin CORS entries. Logs allow only event name, generated request ID, response status and duration. Headers, payloads, query strings, connection strings and raw errors are excluded. SIGINT/SIGTERM close the HTTP server and database pool with a bounded shutdown deadline. CORS is an exact browser-origin allowlist, not authentication. M00 has no authenticated procurement endpoints.

## Workspace

```text
apps/web                 React + Vite + Tailwind frontend
apps/api                 Express REST API
packages/shared          Shared application contracts and Zod validation
packages/database        Prisma client, schema and migrations
infrastructure           Local PostgreSQL Compose configuration
tests/e2e                Playwright smoke and connectivity tests
.github/workflows        Least-privilege foundation CI
docs                     Architecture, requirements, security and evidence
```

The initial database model stores only application metadata. No tender lifecycle enforcement or authoritative procurement data is implemented. Blockchain modules are reserved for later milestones and must use verified official SDKs.

## Workflow and license

`main` holds stable, tested releases; `develop` integrates work; each milestone uses a feature branch. Each milestone uses a dedicated `feature/<milestone>-<description>` branch. Complete features enter `develop` through pull requests; only validated versions enter `main`. No force pushes or history rewrites. See [AGENTS.md](AGENTS.md) and [engineering decisions](docs/DECISIONS.md).

Licensed under the [Apache License, Version 2.0](LICENSE).
