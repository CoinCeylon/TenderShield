# TenderShield — Requirements

Source: owner engineering handoff, 2026-12-01 (Asia/Colombo). Requirements below describe the target product, not implemented guarantees. The M00 implementation provides application and database foundations; procurement and blockchain functionality remain unimplemented and blockchain feasibility is unvalidated.

## 6. Procurement lifecycle

DRAFT → OPEN → REVEAL → EVALUATED → AWARDED

Alternative outcomes:
- CANCELLED before publication.
- NO_AWARD when no eligible revealed bid exists.

After publication:
- Tender rules must remain immutable.
- Submission and reveal deadlines must not be arbitrarily extended.
- Late submissions must be rejected.
- Duplicate submissions must be rejected.
- Submitted bids cannot be replaced.
- Invalid or duplicate reveals must be rejected.
- Awarded tenders cannot be reopened.

Authoritative security rules should be enforced by smart contracts wherever technically supported. Any limitations must be documented.

## 7. Midnight requirements

Implement a procurement contract supporting:

- Immutable tender rules.
- Authorized buyer operations.
- Private bid validation.
- Cryptographic bid commitments.
- Duplicate bidder prevention.
- Submission and reveal phases.
- Commitment opening verification.
- Deterministic winner selection.
- Finalized procurement outcomes.

Private bid inputs include:
- Tender identifier.
- Supplier identifier or secret.
- Bid amount.
- Experience years.
- Warranty years.
- Cryptographically random nonce.

The commitment must use a documented domain separator, protocol version and deterministic encoding.

Unrevealed bid amounts, private witnesses and commitment-opening secrets must not be sent to the central application database.

Use supported Midnight cryptographic primitives.

A zero-knowledge proof verifies predicates over supplied information. It does not automatically establish real-world credential authenticity.

For the MVP, use a clearly documented test supplier registry if full issuer-backed credentials are not feasible.

Validate actual contract time and authorization capabilities during M01 before finalizing implementation details.

## 8. Cardano requirements

Publish genuine Cardano testnet audit transactions representing:

- TENDER_CREATED.
- BID_COMMITTED.
- TENDER_CLOSED.
- TENDER_AWARDED.
- TENDER_NO_AWARD.

Audit metadata should contain applicable tender identifiers, rules hashes, commitments, Midnight references and outcome digests.

Respect Cardano metadata encoding and size restrictions.

Implement confirmation tracking, idempotency, retry handling and independent verification.

If Midnight succeeds but Cardano anchoring fails, show a pending or partially anchored status rather than falsely reporting complete verification.

## 9. Winner selection

The MVP uses the lowest eligible revealed bid.

Evaluation must:
1. Check the submission deadline.
2. Verify the commitment opening.
3. Validate eligibility.
4. Exclude invalid and unrevealed bids.
5. Select the lowest eligible amount.
6. Apply a deterministic tie-breaking rule using the original submission order.
7. Finalize the result.

Use integer monetary values or bigint, not floating-point calculations.

Maintain a reference TypeScript implementation and verify consistency with the contract.

Owner-approved amendment, 2026-12-06: valid bid amounts become public when their reveal is accepted during the reveal interval and remain public afterward. This replaces the earlier strict post-reveal-phase interpretation. Unrevealed amounts, exact private claims, identity secrets and opening nonces remain private. Participation, commitments, ordering and transaction metadata may be public. Suppliers may selectively withhold reveals after observing others; the MVP provides no reveal-completeness guarantee or penalty mechanism. Permanently confidential losing bids remain outside the approved MVP.

The authoritative implementation specification is M02_ENGINEERING_CONTRACT.md. It defines one immutable-configured Midnight contract per tender, frozen buyer-approved test registry capped at 16, secret-possession authorization, v2 commitments, integer LKR cents, exact ledger-time intervals, complete deterministic evaluation, draft-only cancellation, buyer acknowledgment of only the computed winner, and verified client publication after maintenance revocation. Backend records do not decide outcomes. These contract requirements were implemented and validated on Midnight Preview in M02 (see M02_EVIDENCE.md). Encrypted private storage, enrollment challenge signing and the application/portal requirements remain unimplemented.
