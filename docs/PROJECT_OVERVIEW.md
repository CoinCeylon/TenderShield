# TenderShield — Project overview

Source: owner engineering handoff, 2026-12-01 (Asia/Colombo). Requirements below describe the target product, not implemented guarantees. The M00 implementation provides application and database foundations; procurement and blockchain functionality remain unimplemented and blockchain feasibility is unvalidated.

## 1. Project context

Project: TenderShield

Full title: A Hybrid Blockchain-Based Privacy-Preserving and Verifiable Procurement Platform Using Cardano and Midnight.

Tagline: Private bids. Transparent decisions. Verifiable trust.

Competition: UniHack 2026.

Theme: Blockchain for Real-World Adoption.

Final submission deadline: December 14, 2026, at 12:00 noon Sri Lanka time.

Official repository: https://github.com/CoinCeylon/TenderShield.git

Local workspace: ~/Developer/TenderShield

License: Apache-2.0.

The objective is to develop a functional blockchain application capable of competing for first place, rather than merely producing a conceptual demonstration.

## 2. Product definition

TenderShield is a procurement platform that improves tender transparency, confidentiality, fairness and accountability.

The application must address:
- Early disclosure of confidential bids.
- Unauthorized modification of submitted bids.
- Manipulation of evaluation criteria.
- Unqualified suppliers.
- Unverifiable procurement decisions.
- Insufficient independent auditability.

Blockchain must provide meaningful cryptographic guarantees beyond conventional database functionality.

Do not claim that TenderShield eliminates all corruption or that it is the first blockchain procurement platform.

## 3. User roles

Buyer:
- Create and publish tenders.
- Define immutable procurement requirements.
- Monitor sealed bid submissions.
- Manage tender lifecycle.
- Finalize procurement awards.

Supplier:
- Connect blockchain wallets.
- Browse available tenders.
- Submit confidential bids.
- Prove required eligibility predicates.
- Reveal previously committed bids.

Auditor:
- Inspect public procurement records.
- Verify cryptographic commitments.
- Verify Cardano and Midnight transactions.
- Independently verify the selected winner.

## 10. Demonstration scenario

University procurement of 100 laptops.

Maximum budget: LKR 20,000,000.

Minimum experience: 3 years.

Minimum warranty: 2 years.

Sample suppliers:

- Supplier A: LKR 18,000,000, experience 5 years, warranty 3 years.
- Supplier B: LKR 16,500,000, experience 4 years, warranty 2 years.
- Supplier C: LKR 15,500,000, experience 1 year, warranty 1 year.
- Supplier D: LKR 17,200,000, experience 6 years, warranty 3 years.

Expected winner: Supplier B.

Supplier C must fail eligibility validation despite offering the lowest price.

The demonstration must eventually include a rejected modified bid and independently verifiable blockchain records.

## 11. Business and innovation context

Target customers:
- Universities.
- Private organizations.
- SMEs.
- Government institutions.
- NGOs.

Potential revenue:
- Institutional subscriptions.
- Enterprise licensing.
- Procurement integration fees.

Existing relevant solutions include PROMISe, SAP Ariba, blockchain tender evaluation research and existing Midnight sealed-bid implementations.

Our proposed differentiation is the combined implementation of private bid validation, eligibility predicates, immutable tender rules, deterministic award evaluation and independent hybrid blockchain auditing.

Competitor claims and market demand remain subject to further validation.
