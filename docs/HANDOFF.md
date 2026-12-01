# TenderShield — Engineering Handoff

Updated 2026-12-02 (Asia/Colombo).

## Current checkpoint

M00 — Project Foundation.

Local implementation and functional acceptance have completed.
Remote CI and Git integration remain pending.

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

Complete M00 repository closeout:

- Review documentation.
- Review proposed staged files and credentials.
- Commit and push only after owner authorization.
- Verify remote GitHub Actions.
- Review and merge the pull request into develop.
- Record the integrated milestone checkpoint.

Do not modify main directly.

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
- Do not commit, push or merge without owner authorization.
- Preserve the approved architecture unless a documented feasibility
  result requires a reviewed change.

No blockchain functionality has been validated yet.
