# M02 engineering handoff — approved architecture, implementation not started

Owner approval: final conditional M01 acceptance, 2026-12-06. M01 remains subject to final repository validation and integration. The integration PR must target develop; do not merge without separate authorization. The final merged/validated develop SHA will be obtained from the actual integration result; it is intentionally not invented or self-recorded here.

## Starting point and required reading

After authorized M01 integration and successful develop CI, fetch origin, verify a clean synchronized develop and record its actual SHA in the development report. Only with separate M02 authorization create the milestone feature branch (recommended `feature/m02-procurement-contract`) from that validated checkpoint. Do not create it during M01 closeout.

Read AGENTS.md; REQUIREMENTS.md; ARCHITECTURE.md; SECURITY.md; DECISIONS.md; STATUS.md; HANDOFF.md; ROADMAP.md; M01_EVIDENCE.md; M01_D_MATRIX.md; M01_ACCEPTANCE_EXCEPTIONS.md; and M02_ENGINEERING_CONTRACT.md. The latter is authoritative; *_PROPOSED.md copies preserve history only.

## Approved architecture

One Midnight contract per tender, immutable constructor rules and frozen buyer-approved test supplier registry (maximum 16). Independent 32-byte CSPRNG identity secrets; prove possession against supported persistentHash identities. Wallet connection/fee payment is not authorization. Registrar manually reviews test organizations/claims; no production KYC or cryptographic real-world Sybil guarantee.

Use v2 persistentCommit with generated encoding, domain/version/network/authoritative contract address/tender/supplier/amount/eligibility bindings and independent 32-byte nonces. Money is integer LKR cents; JSON uses canonical decimal strings. Verify authoritative address-context support before implementing binding; unsupported capability is a review blocker, not permission to accept caller-provided addresses.

Lifecycle: DRAFT→OPEN→REVEAL→EVALUATED→AWARDED; draft-only CANCELLED; NO_AWARD for zero valid eligible reveals. Submission t<S; reveal S<=t<R; evaluation t>=R. Permissionless advancement/evaluation where supported; buyer acknowledges only computed winner. No acknowledgment leaves EVALUATED. No reopening, extensions, replacement bids or post-opening cancellation.

All 16 accepted-order slots participate in deterministic evaluation; select minimum eligible revealed amount then original submission index. Preserve indices through reveal, use explicit winner-present flag and bigint TypeScript reference. No caller-selected subset or backend-authoritative fallback.

Approved privacy amendment: amounts become public on accepted reveal during the interval, remaining public afterward. Unrevealed amounts, exact private claims, secrets and nonces stay private. Participation/order/metadata are observable; selective reveal/withholding remains possible. Local proving and user-controlled authenticated encrypted storage/backup are required before secure functional-application claims; no secret-bearing backend/database/log/telemetry/URL paths.

Deploy DRAFT→independently verify rules/registry/artifacts→revoke maintenance to zero members threshold one→independently verify finalized revocation and keys→allow official-client publication/participation. This gate is a client trust boundary, not established contract self-verification. Do not claim absolute immutability. Fixes require reviewed new deployments; no silent migration/reopening of accepted bids.

Midnight is authoritative. PostgreSQL indexes public records/coordination only. Cardano asynchronously anchors public evidence digests through a replaceable provider boundary (existing feasibility provider uses Koios with Mesh). Missing/failed anchors remain explicit. Neither proof verification nor trustless bridging is provided.

## Validated pins and reusable paths

| Component | Version |
| --- | --- |
| Node / pnpm / TypeScript | 22.23.5 / 10.34.9 / 5.9.3 |
| Compact compiler / language / runtime | 0.36.1 (7fa3a117c) / 0.28.0 / 0.21.0 |
| Midnight.js contracts, protocol, types, HTTP proof, indexer and ZK-config providers | 5.0.1 |
| Ledger-v9 JS / onchain-runtime-v4 | 1.0.2 / 4.0.2 |
| Wallet SDK | 2.0.1 |
| Proof server | 9.0.2; digest pinned in infrastructure/compose.midnight.yaml |
| Mesh core / core-cst | 2.0.0 / 2.0.0 |
| Prisma / PostgreSQL | 7.10.1 / 16.16 |
| Vitest / Playwright | 5.1.2 / 1.65.1 |

Direct dependency manifests and pnpm-lock.yaml are the exact dependency inventory; retain pins and frozen installation. Full foundation versions are in M00_VERIFICATION.md. Do not opportunistically upgrade ESLint or blockchain tooling.

