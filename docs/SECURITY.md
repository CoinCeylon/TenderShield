# TenderShield — Security and engineering rules

## Current implementation note — 2026-12-08

The statement below that procurement and blockchain functionality are unimplemented is historical:
- the M02 Midnight procurement contract is implemented and validated on Preview;
- the M03 Cardano audit layer is implemented, with 33 Preprod anchors verified.

M04 (integrated) adds a read-only public API and PostgreSQL index/coordination with strict response allowlists, rejection of witness-like input, no signed bytes in PostgreSQL (restricted ignored vault) and no write endpoints (see M04_EVIDENCE.md). M05 (conditionally accepted) adds the encrypted browser bid vault and encrypted backup (PBKDF2-SHA-256, AES-GCM-256 with AAD-bound records, IndexedDB ciphertext only, atomic and bounded restore, no network or plaintext storage; JavaScript cannot guarantee memory erasure) and read-only portals; see M05_EVIDENCE.md. The threat-model controls below that are still **not** implemented include wallet integration, write/procurement flows from the browser, authentication, a Content Security Policy, an independent vault review and a production security audit. EX-01 and EX-02 still apply. See STATUS.md, M02_EVIDENCE.md, M03_EVIDENCE.md and M04_HANDOFF.md.

Source: owner engineering handoff, 2026-12-01 (Asia/Colombo). Requirements below describe the target product, not implemented guarantees. The M00 implementation provides application and database foundations; procurement and blockchain functionality remain unimplemented and blockchain feasibility is unvalidated.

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

The frontend collects no bid secrets and connects only to the foundation health API; it connects to no wallets. Role routes are public placeholders, not access controls. Future authentication, credential issuance, private-state recovery and logging redaction require explicit design and tests.

## Implemented M00 controls

- API environment validation; exact CORS origin allowlist; bounded JSON bodies; sanitized errors with generated request IDs; no framework fingerprint header.
- Logs contain only timestamp, event, generated request ID, HTTP status and duration. Request bodies, URLs, query strings, headers and raw exceptions are not logged.
- PostgreSQL is bound to localhost and credentials live only in ignored local `.env` files, created with random values and mode 0600. Prisma uses a bounded connection pool and query/connect timeouts.
- Database schema contains application metadata only. No private bid inputs, wallet keys, commitments or procurement decisions are implemented in M00.
- Browser health response validation prevents malformed responses from being displayed as service availability. Availability is not a claim that procurement/blockchain functionality is ready.
- Unit/integration tests exercise error redaction, invalid configuration, CORS, request limits and database failures. These controls are a development foundation, not a completed production security review.

Authentication, rate limiting, credential issuance, contract authorization and procurement-specific security belong to later milestones. CORS is not an authorization mechanism. Do not expose the local foundation as a production service.
