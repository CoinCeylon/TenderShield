# TenderShield — Security and engineering rules

Source: owner engineering handoff, 2026-12-01 (Asia/Colombo). Requirements below describe the target product, not implemented guarantees. Current implementation is limited to the frontend foundation; blockchain feasibility remains unvalidated.

## 12. Engineering rules

- Maintain strict TypeScript settings.
- Maintain reproducible dependency versions and commit the pnpm lockfile.
- Never commit real credentials, seed phrases, private keys or private bid secrets.
- Never expose backend secrets through frontend environment variables.
- Use test networks only.
- Never fabricate transaction identifiers, proofs or test results.
- Clearly label mock functionality and simulated data.
- Add tests for security-critical functionality.
- Avoid unnecessary dependencies.
- Preserve existing user files.
- Avoid destructive commands.
- Do not modify operating system settings or files outside the project.
- Do not deploy production infrastructure or incur paid charges without approval.
- Do not commit or push to GitHub without my explicit approval.
- Maintain accurate engineering documentation.

You may independently make routine implementation decisions, fix errors, edit project files and execute tests without asking for approval after every minor change.

## Threat model and planned controls (not implemented)

Protect bid confidentiality before reveal, commitment integrity, buyer authority, immutable rules and independent auditability. Threats include early disclosure, replay/duplicate bids, altered openings, manipulated rules/deadlines, forged eligibility, coordinator failures and misleading verification status. Contract enforcement is subject to M01 capability validation.

Planned checks include late/duplicate submissions, invalid/duplicate reveals, unauthorized actions, post-publication edits, finalization/reopening, no eligible winner and deterministic ties. Test cross-chain retries and partial anchoring. Never describe an unconfirmed or missing Cardano anchor as fully verified.

The frontend currently collects no bid secrets and connects to no wallets or backend. Role routes are public placeholders, not access controls. Future authentication, credential issuance, private-state recovery and logging redaction require explicit design and tests.
