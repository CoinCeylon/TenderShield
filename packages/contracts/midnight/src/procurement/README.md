# M02 local procurement implementation

Separate from the unchanged M01 arithmetic/security fixtures. `publication.mjs` provides SDK deployment preparation, unsigned revocation construction and read-only publication checks. The separately authorized M02-C `preview.mjs` harness opens only the existing disposable Preview wallet and submits real test-network transactions; do not run it without transaction authorization.

From the repository root, use Node 22.23.5 and pnpm 10.34.9. Install frozen dependencies and reuse the verified M01 compiler installation/cache. On a fresh authorized macOS ARM64 workspace, `node scripts/m01-compile.mjs` provisions that verified compiler and its original arithmetic target. No global tool installation is needed.

```sh
node scripts/m02-compile.mjs address-gate
node scripts/m02-compile.mjs procurement
pnpm --filter @tendershield/shared build
node packages/contracts/midnight/src/procurement/local-tests.mjs
node packages/contracts/midnight/src/procurement/publication-tests.mjs
docker compose -f infrastructure/compose.midnight.yaml up -d
node packages/contracts/midnight/src/procurement/address-gate.mjs
node packages/contracts/midnight/src/procurement/ledger-tests.mjs
docker compose -f infrastructure/compose.midnight.yaml stop proof-server
```

Outputs go to ignored generated/address-gate, generated/procurement and tmp/m02. Proving requires only the existing loopback proof service; compiler/prover may download public parameters to the project cache. Do not enable verbose proof-preimage logging. No secrets/proof preimages are written by these tests. Fixed commitment vector inputs are synthetic public test values, not private production openings.

`fixtures.mjs` defines the exact four-supplier laptop demonstration. Full-capacity and tie tests use separate copies/overrides, never change the primary demonstration. Local ledger blocks use explicit test times and disabled fee balancing. These are genuine proof-generation and local execution experiments, not public confirmation or standalone cryptographic verification. Keep EX-01/EX-02 in all claims.

Contract exports: publish, cancel, advance, submit, reveal, evaluate, award, noAward; pure helpers identity and encodeCommitment. Only actual state-changing circuits use authoritative kernel.self for contract binding. The pure encoding helper accepts explicit fields solely for encoding/tests; no call can submit a caller-selected commitment/address or winner.

See docs/M02_EVIDENCE.md for results, security limitations, private-storage requirements and the completed public-network validation (60 finalized Preview transactions, 2026-12-07). M02 received conditional competition MVP acceptance on 2026-12-08; EX-01/EX-02 remain.

## Authorized M02-C network harness

`node packages/contracts/midnight/src/procurement/preview.mjs <primary|capacity|empty|withheld> <deploy|lock|publish|submit|reveal|advance|evaluate|award|no-award|inspect> [buyer|a-p]`

Each operation uses exclusive wallet locking and a journal-before-submit. Existing submission journals cause observation only, never resubmission. Preserve all journals even after an error. Deployment creates a DRAFT with fixed submission/reveal deadlines; never change persisted inputs to extend them. Lock verifies exact rules/registry/operations before revocation. Publish independently verifies finalized canonical revocation and locked artifacts first. Public outcomes are recorded separately from sanitized errors. Only existing free Preview resources are used.

The isolated fixtures use fresh application secrets/nonces in ignored, mode-0600 files inside the existing mode-0700 disposable wallet directory. These restricted plaintext test fixtures are **not** the future encrypted user vault or encrypted backup facility. No inputs enter the database or tracked evidence.

`preview-controls.mjs <scenario> <open|reveal|evaluated|terminal>` reads actual public state and exercises generated Compact client assertions without opening a wallet, proving or submitting. Its negative results are client/local-context results, never public consensus rejections. Cross-contract controls intentionally substitute a local execution context over retrieved state.

Network cases: primary A/B/C/D unchanged; separate 16-supplier capacity case with equal lowest prices at accepted indices 3 and 9, revealed in reverse order; zero-submission empty registry; one valid commitment deliberately withheld. Every deployed scenario must pass the locked publication gate. Actual deadlines and results are in M02_EVIDENCE.md and restricted submission journals.
