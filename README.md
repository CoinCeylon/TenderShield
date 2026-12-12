# TenderShield

**Private bids. Transparent decisions. Verifiable trust.**

A Hybrid Blockchain-Based Privacy-Preserving and Verifiable Procurement Platform Using Cardano and Midnight. UniHack 2026 · Blockchain for Real-World Adoption.

## The problem and the approach

Public procurement needs two things that pull against each other:
- **Bid confidentiality.** Suppliers must not see competitors' amounts before the deadline.
- **Public accountability.** Anyone should be able to check that the published rules picked the winner.

Sealed paper bids and closed e-procurement systems ask everyone to trust the operator on both counts.

TenderShield splits the job across two test networks and the browser:

| Layer | Role |
| --- | --- |
| **Midnight Preview** (authoritative) | A Compact smart contract holds immutable tender rules, a frozen supplier registry and deadlines. It accepts salted bid commitments, checks each reveal against its commitment and the eligibility rules, and selects the winner deterministically. Procurement outcomes come from this contract. |
| **Cardano Preprod** (audit anchors) | Deterministic `TenderShield.audit.v1` digests of finalized Midnight evidence are anchored as label-65536 transaction metadata. An auditor can check that the evidence was published and has not changed since. |
| **Browser** | Supplier bid data stays in an encrypted browser vault (AES-GCM, passphrase-derived key via PBKDF2) until the supplier chooses to reveal. Auditors can recompute the evidence digests locally. |
| **PostgreSQL / API** | A non-authoritative public index and read-only REST API over chain evidence. It never decides an outcome. |

Cardano does **not** verify Midnight zero-knowledge proofs, and the anchoring is **not** a trustless bridge. **Dual-chain evidence verification** means that every audit event rebuilt from finalized Midnight evidence must match one sufficiently deep Cardano anchor.

**Scope.** TenderShield is a **competition MVP on test networks only** (UniHack 2026). It is not production software, holds no security certification, and has executed no mainnet transaction or payment.

## What is implemented

**Contract-enforced lifecycle.** The contract is `packages/contracts/midnight/src/procurement/procurement.compact`. The phases are Draft, Open (sealed submission), Reveal, Evaluated and Awarded, and they are enforced against ledger time and contract identities.

**Bid privacy.**
- A bid is submitted as a salted commitment. The amount and eligibility claims are not on chain until the supplier reveals them.
- **Revealed bids become public on the ledger by design.** Unrevealed bids are never disclosed.

**Deterministic winner selection.** The contract scans a fixed set of 16 slots and selects the lowest eligible revealed amount, using the earliest submission index on ties. Amounts are integer LKR cents. The browser runs a shared reference evaluator that shows whether it agrees with the contract; it never overrides the contract.

**Portals** (React):
- **Auditor:** totals, verification breakdown, provider status, and per-tender evidence timelines with Cardano anchors, observed depth and in-browser digest recomputation.
- **Buyer:** immutable rules, deadlines, registry, lifecycle and the contract-computed outcome, plus local draft preparation.
- **Supplier:** eligibility and deadline windows, the encrypted bid vault with backup, and reveal preparation from the vault.
- **Guided demo:** the four recorded scenarios.

**Live wallet workflow.** Lace is supported through the Midnight dApp connector. Browser transaction building and proving exist for the synthetic demonstration scenario, behind a scoped, time-limited demonstration grant.

**Submission is disabled in the default build.** The competition demonstration is read-only and needs no wallet. The grant is a client-side interlock, not an on-chain security boundary.

**Operator commands.** Local operator CLIs index public chain evidence (`index:register`, `index:sync`) and verify it (`verify:refresh`); all of them only read from the chains. Anchoring uses a single-worker, journalled coordinator that needs a local durable journal and a funded test wallet, and it is **not** part of the public demonstration.

## Demonstrated results

Two kinds of tender appear in the index, and they must not be confused:
- **4 recorded scenarios** (M02, 2026-12-07/08). They comprise 60 finalized Midnight Preview transactions and 33 audit events, all anchored on Cardano Preprod. The primary laptop scenario awards supplier B at LKR 16,500,000, and ineligible supplier C cannot reveal.
- **1 live synthetic tender, M06-B3** (2026-12-10). This is a synthetic demonstration run by the owner through Lace, **not an actual government procurement**. It comprises:
  - 8 finalized Midnight Preview transactions (deploy `de3cfc8b…9a73` to award `20d8348c…73cc`), 6 of which carry contract zero-knowledge proofs;
  - 4 audit events anchored by 4 Cardano Preprod transactions;
  - an AWARDED outcome to the synthetic supplier `41b59ae1…4917` at **LKR 16,500,000.00**.

