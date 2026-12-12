# Engineering decisions

## Owner-approved M01 closeout / M02 architecture — 2026-12-06

M01 is conditionally accepted subject to final validation and integration, with approved EX-01/EX-02 in M01_ACCEPTANCE_EXCEPTIONS.md. M02_ENGINEERING_CONTRACT.md is the authoritative approved specification; *_PROPOSED.md documents are historical. M02_HANDOFF.md contains implementation order and acceptance gates. No M02 implementation has started.

Approved decisions: one Midnight contract per tender; frozen 16-supplier buyer-approved test registry with manual credential/Sybil trust; secret-possession authorization; v2 domain/network/contract/tender/supplier-bound persistentCommit; independent 32-byte nonces; integer LKR cents; public amounts immediately on accepted reveal; immutable deadlines; all-slot deterministic amount/index selection; buyer acknowledgment only of computed winner; draft-only cancellation; deployment verification and finalized maintenance revocation before official-client publication. The publication gate remains a client trust boundary, not demonstrated contract self-verification. Withholding/selective reveal and buyer non-acknowledgment remain liveness limitations.

Retain the modular architecture and exact dependency pins. Midnight is authoritative; PostgreSQL holds public indexing/coordination data; Cardano uses a replaceable provider boundary for asynchronous digest anchors, not proof verification or a trustless bridge. Private inputs remain user-controlled and locally proved; authenticated encrypted storage/backup needs implementation and tests before secure-application claims. Authoritative contract-context address support and 16-slot proof performance must be validated in M02; unsupported binding requires review, not caller-provided substitution. Historical decisions below remain preserved.

Date: 2026-12-01 (Asia/Colombo).

| Decision | Rationale and status |
| --- | --- |
| Modular monolith in pnpm workspace | Owner-approved architecture; initially only web/root manifests existed; M00 now adds API/shared/database. |
| Midnight authoritative; Cardano audit anchors | Target architecture, subject to M01 feasibility. Coordination is application-level, not a trustless bridge. |
| Lowest eligible revealed bid; submission-order tie break | Target deterministic policy. Use integer money; public valid bid amounts after reveal. |
| Tailwind official Vite plugin | Minimal supported frontend integration; no PostCSS layer required. |
| React Router declarative routes | Shared layout and honest role placeholders without backend dependencies. |
| No shadcn/ui yet | Current navigation and informational content do not require complex UI primitives. |
| Exact new dependency versions and lockfile | Reproducibility; maintain approved React 19/Vite 7 major versions. |
| No backend, wallet or transaction simulation | Original frontend-only scope is superseded by the M00 authorization below; blockchain guarantees still require validated integrations. |

Commitment encoding, contract deadlines, authorization and test-network versions are deliberately unresolved until M01 evidence exists.

## M00 verification decisions

- Retain ESLint 9.39.5 temporarily: deprecated by npm, but the scaffold's React Hooks 5.2.0 peer range stops at ESLint 9. Coordinated upgrade is documented debt, not a claim of current support.
- Allow only esbuild dependency build scripts through pnpm workspace configuration; do not globally allow dependency scripts.
- Keep original unused starter assets/App.css to preserve existing files; they are not imported by the new landing page.
- Use React Router 7.18.7 declarative routing; no server rendering or framework migration. Styling follows the official Tailwind Vite integration.

## Git branching strategy — 2026-12-01

Owner-approved workflow: `main` → `develop` → milestone feature branches. `main` holds stable, tested versions; `develop` integrates completed work. Each milestone starts a dedicated feature branch from `develop`, with completed work merged back through a pull request. Only validated integration versions are merged into `main`. Force pushes and history rewrites are prohibited.

Created `develop` from the foundation checkpoint on `main`, then `feature/m00-foundation` from `develop`; both branches track their matching branches on `origin` at https://github.com/CoinCeylon/TenderShield.git. Continue subsequent authorized work on `feature/m00-foundation`.

This records a workflow policy; repository branch-protection settings were not configured. No further application implementation is authorized by the branch-setup task.

## BUILD M00 implementation decisions

The owner subsequently authorized completion of M00 on `feature/m00-foundation`, with no staging/commit/push/merge and no M01 work. This supersedes the earlier branch-setup-only scope.

- Express 5 with TypeScript ESM; application factory separates request handling from network/process startup. Native Node environment-file support avoids another runtime dependency.
- Health means database readiness, not just HTTP liveness: execute `SELECT 1` and return 503 on failure. Version is database-independent. CORS allows explicit origins only; it is not authentication.
- Log allowlist excludes raw errors and all request-controlled bodies, headers, URLs and query parameters. Configuration errors identify invalid fields without showing input values. Shutdown drains HTTP and disconnects Prisma, with a 10-second bound.
- Prisma CLI/client/adapter pinned together at 7.10.1, using the documented `prisma-client` ESM generator and PostgreSQL driver adapter. TypeScript rewrites generated relative `.ts` imports for compiled Node execution. Generated client is ignored and regenerated before builds.
- PostgreSQL 16 runs locally through Compose, binds only 127.0.0.1 and uses persistent named storage plus a health check. `env:init` generates local random credentials without printing or overwriting them.
- Initial `AppMetadata` schema supports foundation metadata only. No bid inputs or authoritative outcomes are stored. Checked-in SQL migration is applied using `migrate deploy`.
- Shared Zod contracts define public metadata, lifecycle/role values and API responses. Money is represented as canonical integer strings at JSON boundaries; no evaluation/eligibility logic implemented in M00.
- pnpm topological builds follow workspace dependencies: database/shared before API/web. Development builds shared libraries once; changes there require rebuilding. No task orchestration dependency added.
- Vitest for package/API/web-client tests, Playwright for real browser connectivity and navigation at 1440, 375 and 320px widths. Explicit failure injection is limited to testing the service-unavailable UI.
- Keep ESLint 9 during M00 as requested; defer the coordinated major-version upgrade. CI uses read-only contents permissions and does not persist checkout credentials.

- PostgreSQL image pinned by digest `sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d` (tested server 16.16). The local machine already occupied 5432, so only ignored `.env` was changed to 5433; portable defaults remain 5432.
- Standalone Playwright is used because the in-app Browser service cannot initialize. Browser binaries are installed inside ignored `.playwright/`, not through a global system change.
- Production builds report two harmless upstream Zod PURE-comment warnings. Rollup removes those comments; no dependency source is patched and warnings are not hidden.


## M00 closeout decisions — 2026-12-02

- Retain the validated dependency versions for the current milestone.
- Defer the coordinated ESLint major-version upgrade.
- Record the non-blocking upstream Zod optimization warnings.
- Standalone Playwright completed successfully after the owner
  installed Chromium in the standard macOS Playwright cache.
- Local PostgreSQL uses port 5433 because port 5432 is occupied.
  Portable configuration defaults remain unchanged.
- All 21 unit tests and 12 browser E2E tests passed.
- Both compiled API integration scenarios passed.
- The credential-pattern finding in scripts/init-env.mjs is a
  reviewed false positive involving dynamically generated credentials.
- Remote CI must not be reported as passed until GitHub confirms it.
- Procurement contracts, wallet integration and blockchain guarantees
  remain unimplemented and require M01 feasibility validation.
