# TenderShield — Engineering Handoff

## Final conditional M01 acceptance — 2026-12-06

The owner approved conditional competition MVP acceptance, subject to successful final repository validation and integration into develop. EX-01 accepts genuine proof generation/public-network execution while standalone completed-proof verification remains failed/unsupported. EX-02 provisionally accepts the ledger-time mechanism while the original delayed public rejection reason remains unresolved; contract-specific M02 validation is required. Individual experimental classifications are unchanged.

Authoritative documents: [M01_ACCEPTANCE_EXCEPTIONS.md](M01_ACCEPTANCE_EXCEPTIONS.md), [M02_ENGINEERING_CONTRACT.md](M02_ENGINEERING_CONTRACT.md), and [M02_HANDOFF.md](M02_HANDOFF.md). The owner approved the explicit immediate-reveal privacy amendment, frozen 16-supplier test registry, v2 commitment, deterministic evaluation and verified client publication gate. M02 has not started. Historical proposals/checkpoints below are preserved, superseded where inconsistent with this acceptance.

Final local validation passed all eight required commands (28 unit tests, 12 E2E tests), plus applicable local security controls. Two VM diagnostics remain blocked and standalone verification retains exit 2. Exact new-commit remote CI and integration remain separate pending observations.

Current authorization permits two final checkpoint commits, push of feature/m01-blockchain and a PR targeting develop only after successful feature CI. No merge, main/develop mutation or M02 implementation is authorized. Final merged develop SHA will be established by later authorized integration, not invented in these documents.

Updated 2026-12-06 (Asia/Colombo).

## M01-E targeted closure — 2026-12-06

Recovered signed intent TTLs show the delayed attempt failed before transaction expiry; exact node receipt/rejection remains unresolved. Local LedgerState.apply controls reject prepared transactions at/after the deadline with a time-read mismatch and accept the before-deadline control. Revoked Preview authority remains zero members / threshold one / counter three; all four keys match. Former-key restoration fails locally. Ten prior public transactions were rechecked at finalized height 424385; no new public transactions were sent.

Standalone mutated-proof verification still fails (exit 2). Review [M01_ACCEPTANCE_EXCEPTIONS_PROPOSED.md](M01_ACCEPTANCE_EXCEPTIONS_PROPOSED.md), [M01_D_MATRIX.md](M01_D_MATRIX.md) and the concrete [M02 engineering proposal](M02_ENGINEERING_CONTRACT_PROPOSED.md). Acceptance exceptions and the immediate-reveal disclosure requirement amendment require explicit owner/architect approval. M01 is provisionally supported, not fully accepted; M02 has not started. No Git mutations are authorized. Historical checkpoint sections below remain unchanged.

## M01-D feasibility checkpoint — 2026-12-06

The isolated security fixture demonstrated public buyer authorization, two supplier commitments with indices 0/1, a matching reveal preserving index 0, and post-deadline finalization. A separate expired fixture demonstrated verifier-key removal/restoration and maintenance revocation to an empty committee with threshold one. The original arithmetic contract and Cardano anchor remain unchanged.

Local Compact/proving checks passed 24 cases; five supported ledger time/concurrency cases and three maintenance cases passed separately. Two direct VM diagnostics remain blocked and are superseded for state/time semantics by the supported ledger tests. Full application regressions passed (28 unit tests, 12 browser tests). The standalone mutated-proof diagnostic still exits 2 and is not accepted cryptographic verification. The delayed public submission failed at the provider, but its exact consensus rejection reason is unresolved; no retry was made.

Read [M01_D_MATRIX.md](M01_D_MATRIX.md), the new M01-D section in [M01_EVIDENCE.md](M01_EVIDENCE.md), and [M02_ENGINEERING_CONTRACT_PROPOSED.md](M02_ENGINEERING_CONTRACT_PROPOSED.md). Full M01 acceptance requires architect review, including deadline evidence, enrollment/credential trust, reveal disclosure timing and maintenance/migration policy. No M02 work or Git checkpoint action is authorized. Changes remain unstaged on feature/m01-blockchain at b383268bd581b3f903e8bc3d5baae1ebbf9cb0dc. Historical sections below describe earlier checkpoints.


## M01-C genuine Cardano anchor confirmed — 2026-12-04

The existing disposable Preprod wallet received 10,000 test ADA from faucet transaction `5629c75c69a38f5a2b5946954356bd10ffe2523c04aacfbe4f585522fc45054f`. Exactly one genuine metadata anchor was submitted: `4605cc49cc974f8b2b601ec0a672a90cc7766abfe4a196d5944f2c8835bc080a`. Independently queried transaction/block membership and metadata confirm inclusion in block 5489707 and exact label-65536 digest matching. Actual fee: 176501 lovelace. At 2026-12-04T15:46:39.200Z, observed tip 5489710 was 3 blocks after inclusion. This is provider-observed confirmation, not absolute finality or independent node validation.

All required regressions passed (28 unit tests, 12 browser tests). See [M01_EVIDENCE.md](M01_EVIDENCE.md) for complete public evidence, versions, limitations and proposed commit groupings. The standalone Midnight cryptographic-verification limitation is unchanged. Full M01 acceptance is not claimed; no procurement experiments or M02 work began. All 31 prospective files remain unstaged on `feature/m01-blockchain`; main/develop remain unchanged. Next step: architect review and separate Git checkpoint authorization. Earlier funding blockers below are historical.