| Result | Value | Date and nature |
| --- | --- | --- |
| Indexed tenders | 5 (4 recorded, 1 live synthetic) | Accepted index, 2026-12-10 |
| Midnight lifecycle actions | 68 | Accepted index |
| Audit events | 37 | Accepted index |
| Cardano anchors indexed | 38: 37 audit anchors (one per event) + 1 M01 feasibility anchor | Accepted index |
| Dual-chain verification | **37 / 37 VERIFIED** | Historical run `cached-13d9f7a0…`, completed 2026-12-10 22:32:47Z ([evidence package](docs/evidence/m06b3/README.md)) |
| Independent reconstruction | **37 / 37 VERIFIED**, same counts, all 4 M06-B3 anchor bindings equal to the accepted transactions | New run `live-cdff17d8…`, completed 2026-12-11 16:56:46Z, from a fresh clone with an isolated database and no wallet ([M06_EVIDENCE.md §21.24](docs/M06_EVIDENCE.md)) |
| M06-B3 lifecycle verification | 21 / 21 checks | `m06-lifecycle-verify.mjs`, recorded 2026-12-10 |
| Reconstruction browser checks | 22 / 22 | 2026-12-11, default submission-disabled build |

Verification results are point-in-time observations. Confirmation depths grow over time, and a new run records a new timestamp.

Full records: [status](docs/STATUS.md), [M06 evidence](docs/M06_EVIDENCE.md) (§19–§21), [M03](docs/M03_EVIDENCE.md), [M02](docs/M02_EVIDENCE.md) and [architecture](docs/ARCHITECTURE.md).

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

