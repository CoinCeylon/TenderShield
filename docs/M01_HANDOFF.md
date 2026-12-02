# M01 engineering handoff

Prepared 2026-12-02. This handoff does not authorize starting M01. Repository path: docs/M01_HANDOFF.md.

## Verified M00 integration

M00 is integrated into `develop` and validated. [PR #1](https://github.com/CoinCeylon/TenderShield/pull/1) was merged on 2026-12-02 at 04:45 UTC using a regular merge commit, `cf4896b5d03128141287257fd20d856c51e0d81c`. All three feature commits are preserved. At the implementation integration checkpoint, local develop matched origin/develop and the working tree was clean. The feature branch remains at `6df25c767473b576e5f53ca2875d379b21a13f55`. Main remains unchanged at `2066563afefddb33a202f3ebbe144e8f41ae689f`.

| Evidence | Exact commit | Foundation CI result |
| --- | --- | --- |
| Implementation push | `2378cbf333eb8cf961443a35a515b93332286b42` | [46720150778](https://github.com/CoinCeylon/TenderShield/actions/runs/46720150778), completed / success |
| Documentation push | `6df25c767473b576e5f53ca2875d379b21a13f55` | [46811286349](https://github.com/CoinCeylon/TenderShield/actions/runs/46811286349), completed / success |
| PR #1 | `6df25c767473b576e5f53ca2875d379b21a13f55` | [46811769258](https://github.com/CoinCeylon/TenderShield/actions/runs/46811769258), completed / success |
| Integrated develop push | `cf4896b5d03128141287257fd20d856c51e0d81c` | [46812091835](https://github.com/CoinCeylon/TenderShield/actions/runs/46812091835), completed / success |

Integrated CI job `verify` (143224593119) passed every step, including frozen installation, environment initialization, PostgreSQL readiness, migration, type checking, lint, unit tests, builds, database query, compiled API integration, Chromium installation, E2E and cleanup. This is evidence for the merge commit itself, not an inference from feature CI.

M01 has not started. The implementation integration closeout made no additional documentation commit. The owner subsequently authorized this documentation-only closeout through `docs/m00-closeout` and a PR into develop, conditional on successful checks. No main promotion, branch deletion or application change is authorized.

## Local acceptance and evidence limits

The owner completed local acceptance after the implementation agent was interrupted: frozen installation, all type checks, lint, production builds, PostgreSQL readiness and migrated Prisma queries passed; 21 unit tests, 12 responsive browser tests and two compiled API integration scenarios passed. See docs/M00_VERIFICATION.md for the original execution record. These local checks were not rerun during integration closeout. Remote CI independently validated the feature, PR and integrated commit as listed above.

Pre-merge checks confirmed the expected head, unchanged base 2066563, three feature commits and 60 changed files, no merge conflict, successful checks, and no outstanding review comments/requests. Develop had no active branch rules/protection; no requirement was bypassed. The regular merge has parents 2066563 and 6df25c7. Ancestry checks include branching docs 4b3a630, implementation 2378cbf and documentation 6df25c7.

## Current architecture

Five pnpm workspace projects: root, apps/web, apps/api, packages/database and packages/shared. TypeScript ESM modular monolith; database/shared build before consumers and Prisma generation precedes builds.

- Web: React/Vite/Tailwind/React Router; landing and public Buyer/Supplier/Auditor placeholders, responsive navigation and validated service status. Vite proxies /api to the API. No authentication or wallet connection.
- API: Express; GET /api/health executes a real SQL readiness query (200/503), GET /api/version is database-independent. Zod environment validation, exact CORS allowlist, bounded JSON, sanitized errors, request IDs, log allowlist and bounded graceful shutdown.
- Database: localhost PostgreSQL 16 through Docker Compose, persistent named volume and health check; Prisma ESM client and PostgreSQL adapter. Only AppMetadata and its initial migration exist. No private bids or authoritative procurement outcomes.
- Shared: public application/role/lifecycle/API types and Zod validation; canonical integer-string amounts. No procurement evaluation enforcement.
- Tests: Vitest, compiled API healthy/unavailable database tests, Playwright desktop/mobile/narrow tests; Foundation CI with contents:read permissions.
- Planned contract/blockchain/coordinator directories are not implemented functionality. Midnight is the intended authority, Cardano the independent audit anchor, PostgreSQL indexing/coordination only. Cardano anchors do not verify Midnight proofs; coordination is not a trustless bridge.

## Environment and reproducibility

Verified M00 environment: macOS ARM64; Node 22.23.5, npm 10.9.9, pnpm 10.34.9, TypeScript 5.9.3, Docker Desktop 29.8.0, Compose 5.5.1, PostgreSQL 16.16. These are recorded M00 versions, not a fresh assertion about future machines. CI runs on Ubuntu. PostgreSQL image digest: sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d.

Load NVM and use .nvmrc, then run:

```sh
pnpm install --frozen-lockfile
pnpm env:init
pnpm db:up
pnpm db:migrate
pnpm db:check
pnpm dev
```

Existing ignored .env is preserved by env:init; it creates random local credentials without printing them. Local PostgreSQL uses 5433 because 5432 was occupied; fresh defaults use 5432. Web is 127.0.0.1:5173, API 127.0.0.1:4000. Shared library changes require rebuilding packages. Production hosting needs SPA fallback and API proxy/origin configuration.

Validation commands: pnpm typecheck, pnpm lint, pnpm test, pnpm build, pnpm db:check, pnpm test:integration, pnpm exec playwright install chromium, pnpm test:e2e. Use pnpm db:down for normal database shutdown; preserve persistent data.

Exact direct manifest versions follow. Transitive versions/integrities are pinned in pnpm-lock.yaml; workspace:* references local private packages at 0.1.0.

### tendershield

| Dependency | Version | Kind |
| --- | --- | --- |
| `@types/node` | `22.20.7` | devDependencies |
| `typescript` | `5.9.3` | devDependencies |
| `@eslint/js` | `9.39.5` | devDependencies |
| `eslint` | `9.39.5` | devDependencies |
| `typescript-eslint` | `8.74.0` | devDependencies |
| `globals` | `16.5.0` | devDependencies |
| `vitest` | `5.1.2` | devDependencies |
| `@playwright/test` | `1.65.1` | devDependencies |

### @tendershield/api

| Dependency | Version | Kind |
| --- | --- | --- |
| `@tendershield/shared` | `workspace:*` | dependencies |
| `@tendershield/database` | `workspace:*` | dependencies |
| `express` | `5.3.0` | dependencies |
| `cors` | `2.8.6` | dependencies |
| `zod` | `4.6.7` | dependencies |
| `@types/express` | `5.0.6` | devDependencies |
| `@types/cors` | `2.8.19` | devDependencies |
| `tsx` | `4.23.15` | devDependencies |

### @tendershield/web

| Dependency | Version | Kind |
| --- | --- | --- |
| `react` | `19.3.1` | dependencies |
| `react-dom` | `19.3.1` | dependencies |
| `react-router` | `7.18.7` | dependencies |
| `@tendershield/shared` | `workspace:*` | dependencies |
| `@eslint/js` | `9.39.5` | devDependencies |
| `@tailwindcss/vite` | `4.3.5` | devDependencies |
| `@types/react` | `19.3.3` | devDependencies |
| `@types/react-dom` | `19.3.0` | devDependencies |
| `@vitejs/plugin-react` | `5.2.0` | devDependencies |
| `eslint` | `9.39.5` | devDependencies |
| `eslint-plugin-react-hooks` | `5.2.0` | devDependencies |
| `eslint-plugin-react-refresh` | `0.4.26` | devDependencies |
| `globals` | `16.5.0` | devDependencies |
| `tailwindcss` | `4.3.5` | devDependencies |
| `typescript` | `5.9.3` | devDependencies |
| `typescript-eslint` | `8.74.0` | devDependencies |
| `vite` | `7.3.8` | devDependencies |

### @tendershield/database

| Dependency | Version | Kind |
| --- | --- | --- |
| `@prisma/client` | `7.10.1` | dependencies |
| `@prisma/adapter-pg` | `7.10.1` | dependencies |
| `prisma` | `7.10.1` | devDependencies |

### @tendershield/shared

| Dependency | Version | Kind |
| --- | --- | --- |
| `zod` | `4.6.7` | dependencies |

## M01 scope and proposed acceptance criteria

M01 is blockchain feasibility, not full procurement implementation. After explicit authorization, create feature/m01-blockchain from freshly synchronized develop. Do not create it during this closeout. Recheck AGENTS.md and the owner's current authorization before starting.

1. Research official Midnight/Compact/SDK/proof-server/wallet/network and Cardano Mesh/Blockfrost/preprod documentation. Record dated source URLs and an exact compatible version matrix, including ARM64 support. No blockchain versions are selected by this handoff; do not invent APIs or reuse unverified assumptions.
2. Establish reproducible Apple Silicon-compatible tooling within the authorized project scope. Document any unsupported component or workaround before changing approved architecture. Do not change global system settings or incur charges.
3. Compile a minimal Compact contract with the pinned toolchain; retain source and sanitized reproducible build evidence.
4. Generate a genuine zero-knowledge proof using the supported local proof server and verify it using documented tooling. Include a meaningful invalid-input/proof rejection test where supported; distinguish compilation, proving and network execution.
5. Deploy and execute the minimal contract on a currently supported Midnight test network. Record network identity, contract identifier, real transaction identifiers and independently observable confirmation/state evidence. A mock, local simulation or submitted-but-unconfirmed transaction does not satisfy this criterion.
6. Submit a genuine Cardano preprod metadata transaction using the approved stack and independently retrieve/verify the confirmed payload. Document metadata encoding/size restrictions, network identity and real transaction evidence; never publish wallet credentials.
7. Experimentally validate contract time/deadline and caller/buyer authorization capabilities. Record guarantees, limitations, reproducible checks and implications for immutable rules, late actions, replay and bidder identity. Do not promise enforcement unsupported by evidence.
8. Preserve all M00 regression checks. Record commands, actual outcomes, unresolved blockers and security limitations in engineering documentation. Report feasibility failures honestly and obtain architecture review for changes. M01 acceptance and subsequent M02 work require owner review.

Out of scope: full tender lifecycle, production authentication, winner evaluation, production deployments, full cross-chain coordinator, M02 implementation and promotion to main.

## Required engineering documents

Read AGENTS.md, README.md, docs/STATUS.md, docs/HANDOFF.md, docs/ROADMAP.md, docs/ARCHITECTURE.md, docs/REQUIREMENTS.md, docs/SECURITY.md, docs/DECISIONS.md, docs/RESEARCH.md, docs/PROJECT_OVERVIEW.md, docs/M00_VERIFICATION.md and the historical docs/M00_PULL_REQUEST.md. Earlier integration-pending statements inside explicitly historical sections describe their original checkpoints. Preserve historical decision records; add new evidence rather than rewriting their history.

## Known limitations and deferred maintenance

ESLint 9 coordinated major upgrade remains deferred; upstream Zod PURE warnings are non-blocking. In-app Browser initialization failed, while standalone Playwright passed. Branch protection is not configured. The preliminary 75-file credential scan found no confirmed leaks (dynamic random password generation was a reviewed false positive); this is not a full security audit. No authentication, procurement logic, contracts, wallet operations, genuine chain transactions or proofs have been implemented or validated. Blockchain tooling/network availability, compatible versions and test funding remain M01 prerequisites to verify, not established facts.

## Security and authorization boundaries

Use test networks only and no paid resources. Keep keys, seed phrases, API credentials, private witnesses and opening secrets in appropriate ignored local storage; never include them in Git, logs, screenshots, CI output or VITE_ variables. Never place unrevealed amounts/witnesses/opening secrets in the central database. Use integer monetary values and deterministic submission-order ties in later procurement work. Proofs validate supplied predicates, not real-world credentials. Label placeholders and partial/unconfirmed anchoring honestly.

No M01 work is authorized by this handoff. Future implementation, dependency/tool installation and test-network actions must follow the next conversation's authorization. Commits, pushes, PR creation/merges and main promotion require explicit authorization; never force push, rewrite history, delete branches or bypass CI/review requirements. Do not start M02 before feasibility review.

## Documentation integration and next starting checkpoint

This documentation-only change updates six M00 documents and adds this handoff on docs/m00-closeout. The owner authorized commit, push and a PR into develop; merge requires successful checks and required reviews. Historical engineering decisions remain unchanged. Foundation CI has no docs/** push trigger; the PR into develop and subsequent develop merge each require their own observed CI result. The implementation CI table above does not establish those future results.

After documentation integration and successful post-merge CI, use the exact resulting develop merge SHA recorded in the final closeout report as the M01 starting checkpoint. Fetch and fast-forward develop, verify that SHA and a clean tree, then create feature/m01-blockchain only under new explicit authorization. Do not start from the older implementation checkpoint if it omits this handoff.
