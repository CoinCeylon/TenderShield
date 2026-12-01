# TenderShield — Roadmap

Source: owner engineering handoff, 2026-12-01 (Asia/Colombo). Requirements below describe the target product, not implemented guarantees. Current implementation is limited to the frontend foundation; blockchain feasibility remains unvalidated.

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

M00 engineering documentation and frontend foundation are implemented; typecheck, lint, production build and dev HTTP checks pass. Browser visual/interaction QA and lint-toolchain maintenance remain. Backend, PostgreSQL/Compose, shared package implementation, CI and tests remain pending and are outside the current immediate authorization. M01–M07 have not begun.
