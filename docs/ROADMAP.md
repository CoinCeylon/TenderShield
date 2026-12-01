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
- M00 remote CI, commit, push and integration PR: pending.
- M01: next milestone; not started.
- M02–M07: not started.

M00 must be committed, pushed and validated through the agreed
Git workflow before proceeding to M01.
