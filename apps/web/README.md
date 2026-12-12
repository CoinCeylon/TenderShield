# TenderShield frontend

React 19, TypeScript 5.9.3, Vite 7, Tailwind CSS 4 and React Router 7.

Follow the repository [setup guide](../../README.md). `pnpm dev` starts both apps after building shared libraries. `/api` is proxied to the local API; the service indicator verifies real API/database readiness. For separate hosting, set only the public `VITE_API_URL` in ignored `apps/web/.env.local` and configure the API's CORS allowlist. Never place backend credentials in Vite variables.

Routes: `/` landing page; `/buyer`, `/supplier`, `/auditor` planned procurement workspaces; other paths show a not-found page. Production hosting needs SPA fallback for direct links. Wallets and procurement operations are not implemented. The laptop tender is illustrative.

Use root `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` and `pnpm test:e2e`. The browser suite verifies desktop/mobile/narrow layouts and genuine service connectivity; see [STATUS.md](../../docs/STATUS.md) for executed results.