## M01-C Cardano preparation — 2026-12-04

Cardano Preprod tooling, deterministic public evidence hashing and seven integrity tests are implemented in `packages/blockchain/cardano`. Mesh 2.0.0 passed live Koios network/protocol/UTxO reads and local synthetic metadata construction/signing. One disposable wallet exists in ignored restricted storage; live balance is zero. **Manual Preprod faucet funding is the external prerequisite. No genuine Cardano transaction has been submitted.** Genuine UTxO selection, fee/output validation, submission, independent inclusion/depth and metadata retrieval remain pending.

See [M01_EVIDENCE.md](M01_EVIDENCE.md) for the public funding address, exact digest, provider lifecycle findings and commands. All required regression commands passed: 28 unit tests and 12 browser tests. Midnight source evidence was revalidated without redeployment or spending; the standalone cryptographic verification limitation remains unresolved. Full M01 is not accepted and M02 has not started. Preserve all unstaged work on `feature/m01-blockchain`; no staging, commits, pushes or main/develop changes are authorized.

After the owner funds the existing wallet, resume the narrowly scoped M01-C genuine anchor flow. Do not create another wallet or treat synthetic signing as consensus validation. Earlier milestone sections below are historical checkpoints.


## M01-B public execution confirmed — 2026-12-03

The existing disposable Preview wallet received 5,000 tNIGHT, independently verified by the indexer and synchronized wallet. DUST registration, minimal contract deployment and a genuine proof-bearing invocation all succeeded. Independently retrieved historical states confirm `accepted: 0 → 1`; all three blocks matched the node's canonical hashes and were below finalized height 380620. The retrieved invocation contains a 3,852-byte proof, and the deployed verifier key matches the compiled key.

Contract: `6473edc4cfb43467f9f1a67bbacdabb918dc010be6e5a748e64294fcd6952a2c`. Deployment hash: `4fc5a9d1995b0297d1f3c72f0e5978a3d2d34eb931671a137ca9a843765c51e6`; invocation hash: `3d2095212db933077f95704268b8eb4f021a3488844d473c4b501e77a4f54ef7`. See [M01_EVIDENCE.md](M01_EVIDENCE.md) for identifiers, fees, block hashes, reproducible commands and limitations.

The bounded public-byte witness scan found no tested direct encoding; this is not a confidentiality proof or procurement implementation. The standalone/WASM verification limitation remains unchanged. All M00 regressions passed. The proof service is stopped after verification. Work remains uncommitted on `feature/m01-blockchain` at `650c62aa027839e9b5d7df6db6eaff1e578788f5`; main/develop are unchanged. Do not repeat deployment/invocation by deleting journals. No Cardano execution or M02 work occurred. Full M01 is not complete; next work requires the separately scoped Cardano and remaining enforcement/privacy feasibility tasks.

Earlier checkpoint statements below, including the faucet blocker, are historical.

## M01-B pre-funding checkpoint — 2026-12-03

Continued authorized uncommitted work on `feature/m01-blockchain` at `650c62aa027839e9b5d7df6db6eaff1e578788f5`. Local genuine transaction proof construction and reference-ledger counter application work, but the altered-proof negative was accepted by WASM `wellFormed`; independent cryptographic verification is **not passed**. The diagnostic exits 2. Upstream feature-gated verifier source and exact experiments are recorded in [M01_EVIDENCE.md](M01_EVIDENCE.md).

Preview RPC identity, indexer HTTP and WebSocket were checked. A disposable Preview wallet exists only in ignored restricted local storage; no funding, DUST registration, deployment or public transaction occurred. The faucet requires manual CAPTCHA completion. Owner instructions and the public address are in the evidence record. Stop at that prerequisite; the public deployment/provider harness remains incomplete. All M00 regression commands passed again. No stage, commit, push or branch-ref changes; M01 remains incomplete and M02 has not started. The proof service is stopped after validation.

The M01-A and M00 sections below are historical checkpoints, including their earlier authorization and no-wallet statements.

## M01-A historical checkpoint — 2026-12-02

The owner authorized local M01-A implementation on `feature/m01-blockchain`, based on validated develop `650c62aa027839e9b5d7df6db6eaff1e578788f5`. Native ARM64 Compact compilation/key generation and genuine local proof generation passed; invalid-input checks passed. Independent completed-proof verification remains outstanding. All M00 regression commands passed anew, including 21 unit tests, 12 browser tests and both API integration scenarios. No wallet creation, deployment or public-network transaction occurred. No files were staged, committed or pushed.

See [M01_EVIDENCE.md](M01_EVIDENCE.md) for exact versions, artifact provenance, reproducible commands, measured results, public-network prerequisites and limitations. The optional proof service is stopped. Next: review the verification limitation and authorize the next feasibility experiment; M01 is not complete and M02 has not started.

The M00 sections below preserve the previous integration handoff; their immediate-task/branch authorizations describe that earlier checkpoint.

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
