# TenderShield — Roadmap

## Current roadmap position — 2026-12-12

| Milestone | Scope | State |
| --- | --- | --- |
| M00 | Foundation | Integrated into develop |
| M01 | Blockchain feasibility | Conditionally accepted (EX-01/EX-02); integrated into develop (`4fca8c0`) |
| M02 | Procurement contract | Conditionally accepted (EX-01/EX-02); integrated into develop (`f68a8b9`, PR #4) |
| M03 | Cardano audit layer | Conditionally accepted 2026-12-08; integrated into develop (`28092b2`, PR #5): 33 / 33 events anchored on Preprod and VERIFIED ([M03_EVIDENCE.md](M03_EVIDENCE.md)) |
| M04 | Backend integration, public index and cross-chain coordination | Integrated into develop (`6668af6`, PR #6) ([M04_EVIDENCE.md](M04_EVIDENCE.md)). Read-only API, PostgreSQL public index and coordination store; no authentication (public read-only data) |
| M05 | Frontend portals, encrypted vault, wallet investigation | Conditionally accepted 2026-12-08; integrated into develop by PR ([M05_EVIDENCE.md](M05_EVIDENCE.md)). Write controls disabled; wallet, transaction building, full publication verification and live operations transferred to M06 |
| M06 | Integration and security | **Accepted and closed 2026-12-12**; integrated into develop (`5d223dc`, [PR #8](https://github.com/CoinCeylon/TenderShield/pull/8); CI 48960795235). Live synthetic Midnight Preview lifecycle through Lace, Cardano Preprod anchoring of its 4 audit events, dual-chain verification 37 / 37, wallet-free reconstruction ([M06_EVIDENCE.md](M06_EVIDENCE.md)) |
| M07 | Competition submission | Not started; submission and presentation preparation pending. Release documentation and the release PR (Step 8C-A) are in progress. Deadline 2026-12-14 12:00 Asia/Colombo |

Remaining schedule: the competition release (Step 8C) and M07 submission remain before 2026-12-14 12:00 Asia/Colombo. The implementation is functionally frozen. The 2026-12-08 statement that live wallet transactions were unvalidated is superseded: the M06-B3 lifecycle ran through Lace on Midnight Preview (M06_EVIDENCE.md §20). Sections below are historical checkpoints.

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
