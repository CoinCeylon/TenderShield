# BUILD M00 verification record

## Final integration checkpoint — 2026-12-02

M00 is integrated into `develop` and validated. [PR #1](https://github.com/CoinCeylon/TenderShield/pull/1) was merged on 2026-12-02 at 04:45 UTC using a regular merge commit, `cf4896b5d03128141287257fd20d856c51e0d81c`. All three feature commits are preserved. At the implementation integration checkpoint, local develop matched origin/develop and the working tree was clean. The feature branch remains at `6df25c767473b576e5f53ca2875d379b21a13f55`. Main remains unchanged at `2066563afefddb33a202f3ebbe144e8f41ae689f`.

| Evidence | Exact commit | Foundation CI result |
| --- | --- | --- |
| Implementation push | `2378cbf333eb8cf961443a35a515b93332286b42` | [46720150778](https://github.com/CoinCeylon/TenderShield/actions/runs/46720150778), completed / success |
| Documentation push | `6df25c767473b576e5f53ca2875d379b21a13f55` | [46811286349](https://github.com/CoinCeylon/TenderShield/actions/runs/46811286349), completed / success |
| PR #1 | `6df25c767473b576e5f53ca2875d379b21a13f55` | [46811769258](https://github.com/CoinCeylon/TenderShield/actions/runs/46811769258), completed / success |
| Integrated develop push | `cf4896b5d03128141287257fd20d856c51e0d81c` | [46812091835](https://github.com/CoinCeylon/TenderShield/actions/runs/46812091835), completed / success |

Integrated CI job `verify` (143224593119) passed every step, including frozen installation, environment initialization, PostgreSQL readiness, migration, type checking, lint, unit tests, builds, database query, compiled API integration, Chromium installation, E2E and cleanup. This is evidence for the merge commit itself, not an inference from feature CI.

M01 has not started. The implementation integration closeout made no additional documentation commit. The owner subsequently authorized this documentation-only closeout through `docs/m00-closeout` and a PR into develop, conditional on successful checks. No main promotion, branch deletion or application change is authorized.

The earlier sections below retain their historical scope and evidence; their pending-integration and authorization statements describe those earlier checkpoints, not the current state.

This record distinguishes implemented code from checks actually executed. Local acceptance verification is complete. Remote Foundation CI for `2378cbf333eb8cf961443a35a515b93332286b42` was independently verified as successful; see the closeout evidence below.

## Historical implementation and documentation closeout scope

Branch: `feature/m00-foundation`. Starting implementation checkpoint: `4b3a6308e770b176bb315cd6b6cb83ac170623a3`. The owner subsequently committed and pushed M00 as `2378cbf333eb8cf961443a35a515b93332286b42`. The owner subsequently authorized review, staging, commit and push of only the six closeout documentation files, plus inspection of the resulting CI and branch comparison. PR creation/merges, application/dependency/workflow changes, M01 work and deployments remain unauthorized.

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
| Sensitive data/generated artifact exclusion | Preliminary review found no confirmed leaks; dynamic-password pattern finding reviewed as a false positive; sensitive/generated paths ignored |
| Documentation matches implementation | Closeout review corrected stale Git/CI statements; owner reviewed and authorized the documentation checkpoint |

## Known verification constraints

The in-app Browser plugin still fails initialization because an internal browser-service module is missing. Standalone Playwright passed locally and remotely. The owner’s push triggered Foundation CI, which was inspected during closeout; this review did not dispatch or rerun a workflow. Evidence below applies to the exact tested commit, not to future commits or an unperformed merge.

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
At completion of the owner’s local acceptance, remote CI verification was pending. It is now verified below against the pushed implementation checkpoint.

Local functional acceptance criteria have passed.


## Historical implementation CI and pre-integration closeout — 2026-12-02

- Workflow: Foundation CI (`.github/workflows/ci.yml`), push event on `feature/m00-foundation`.
- Run ID: **46720150778**, attempt 1.
- Run URL: https://github.com/CoinCeylon/TenderShield/actions/runs/46720150778
- Commit: `2378cbf333eb8cf961443a35a515b93332286b42`.
- Status/conclusion: **completed / success**.
- Job: `verify`, ID **142903028409**, completed / success.
- Run created: 2026-12-02 00:24:17 Asia/Colombo (2026-12-01 18:54:17 UTC); run updated after completion: 00:26:17 Asia/Colombo.
- Evidence: authenticated `gh run list` for the exact SHA, GitHub job/step API and decoded job logs. The connector's commit-run lookup only covers PR-triggered runs, so the CLI was used to find this push run.

| Remote step | Actual result |
| --- | --- |
| Frozen-lockfile dependency installation | Success |
| Environment initialization | Success |
| PostgreSQL startup/readiness | Success; container healthy |
| Prisma migration | Success; initial migration applied |
| TypeScript | Success |
| ESLint | Success |
| Unit tests | Success; shared 12 + API 6 + web 3 = 21 |
| Production builds | Success |
| Database connectivity | Success; PostgreSQL and migrated Prisma schema verified |
| Compiled API integration | Success; health 200 and 503 scenarios, version 200, redacted logs and SIGTERM shutdown |
| Chromium installation | Success |
| Playwright E2E | Success; 12 tests passed in 10.6 seconds |
| Database cleanup | Success |
| Setup/post-job cleanup | Success |

No failed or skipped validation steps were found. No CI correction was needed. The remote logs independently confirm 33/33 unit/browser tests plus both compiled API integration scenarios. Existing local acceptance was not rerun during this documentation-only closeout.

### Repository comparison and local closeout validation

- `git status --short --branch`: clean on entry, correct feature branch/upstream.
- `git rev-parse HEAD` and live `git ls-remote`: local and remote feature tips match 2378cbf; main/develop remain 2066563.
- GitHub comparison develop...feature/m00-foundation: 2 ahead, 0 behind, 2 commits, 59 changed files; merge base equals develop at 2066563.
- `git merge-base --is-ancestor develop HEAD`: exit 0; no divergence or merge conflict at these tips. No actual merge was performed and no PR was created.
- `git diff --check`: passed for local closeout documentation edits.
- Preliminary credential review and owner acceptance remain as recorded above; this review does not upgrade them to a comprehensive security audit.

M00 is technically ready for PR review and integration approval at the verified implementation checkpoint. It is **not integrated** until a reviewed PR is actually merged into develop. The owner has reviewed and authorized the documentation checkpoint. Its new commit requires its own CI result; the run above proves only implementation commit 2378cbf. Report the new result in the PR text/closeout report without an unnecessary follow-up evidence commit. PR creation and merge still require explicit authorization.
