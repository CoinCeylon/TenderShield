# BUILD M00 verification record

This record distinguishes implemented code from checks actually executed. Local acceptance verification is complete. Remote CI remains pending.

## Scope

Branch: `feature/m00-foundation`. Starting checkpoint: `4b3a6308e770b176bb315cd6b6cb83ac170623a3`. No staging, commits, pushes, merges, M01 work or deployments authorized.

## Environment and sources

- Node 22.23.5 via NVM; pnpm 10.34.9.
- Docker Desktop 29.8.0 / Compose 5.5.1 on macOS ARM64. Desktop was stopped and was started using `docker desktop start`; no global configuration changed.
- Prisma 7.10.1 supports Node ^22.12 and TypeScript 5.4+, including the approved runtime/compiler. ESM generator with the PostgreSQL driver adapter; no hosted database service used.
- Official references: [Prisma system requirements](https://www.prisma.io/docs/orm/v7/reference/system-requirements), [generator configuration](https://www.prisma.io/docs/orm/v7/prisma-schema/overview/generators), [Prisma config API](https://www.prisma.io/docs/orm/v7/reference/prisma-config-reference), [PostgreSQL connector](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql), [Express error handling](https://expressjs.com/en/guide/error-handling/), [Vitest requirements](https://vitest.dev/guide/), [Playwright web servers](https://playwright.dev/docs/test-webserver), [Compose readiness](https://docs.docker.com/compose/how-tos/startup-order/).
- LICENSE downloaded verbatim from https://www.apache.org/licenses/LICENSE-2.0.txt.

## Acceptance results

| Criterion | Result |
| --- | --- |
| Frozen-lockfile installation | Passed; pnpm reports lockfile up to date |
| All package/application/tool type checks | Passed for API, web, database, shared and tool/test configs |
| Frontend/backend production builds | Passed, including dependent libraries and generated Prisma client |
| Lint | Passed, including scripts/tests and frontend React rules |
| Unit tests | 21 passed: shared 12, API 6, frontend health client 3 |
| PostgreSQL 16 starts and is healthy | Passed, 16.16, loopback 127.0.0.1:5433 locally |
| Genuine SQL and migrated Prisma query | Passed: SELECT 1 and AppMetadata.count() after migration |
| Production API health/version | Passed: health/version 200; unavailable database health 503, version 200; SIGTERM exit 0 and redacted logs in both scenarios |
| Browser-to-API-to-PostgreSQL connectivity | Passed on desktop, mobile and narrow viewports |
| Responsive/navigation Playwright checks | Passed; 12/12 tests in 9.5 seconds |
| Sensitive data/generated artifact exclusion | Passed for current Git candidates; .env mode 0600 and ignored; no local password or credential patterns in candidates |
| Documentation matches implementation | Updated during M00 closeout; final repository review pending |

## Known verification constraints

The in-app Browser plugin still fails initialization because an internal browser-service module is missing. Standalone Playwright is configured as the requested alternative. GitHub Actions is configured but cannot be claimed to have run remotely without a pushed workflow and actual CI results. No remote CI run is authorized by this task.

## Direct dependency versions

### tendershield

| Dependency | Exact version | Kind |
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

| Dependency | Exact version | Kind |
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

| Dependency | Exact version | Kind |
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

| Dependency | Exact version | Kind |
| --- | --- | --- |
| `@prisma/client` | `7.10.1` | dependencies |
| `@prisma/adapter-pg` | `7.10.1` | dependencies |
| `prisma` | `7.10.1` | devDependencies |

### @tendershield/shared

| Dependency | Exact version | Kind |
| --- | --- | --- |
| `zod` | `4.6.7` | dependencies |

Transitive versions and integrity hashes are captured by pnpm-lock.yaml. Workspace dependencies use workspace:* and are not registry packages.

## Commands executed and observed issues

- Read engineering guidance and verified clean `feature/m00-foundation` at the expected starting checkpoint.
- Loaded NVM with `source "$HOME/.nvm/nvm.sh" && nvm use`; inspected npm version/engine metadata before pinning dependencies.
- `docker desktop start`; `pnpm install`; downloaded the complete Apache license with curl.
- `pnpm env:init`; `pnpm db:up`; `pnpm db:migrate`; `pnpm db:check`; `pnpm db:status`. Docker image/server inspection recorded the pinned digest and PostgreSQL 16.16.
- Initial PostgreSQL bind on 5432 failed because the port was occupied. Updated only ignored `.env` to 5433; restart/migration/query passed. Container recreation for the pinned image retained the existing named volume.
- `pnpm typecheck` initially found an inferred Express return type unsuitable for declarations; added an explicit Express return type. All checks passed afterward.
- API tests exposed a throwing invalid-URL refinement; guarded URL construction with URL.canParse. A default-port test had a 400/4000 typo and was corrected. All 21 tests subsequently passed.
- `pnpm install --frozen-lockfile`; `pnpm typecheck`; `pnpm lint`; `pnpm test`; `pnpm build` passed. Explicit Vitest configs were then validated with `pnpm exec tsc -p tsconfig.tools.json`, `pnpm lint` and `pnpm -r --if-present test`.
- `pnpm test:integration` built and launched the compiled API twice: real database health 200 and intentionally unreachable database health 503. Version 200, safe logs and bounded SIGTERM shutdown passed in both runs.
- `pnpm dev` started the API watch process and Vite. HTTP checks returned 200 for health/version directly at port 4000 and through Vite port 5173. Stopped the owned development processes afterward.
- `PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright" pnpm exec playwright install chromium` installs only project-local browser files. An early attempt before pnpm had finished linking reported command not found; rerun after installation proceeded.
- npm/Docker/browser downloads were slow and retried transient connection failures. ESLint 9 deprecation remains intentionally deferred. Vite builds emit two upstream Zod PURE-comment warnings; comments are stripped by Rollup and builds succeed.

No tests, transaction IDs or proofs were fabricated. No M01 blockchain work was performed.


## Final local acceptance verification — 2026-12-02

The owner independently reran the local acceptance commands after
the implementation agent was interrupted by its usage limit.

- Frozen-lockfile installation: passed across five workspace projects.
- TypeScript: passed across all implemented packages and tools.
- ESLint: passed.
- Unit tests: 21/21 passed.
- Production builds: passed.
- PostgreSQL connectivity and migrated schema: verified.
- Compiled API integration: both healthy and unavailable database
  scenarios passed, including safe logging and graceful shutdown.
- Playwright Chromium installation: completed in the standard
  macOS Playwright cache.
- Browser E2E: 12/12 passed across desktop, mobile and narrow layouts.
- Combined unit and browser tests: 33/33 passed.
- Preliminary credential scan: 75 text files scanned.
- One credential-pattern finding in scripts/init-env.mjs was reviewed
  and confirmed to be a false positive. The password is generated
  dynamically using randomBytes(32).
- Tested sensitive files and generated artifacts are ignored by Git.

The credential scan is not an exhaustive security audit.
GitHub Actions execution remains pending until the milestone is pushed.

Local functional acceptance criteria have passed.
