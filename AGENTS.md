# TenderShield engineering instructions

Read docs/STATUS.md and docs/HANDOFF.md before work; consult the requirements, architecture, security, decisions and research documents for context.

- Scope: modular pnpm monorepo; preserve Node 22.23.5, pnpm 10.34.9 and TypeScript 5.9.3. Load NVM and use .nvmrc.
- Keep strict TypeScript. Pin new direct dependencies and maintain pnpm-lock.yaml. Do not commit or push without explicit owner approval.
- Preserve existing user files. No destructive commands, OS changes, outside-project edits, paid resources or production deployment without approval.
- Current authorization: M00 integration is complete and validated at `cf4896b5d03128141287257fd20d856c51e0d81c`. The owner authorized the documentation-only `docs/m00-closeout` commit/push and PR into develop, with a regular merge only after successful checks and required reviews. No application work or main promotion is authorized. M01 has not started and requires separate owner authorization.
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
