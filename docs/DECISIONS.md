# Engineering decisions

Date: 2026-12-01 (Asia/Colombo).

| Decision | Rationale and status |
| --- | --- |
| Modular monolith in pnpm workspace | Owner-approved architecture; only web and root manifests exist today. |
| Midnight authoritative; Cardano audit anchors | Target architecture, subject to M01 feasibility. Coordination is application-level, not a trustless bridge. |
| Lowest eligible revealed bid; submission-order tie break | Target deterministic policy. Use integer money; public valid bid amounts after reveal. |
| Tailwind official Vite plugin | Minimal supported frontend integration; no PostCSS layer required. |
| React Router declarative routes | Shared layout and honest role placeholders without backend dependencies. |
| No shadcn/ui yet | Current navigation and informational content do not require complex UI primitives. |
| Exact new dependency versions and lockfile | Reproducibility; maintain approved React 19/Vite 7 major versions. |
| No backend, wallet or transaction simulation | Immediate scope is frontend foundation; operational guarantees must wait for validated integrations. |

Commitment encoding, contract deadlines, authorization and test-network versions are deliberately unresolved until M01 evidence exists.

## M00 verification decisions

- Retain ESLint 9.39.5 temporarily: deprecated by npm, but the scaffold's React Hooks 5.2.0 peer range stops at ESLint 9. Coordinated upgrade is documented debt, not a claim of current support.
- Allow only esbuild dependency build scripts through pnpm workspace configuration; do not globally allow dependency scripts.
- Keep original unused starter assets/App.css to preserve existing files; they are not imported by the new landing page.
- Use React Router 7.18.7 declarative routing; no server rendering or framework migration. Styling follows the official Tailwind Vite integration.
