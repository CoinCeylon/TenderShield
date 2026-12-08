# TenderShield — Roadmap

## Current roadmap position — 2026-12-08

| Milestone | Scope | State |
| --- | --- | --- |
| M00 | Foundation | Integrated into develop |
| M01 | Blockchain feasibility | Conditionally accepted (EX-01/EX-02); integrated into develop (`4fca8c0`) |
| M02 | Procurement contract | Locally implemented and publicly validated on Midnight Preview (60 finalized transactions, four scenarios). Conditional competition MVP acceptance authorized 2026-12-08. Integration via [PR #4](https://github.com/CoinCeylon/TenderShield/pull/4) into develop is authorized after CI passes on its exact head. Merge SHA and post-merge CI are recorded in the integration report |
| M03 | Cardano audit layer | Not started; handoff in [M03_HANDOFF.md](M03_HANDOFF.md) |
| M04 | Backend and persistence | Not started |
| M05 | Frontend portals | Not started |
| M06 | Integration and security | Not started |
| M07 | Competition submission | Not started; deadline 2026-12-14 12:00 Asia/Colombo |

Remaining schedule risk: five days remain for M03–M07. A demonstrable auditor view over the already-finalized M02 Preview contracts is the shortest path to a judge-visible product. Sections below are historical checkpoints.

## Final conditional M01 acceptance — 2026-12-06

The owner approved conditional competition MVP acceptance, subject to successful final repository validation and integration into develop. EX-01 accepts genuine proof generation/public-network execution while standalone completed-proof verification remains failed/unsupported. EX-02 provisionally accepts the ledger-time mechanism while the original delayed public rejection reason remains unresolved; contract-specific M02 validation is required. Individual experimental classifications are unchanged.

Authoritative documents: [M01_ACCEPTANCE_EXCEPTIONS.md](M01_ACCEPTANCE_EXCEPTIONS.md), [M02_ENGINEERING_CONTRACT.md](M02_ENGINEERING_CONTRACT.md), and [M02_HANDOFF.md](M02_HANDOFF.md). The owner approved the explicit immediate-reveal privacy amendment, frozen 16-supplier test registry, v2 commitment, deterministic evaluation and verified client publication gate. M02 has not started. Historical proposals/checkpoints below are preserved, superseded where inconsistent with this acceptance.

Current authorization permits two final checkpoint commits, push of feature/m01-blockchain and a PR targeting develop only after successful feature CI. No merge, main/develop mutation or M02 implementation is authorized. Final merged develop SHA will be established by later authorized integration, not invented in these documents.

Source: owner engineering handoff, 2026-12-01 (Asia/Colombo). Requirements below describe the target product, not implemented guarantees. The M00 implementation provides application and database foundations; procurement and blockchain functionality remain unimplemented and blockchain feasibility is unvalidated.

## 14. Development roadmap

M00 — Foundation:
- Complete frontend setup.
- Create Express backend.
- Configure PostgreSQL and Docker Compose.
- Establish shared packages.
- Establish engineering documentation.
- Configure testing and CI.
- Validate workspace builds.

M01 — Blockchain feasibility:
- Verify Apple Silicon tooling compatibility.
- Install compatible Midnight tooling.
- Compile a Compact contract.
- Generate a genuine proof.
- Deploy and execute a test network contract.
- Submit a genuine Cardano metadata transaction.

M02 — Procurement contract:
- Tender lifecycle.
- Private submissions.
- Commitments and reveals.
- Eligibility validation.
- Deterministic winner selection.

M03 — Cardano audit layer:
- Audit transactions.
- Confirmation tracking.
- Independent verification.

M04 — Backend and persistence:
- APIs.
- Authentication.
- Database.
- Cross-chain coordination.

M05 — Frontend:
- Buyer portal.
- Supplier portal.
- Auditor portal.
- Blockchain wallet integration.

M06 — Integration and security:
- End-to-end validation.
- Security tests.
- Error recovery.
- Privacy verification.

M07 — Competition submission:
- Documentation.
- Demo video.
- Presentation.
- Final repository validation.

## Current milestone checkpoint

M00 is integrated into `develop` and validated. [PR #1](https://github.com/CoinCeylon/TenderShield/pull/1) was merged on 2026-12-02 at 04:45 UTC using a regular merge commit, `cf4896b5d03128141287257fd20d856c51e0d81c`. All three feature commits are preserved. At the implementation integration checkpoint, local develop matched origin/develop and the working tree was clean. The feature branch remains at `6df25c767473b576e5f53ca2875d379b21a13f55`. Main remains unchanged at `2066563afefddb33a202f3ebbe144e8f41ae689f`.

| Evidence | Exact commit | Foundation CI result |
| --- | --- | --- |
| Implementation push | `2378cbf333eb8cf961443a35a515b93332286b42` | [46720150778](https://github.com/CoinCeylon/TenderShield/actions/runs/46720150778), completed / success |
| Documentation push | `6df25c767473b576e5f53ca2875d379b21a13f55` | [46811286349](https://github.com/CoinCeylon/TenderShield/actions/runs/46811286349), completed / success |
| PR #1 | `6df25c767473b576e5f53ca2875d379b21a13f55` | [46811769258](https://github.com/CoinCeylon/TenderShield/actions/runs/46811769258), completed / success |
| Integrated develop push | `cf4896b5d03128141287257fd20d856c51e0d81c` | [46812091835](https://github.com/CoinCeylon/TenderShield/actions/runs/46812091835), completed / success |

Integrated CI job `verify` (143224593119) passed every step, including frozen installation, environment initialization, PostgreSQL readiness, migration, type checking, lint, unit tests, builds, database query, compiled API integration, Chromium installation, E2E and cleanup. This is evidence for the merge commit itself, not an inference from feature CI.

M01 has not started. The implementation integration closeout made no additional documentation commit. The owner subsequently authorized this documentation-only closeout through `docs/m00-closeout` and a PR into develop, conditional on successful checks. No main promotion, branch deletion or application change is authorized.

M02–M07 have not started. Review M01_HANDOFF.md in the next authorized development conversation.