Then open the **Auditor** portal. To load the demonstration data (the four recorded scenarios, offline), run `pnpm index:setup` after `pnpm db:up`. For the full five-tender index, see [Reproducing the demonstration](#reproducing-the-demonstration).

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
| `pnpm index:setup` | Migrate, then import the tracked recorded snapshot (offline; four recorded scenarios) |
| `pnpm index:register …` | Register a deployed tender from public Midnight evidence; with `--apply --expect … --expect-sha256 …` it is pinned to a tracked report (read-only toward the chain) |
| `pnpm verify:refresh` | Run a new dual-chain verification from public Midnight and Cardano providers (read-only toward the chains) |

Shared and database packages export compiled ESM and declarations. Changes to their source require `pnpm build:packages` (then restart the API if needed); application source itself is watched. No implicit deployment or database reset is performed.

## Reproducing the demonstration

[docs/DEMONSTRATION_REPRODUCTION.md](docs/DEMONSTRATION_REPRODUCTION.md) rebuilds the public demonstration index from a clean checkout **without any wallet**, private key, journal or secret:
- **Part 1 (offline):** the four recorded scenarios: 4 tenders, 60 actions, 33 events, 34 anchors.
- **Part 2 (read-only public providers):** compile with Compact 0.36.1, pinned registration of M06-B3, then `pnpm verify:refresh`, giving 5 tenders, 68 actions, 37 events, 38 anchors and a **newly obtained** verification.

Part 2 was verified end to end on 2026-12-11 on macOS ARM64 (37 / 37). Linux, Windows and Intel macOS are untested, and the scripted compiler install supports macOS ARM64 only. Part 2 depends on the Midnight Preview and Koios providers being available.

The historical result of the accepted index (37 / 37 VERIFIED, run completed 2026-12-10 22:32:47Z) is preserved as sanitized public evidence in [docs/evidence/m06b3/](docs/evidence/m06b3/README.md), with a [manifest](docs/evidence/m06b3/MANIFEST.json) and [SHA-256 checksums](docs/evidence/m06b3/SHA256SUMS). Check them with `cd docs/evidence/m06b3 && shasum -a 256 -c SHA256SUMS`. This package is historical evidence, not new verification.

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

**Latest results** (develop CI [48960795235](https://github.com/CoinCeylon/TenderShield/actions/runs/48960795235), merge `5d223dc`, 2026-12-12):
- **Unit:** 485 passed and 3 skipped (shared 23, API 17, Cardano 146, coordinator 81, web 218 + 3 skipped).
- **Integration:** 26 coverage checks.
- **E2E:** 102 / 102.

The 3 skipped tests are 2 proving integrations and 1 live Preview read, all disclosed. Cache-dependent tests were not executed.

The E2E suite requires the migrated database to be running and ports 4000/5173 free; it starts and stops its own application servers. Chromium binaries and test reports are ignored. Tests cover desktop (1440px), mobile (375px), narrow (320px), role navigation, reload/back navigation, not-found recovery, skip navigation and frontend-to-backend connectivity. A transport-failure test explicitly injects a failed health request. Unit tests stub only the database boundary; real connectivity is checked separately by `db:check` and E2E tests.

## API

The API is public, read-only and unauthenticated. CORS is an exact origin allowlist, not authentication.
- `GET /api/health`: readiness probe; HTTP 200 only if `SELECT 1` succeeds, otherwise a sanitized HTTP 503.
- `GET /api/version`: the public application version, independent of database readiness.
- `GET /api/tenders`, `GET /api/tenders/:contract`, `GET /api/tenders/:contract/events`, `GET /api/tenders/:contract/verification`, `GET /api/audit/summary`: the public index and verification results.
- Success responses are `{ "ok": true, "data": ... }`. Errors are `{ "ok": false, "error": { "code": "...", "message": "..." }, "requestId": "..." }`.

Environment validation rejects invalid ports, database URLs and non-origin CORS entries. Logs contain only the event name, generated request ID, response status and duration. SIGINT and SIGTERM close the HTTP server and database pool within a bounded deadline. The web app's `/api` proxy is fixed at port 4000.

## Workspace

```text
apps/web                 React + Vite + Tailwind frontend
apps/api                 Express REST API
packages/shared          Shared application contracts and Zod validation
packages/database        Prisma client, schema and migrations
infrastructure           Local PostgreSQL Compose configuration
packages/contracts       Midnight Compact procurement contract, evidence and CLIs
packages/blockchain      Cardano audit layer and coordinator (index, verification)
tests/e2e                Playwright portal and verification-semantics tests
tests/integration        API, database and verification-coverage integration tests
.github/workflows        Least-privilege foundation CI
docs                     Architecture, requirements, security and evidence
```

The database stores a public index of chain evidence and coordination records. It never stores unrevealed amounts, private witnesses or opening secrets, and it never decides outcomes.

## Limitations and disclosures

- **EX-01:** standalone verification of a completed Midnight proof is not available for the pinned toolchain. Outcomes rely on observed canonical network execution.
- **EX-02:** deadline predicates are demonstrated locally and by timely public transactions. Exact UTC-boundary enforcement is not advertised.
- **Provider reliability:** a Midnight Preview HTTP 403 and a transport outage were observed and are not known to be resolved. There is a single Cardano provider (Koios).
- **Trust boundaries:**
  - the provider, address-history discovery and verified-cache validation boundaries;
  - the local durable-journal trust assumption for anchoring;
  - the Step 6 external stop-guard limitation.
- **Midnight fees:** a fee discrepancy is disclosed in the M06 evidence.
- **Tests:** cache-dependent tests were not executed, and 3 tests are skipped.
- **Dependencies and build:** 26 transitive tooling advisories were assessed; none is reachable from the web bundle. The build reports a bundle-size warning.
- **Reconstruction:** tested on macOS ARM64 only. The web `/api` proxy is fixed at port 4000.
- **Accessibility:** checked by role- and name-based tests only; there is no accessibility certification.
- **Operator workflow:** the operator commands are local CLIs. There is no hosted indexer, and anchoring needs a local journal and test wallet.

The full list is in [M06_EVIDENCE.md](docs/M06_EVIDENCE.md) §21.22.7, §21.25.4 and §21.26, and in [SECURITY.md](docs/SECURITY.md).

## Workflow and license

`main` holds stable, tested releases; `develop` integrates work; each milestone uses a feature branch. Each milestone uses a dedicated `feature/<milestone>-<description>` branch. Complete features enter `develop` through pull requests; only validated versions enter `main`. No force pushes or history rewrites. See [AGENTS.md](AGENTS.md) and [engineering decisions](docs/DECISIONS.md).

Licensed under the [Apache License, Version 2.0](LICENSE).
