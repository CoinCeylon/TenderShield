# TenderShield engineering instructions

Read docs/STATUS.md and docs/HANDOFF.md before work; consult the requirements, architecture, security, decisions and research documents for context.

- Scope: modular pnpm monorepo; preserve Node 22.23.5, pnpm 10.34.9 and TypeScript 5.9.3. Load NVM and use .nvmrc.
- Keep strict TypeScript. Pin new direct dependencies and maintain pnpm-lock.yaml. Do not commit or push without explicit owner approval.
- Preserve existing user files. No destructive commands, OS changes, outside-project edits, paid resources or production deployment without approval.
- Current authorization (2026-12-08): M02 final conditional acceptance permits final review of PR #4, one documentation closeout commit on feature/m02-procurement-contract and its push to PR #4. After CI passes on the exact PR head, merge PR #4 into develop with a regular merge commit, fast-forward local develop, and verify post-merge CI on the exact integrated SHA. Retain the feature branch. Do not modify main, create an M03 branch or begin M03 implementation. No mainnet transactions, new wallets, unnecessary public test-network transactions, dependency upgrades without demonstrated need, or force pushes. Read docs/M02_EVIDENCE.md, docs/M01_ACCEPTANCE_EXCEPTIONS.md and docs/M03_HANDOFF.md. Earlier M00/M01 authorizations are historical; M03 requires separate approval.
- Midnight is intended to be authoritative; Cardano provides independent audit anchors, not proof verification or a trustless bridge. PostgreSQL must not decide outcomes.
- Verify official SDK documentation and compatibility before blockchain implementation. Do not invent APIs, proofs, transactions, or test results.
- Use test networks only. Label placeholders and illustrative data. Never present planned capabilities as implemented.
- Never store unrevealed amounts, private witnesses or opening secrets in the central database; never expose backend secrets through VITE_ variables. Never commit credentials or wallet secrets.
- Use integer amounts/bigint and deterministic submission-order tie breaking. Add meaningful tests for security-critical changes.
- Run relevant type checks, lint and builds; document actual results and limitations in STATUS.md and HANDOFF.md.
- Keep procurement rules immutable after publication; validate actual contract time and authorization capabilities in M01 before promising enforcement.

## Git branching strategy

- `main` contains stable, tested code; merge only validated versions into it.
- `develop` is the integration branch, created from `main`.
- Each implementation milestone uses a dedicated `feature/<milestone>-<description>` branch created from `develop`.
- Documentation closeout branch: `docs/m00-closeout`, based on validated `develop`. Return to synchronized `develop` after its authorized PR merge. Start future milestones on a dedicated feature branch only after authorization.
- Merge completed feature branches into `develop` through pull requests. Validate integration before promoting to `main`.
- Never force push or rewrite existing commit history.
- Branch creation/push authorization does not grant blanket authorization for future commits, pushes or merges; follow the owner's current task scope.
