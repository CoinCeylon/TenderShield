# TenderShield frontend

React 19, TypeScript 5.9.3, Vite 7, Tailwind CSS 4 and React Router 7.

From the repository root, load NVM, run `nvm use`, then `pnpm install --frozen-lockfile` and `pnpm dev`. Use `pnpm typecheck`, `pnpm lint` and `pnpm build` for verification. Build output is apps/web/dist.

Routes: `/` landing page; `/buyer`, `/supplier`, `/auditor` explicitly labeled planned workspaces; all other paths show a not-found page. Hosting must provide SPA fallback for direct route loads.

No backend, wallet or blockchain integration is implemented. The example laptop tender is illustrative. See ../../docs/STATUS.md for tested results and outstanding browser QA.
