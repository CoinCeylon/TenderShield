# TenderShield — Roadmap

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

Updated 2026-12-02.

- M00: implementation and local functional acceptance completed.
- M00 documentation: updated during closeout.
- M00 implementation committed and pushed: `2378cbf333eb8cf961443a35a515b93332286b42`.
- M00 remote Foundation CI: passed, [run 46720150778](https://github.com/CoinCeylon/TenderShield/actions/runs/46720150778), verified from job steps and logs.
- M00 integration PR: prepared locally for owner review; not created by this closeout task and not merged. M00 is not yet integrated.
- M01: next milestone; not started.
- M02–M07: not started.

M00 must be integrated into develop through the reviewed PR workflow before proceeding to M01 with explicit owner authorization. The six closeout documentation files have owner approval for a documentation-only commit/push. Verify that new commit’s CI separately; PR creation and merge still require explicit authorization.
