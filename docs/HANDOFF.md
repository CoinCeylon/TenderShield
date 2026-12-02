# TenderShield — Engineering Handoff

Updated 2026-12-02 (Asia/Colombo).

## Current checkpoint

M00 — Project Foundation.

M00 is integrated into `develop` and validated. [PR #1](https://github.com/CoinCeylon/TenderShield/pull/1) was merged on 2026-12-02 at 04:45 UTC using a regular merge commit, `cf4896b5d03128141287257fd20d856c51e0d81c`. All three feature commits are preserved. At the implementation integration checkpoint, local develop matched origin/develop and the working tree was clean. The feature branch remains at `6df25c767473b576e5f53ca2875d379b21a13f55`. Main remains unchanged at `2066563afefddb33a202f3ebbe144e8f41ae689f`.

| Evidence | Exact commit | Foundation CI result |
| --- | --- | --- |
| Implementation push | `2378cbf333eb8cf961443a35a515b93332286b42` | [46720150778](https://github.com/CoinCeylon/TenderShield/actions/runs/46720150778), completed / success |
| Documentation push | `6df25c767473b576e5f53ca2875d379b21a13f55` | [46811286349](https://github.com/CoinCeylon/TenderShield/actions/runs/46811286349), completed / success |
| PR #1 | `6df25c767473b576e5f53ca2875d379b21a13f55` | [46811769258](https://github.com/CoinCeylon/TenderShield/actions/runs/46811769258), completed / success |
| Integrated develop push | `cf4896b5d03128141287257fd20d856c51e0d81c` | [46812091835](https://github.com/CoinCeylon/TenderShield/actions/runs/46812091835), completed / success |

Integrated CI job `verify` (143224593119) passed every step, including frozen installation, environment initialization, PostgreSQL readiness, migration, type checking, lint, unit tests, builds, database query, compiled API integration, Chromium installation, E2E and cleanup. This is evidence for the merge commit itself, not an inference from feature CI.

M01 has not started. The implementation integration closeout made no additional documentation commit. The owner subsequently authorized this documentation-only closeout through `docs/m00-closeout` and a PR into develop, conditional on successful checks. No main promotion, branch deletion or application change is authorized.

Read AGENTS.md, STATUS.md, ROADMAP.md, ARCHITECTURE.md,
REQUIREMENTS.md, SECURITY.md, DECISIONS.md and M00_VERIFICATION.md
before further work.

## Resume locally

From the repository root:

```sh
source "$HOME/.nvm/nvm.sh"
nvm use
pnpm install --frozen-lockfile
pnpm env:init
pnpm db:up
pnpm db:migrate
pnpm dev
```

The environment initialization script preserves an existing .env.

The current development machine uses PostgreSQL port 5433 because
port 5432 is occupied. Fresh installations default to 5432.

Frontend: http://127.0.0.1:5173
API: http://127.0.0.1:4000

## Verification commands

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm db:check
pnpm test:integration
pnpm exec playwright install chromium
pnpm test:e2e
```

All listed commands passed locally during M00 acceptance.
Unit tests: 21/21.
Browser E2E: 12/12.
Both compiled API integration scenarios passed.

## Immediate task

Integrate this documentation through the authorized docs/m00-closeout PR after successful checks; no direct develop commit or push is authorized. See M01_HANDOFF.md for the complete next-milestone handoff. M01 remains unstarted.

## Next milestone: M01 — Blockchain Feasibility

After M00 integration and explicit owner authorization:

1. Create feature/m01-blockchain from updated develop.
2. Verify official Midnight and Cardano documentation.
3. Establish a compatible Apple Silicon development environment.
4. Pin compatible compiler, SDK, proof server and network versions.
5. Compile a minimal Compact contract.
6. Generate a genuine zero-knowledge proof.
7. Deploy and execute the contract on a supported test network.
8. Submit and independently verify a genuine Cardano metadata transaction.
9. Investigate contract deadline and authorization capabilities.
10. Record actual evidence, technical limitations and reproducible commands.

M01 is a feasibility milestone, not full TenderShield contract
implementation.

## Restrictions

- Test networks only.
- Never expose private keys, seed phrases, API credentials or bid secrets.
- Never fabricate proofs, transactions or test results.
- Do not introduce paid resources or production deployments.
- Do not begin M02 until M01 feasibility has been reviewed.
- Do not stage, commit, push, create/merge PRs or delete branches without owner authorization.
- Preserve the approved architecture unless a documented feasibility
  result requires a reviewed change.

No blockchain functionality has been validated yet.