- apps/web, apps/api, packages/shared, packages/database: validated M00 foundation, not procurement implementation.
- scripts/m01-compile.mjs: verified local compiler setup; `--security` isolates generated security artifacts from original arithmetic output.
- packages/contracts/midnight/src/feasibility.compact, prove.mjs, verify-ledger.mjs: original proof experiment and intentionally failing completed-proof diagnostic.
- security.compact and security-local/ledger/maintenance.mjs: isolated v1 ownership/commitment/time/order/maintenance fixtures. No full registry, v2 lifecycle or winner implementation exists here.
- preview-wallet.mjs, preview-providers.mjs, preview-run.mjs: existing disposable-wallet/provider/deployment infrastructure. Journals enforce confirmation-before-retry; never delete them to repeat a transaction.
- security-run.mjs: public fixture harness; inspect existing journals before any authorized action. Do not casually rerun public modes.
- preview-confirm.mjs, security-confirm.mjs, security-closure.mjs: read-only evidence/state confirmation and saved transaction recovery.
- packages/blockchain/cardano/src: evidence digest, replaceable provider, existing wallet/anchor and integrity tests. Preserve the genuine anchor; do not duplicate transactions.
- infrastructure/compose.midnight.yaml: loopback-only optional proof service; no verbose private-preimage logs.
- wallets/, tmp/, generated output and environment files: ignored local material, never commit or print.

## Accepted exceptions and remaining limitations

EX-01 accepts genuine proof generation and network execution as MVP feasibility. Standalone completed-proof verification remains failed/unsupported. `verify:ledger` must continue exiting 2 on its mutated-proof diagnostic; network acceptance does not retrospectively verify the original proof.

EX-02 provisionally accepts ledger-time enforcement based on local prepared-transaction controls plus public timely positives. Exact original public rejection reason remains unresolved. M02 requires contract-specific deadline validation; do not advertise independently established public late-rejection evidence.

Two direct VM diagnostics remain blocked; full local ledger controls separately demonstrate time/order behavior. Local ledger fee balancing is disabled and is not public-network validity evidence. Public byte scans are bounded observations, not formal confidentiality proof. Prototype plaintext fixture storage is not secure application storage. Test registry truth/Sybil policy, client publication gate, approximate time, consensus/provider availability, buyer acknowledgment and selective reveal remain documented trust/liveness limits.

## Recommended implementation order and acceptance

1. After separate authorization, verify checkpoint/pins and authoritative context-address support. Stop for review if binding support is unavailable.
2. Define v2 encoding and deterministic test vectors; immutable constructor/configuration and frozen registry; secret-possession checks. Do not alter historical v1 evidence.
3. Implement lifecycle and exact time boundaries, duplicate/ownership/eligibility checks, fixed accepted-order slots and complete deterministic evaluation with bigint reference agreement.
4. Compile and generate genuine proofs; benchmark full 16-slot capacity, all ties, no eligible reveals and overflow/range boundaries. Report actual resource limits; no backend fallback.
5. Validate restricted actions, modified openings, cross-network/contract/tender replay, duplicate submission/reveal, stale-state retry, deadline edges and prepared-before/executed-late behavior for the actual contract.
6. Verify deployment/artifact matching, maintenance revocation and official-client rejection of unverified/early-open mutable deployments. Test terminal states and migration policy.
7. Define/test encrypted private-state and backup restoration before secure functional-application claims. Keep scope aligned with later backend/frontend milestones; do not implement unapproved M03+ features.
8. Perform only authorized necessary test-network flows using existing infrastructure; independently confirm outcomes and public data. Preserve EX-01 and accurate layer distinctions.
9. Run frozen install, typecheck, lint, unit/reference tests, builds, database query, compiled API integration and browser regressions. Review credentials, exact fixture secrets, generated artifacts and whitespace. Update actual evidence and limits.

M02 is accepted only after its contract-specific functionality, correctness, compilation/proving/performance, privacy boundaries and network evidence meet the approved specification. Remaining M01 limitations must not be relabeled passed.

## Security and Git boundaries

Test networks/free resources only; no mainnet, real funds, new wallets without approval, paid services, global configuration changes or secret disclosure. Keep public evidence separate from private wallets/journals. Do not modify main/develop directly, force push, rewrite history or delete branches. Commit/push/PR/merge authority is task-specific. M01 closeout authorizes no M02 branch or implementation. Competition deadline: 2026-12-14 12:00 Asia/Colombo.
