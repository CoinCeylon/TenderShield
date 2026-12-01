# Engineering handoff

Updated 2026-12-01, Asia/Colombo.

Read AGENTS.md, PROJECT_OVERVIEW.md, ARCHITECTURE.md, REQUIREMENTS.md, SECURITY.md and STATUS.md. The current task establishes the Git branching strategy and updates documentation only. Branch creation and pushes were authorized and completed. Do not begin further application implementation. The owner subsequently authorized a documentation-only commit and push on `feature/m00-foundation`; no merge into `develop` or `main` is authorized.

## Resume locally

From the repository root:

```sh
source "$HOME/.nvm/nvm.sh"
nvm use
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm build
pnpm dev --host 127.0.0.1 --port 5173 --strictPort
```

The verification server was stopped after testing. Open http://127.0.0.1:5173 after restarting it. No database, credentials or wallet required for this frontend. Production SPA hosting will need fallback rewrites for /buyer, /supplier and /auditor; no deployment configured.

## Delivered files

Created: AGENTS.md; docs/PROJECT_OVERVIEW.md, RESEARCH.md, ARCHITECTURE.md, REQUIREMENTS.md, SECURITY.md, DECISIONS.md, ROADMAP.md, STATUS.md, HANDOFF.md; apps/web/src/components/Layout.tsx; apps/web/src/pages/Home.tsx and Portal.tsx.

Modified: root package.json, pnpm-workspace.yaml, pnpm-lock.yaml; apps/web/package.json, vite.config.ts, index.html, src/App.tsx, src/index.css and README.md. No existing source files deleted.

## Installed dependencies

New: react-router 7.18.7, tailwindcss 4.3.5 and @tailwindcss/vite 4.3.5. Installed existing scaffold dependencies, including React/React DOM 19.3.1, Vite 7.3.8 and TypeScript 5.9.3. All direct dependencies now use exact installed versions; consult manifests and pnpm-lock.yaml for the full list.

## Commands and evidence

- Inspected manifests, configuration, source, repository state and owner handoff.
- node --version; pnpm --version; source NVM; nvm use.
- pnpm install (initial non-TTY and restricted-network attempts failed, authorized retry succeeded).
- pnpm --filter @tendershield/web add --save-exact react-router@7.
- pnpm --filter @tendershield/web add -D --save-exact tailwindcss@4 @tailwindcss/vite@4.
- Explicitly pinned final manifest versions after the add commands retained ranges.
- pnpm view eslint@9.39.5 deprecated; pnpm view eslint-plugin-react-hooks@5.2.0 peerDependencies --json; pnpm view @eslint/js@10 version.
- pnpm install --offline; pnpm rebuild esbuild; pnpm install --offline --frozen-lockfile.
- pnpm --filter @tendershield/web exec tsc -b; pnpm --filter @tendershield/web lint; pnpm --filter @tendershield/web build; final root pnpm typecheck, pnpm lint, pnpm build all passed.
- pnpm dev --host 127.0.0.1 --port 5173 --strictPort; HTTP checks for routes and source modules passed after sandbox binding restriction was resolved.
- Browser tool bootstrap attempted; missing internal service module prevented browser verification.
- git status --short --branch; git diff --check (no tracked changes exist, so the latter does not validate untracked files).

## Outstanding follow-up

1. Browser QA: desktop/mobile layouts, all role links, back navigation, direct route loading, not-found route, skip link and keyboard focus; inspect browser console. HTTP checks are not a substitute.
2. Upgrade ESLint and its React Hooks plugin together; ESLint 9 currently emits an unsupported-version warning despite passing lint.
3. Continue remaining M00 only with new scope authorization. Then verify M01 official SDK/network/compiler compatibility before coding contracts.

No mocks, fabricated transaction IDs, credentials, backend or blockchain logic were introduced. Placeholder routes provide no access control. No deployment occurred. The foundation was subsequently committed and pushed as `2066563afefddb33a202f3ebbe144e8f41ae689f`.

## Branch setup handoff

- Official origin: https://github.com/CoinCeylon/TenderShield.git.
- `main` tracks `origin/main` and holds the stable foundation checkpoint.
- `develop` was created from `main`, pushed, and tracks `origin/develop`.
- `feature/m00-foundation` was created from `develop`, pushed, and tracks `origin/feature/m00-foundation`; this is the current branch.
- At branch creation, all three tips were `2066563afefddb33a202f3ebbe144e8f41ae689f`. The branching-strategy documentation checkpoint advances only the feature branch.
- Each milestone uses its own feature branch from `develop`. Completed features enter `develop` through pull requests; only validated versions enter `main`.
- No force pushes or history rewrites. Branch protection has not been configured by this task.
- Documentation checkpoint scope: AGENTS.md, docs/DECISIONS.md, docs/STATUS.md and docs/HANDOFF.md. Commit message: `docs: establish Git branching strategy and development workflow`.

Resume subsequent authorized M00 development on `feature/m00-foundation`. The earlier typecheck/lint/build passes describe the foundation checkpoint; no application tests were rerun for this documentation-only task.
