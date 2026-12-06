# M02 engineering contract — approved competition MVP architecture

Owner-approved at final conditional M01 acceptance, 2026-12-06. This is the authoritative M02 specification, not implemented procurement functionality. M02 has not started. Existing M01-D fixtures and historical decisions remain evidence, not production contracts. M01 acceptance remains subject to successful final validation and integration.

## Identity and enrollment

Buyer and each supplier generate an independent 32-byte CSPRNG application secret locally. Public identity is Compact `persistentHash<Vector<2, Bytes<32>>>([pad(32, "TenderShield.identity.v1"), secret])`. Every restricted circuit proves possession against the recorded identity. Wallet connection, fee payment and `ownPublicKey()` do not grant authorization. The buyer alone may publish, cancel a draft, and acknowledge award; evaluation and phase advancement are permissionless deterministic actions. No identity rotation on an opened tender; lost secrets can prevent participation/award acknowledgment and require a new tender, never an administrative bypass.

Use a buyer-approved, per-tender test supplier registry, frozen before publication, capped at 16 entries. A named demo registrar checks test organization identifiers and evidence off-chain; buyer approval of the immutable registry authorizes those identities. Suppliers prove possession during enrollment with a domain-bound challenge. Registrar never receives their secrets. Record identity, approved experience-years ceiling, warranty-years promise ceiling and a public test-attestation reference/digest. Supplier chooses claims at bid time; reveal enforces minima and approved ceilings. Experience evidence is manually reviewed; warranty is a supplier promise, not proof of future performance. No real KYC, external credential oracle or fraud-proof credential truth is claimed.

Reject duplicate registry identities and duplicate organization identifiers during registration. The contract enforces one commitment per enrolled identity, with no update/replacement path. Manual organization deduplication is a trusted policy: different identities for one real supplier are not cryptographically prevented. Freeze registry entries and claim limits with the tender; no after-publication enrollment/revocation.

## Exact commitment protocol

Use approved protocol v2 (v1 remains the unchanged experiment). Use Compact `persistentCommit<BidV2>(bid, nonce)` and generated Compact encoding only. Ordered struct fields: domain `Bytes<32>` = zero-padded `TenderShield.bid.v2`; version `Uint<16>` = 2; network `Bytes<32>` = zero-padded `midnight-preview`; contract address `Bytes<32>` from the authoritative current contract context; tender ID `Bytes<32>`; supplier identity `Bytes<32>`; amount `Uint<64>`; experience-years `Uint<16>`; warranty-years `Uint<16>`. One contract per tender; tender ID is fresh 32-byte CSPRNG data fixed in constructor. Verify the pinned context-address API during M02; never trust a caller-supplied address instead. Changing networks requires a new deployment/domain configuration.

Nonce is fresh independent 32-byte CSPRNG data per bid; never reuse it or derive it from amount/identity. Monetary unit is integer LKR minor units (cents), fixed at publication; require `0 < amount <= budget <= 2^64-1`. JSON carries canonical decimal strings; no floating-point conversion. Opening recomputes the exact commitment, verifies identity, membership, untouched commitment, unrevealed status, amount bounds and minimum/approved-maximum claims. Invalid openings change no accepted bid state. Do not publish the nonce or identity secret. Eligibility attributes remain witnesses except registry ceilings and the publicly inferable eligibility result.

## Lifecycle and time

The constructor establishes a DRAFT with immutable candidate configuration and frozen registry. Draft editing is off-chain; changing a deployed draft means replacing it with a new deployment, not mutating configuration. The contract stores lifecycle; views may derive the current time phase, but must distinguish that view from a recorded transition.

| Transition/action | Actor | Authoritative conditions |
| --- | --- | --- |
| Create DRAFT | Buyer/deployer | Valid identity, unique tender ID, positive budget, registry <=16, submission deadline S < reveal deadline R |
| DRAFT → CANCELLED | Buyer secret holder | DRAFT only; terminal; no bids |
| DRAFT → OPEN | Buyer secret holder | DRAFT, ledger time < S, approved verified publication procedure completed; no reopening |
| OPEN → REVEAL | Any fee payer | Ledger time >= S; may occur after R to permit progress; does not extend reveal window |
| Submit | Enrolled supplier secret holder | OPEN, ledger time < S, no prior commitment, count <16; assign next index atomically |
| Reveal | Matching supplier secret holder | OPEN or REVEAL, S <= ledger time < R; atomically advance OPEN to REVEAL if needed; valid original opening and eligibility |
| REVEAL → EVALUATED | Any fee payer | Time >= R; permit atomic OPEN → REVEAL → EVALUATED when no earlier advance occurred; deterministic scan stores outcome |
| EVALUATED → AWARDED | Buyer secret holder | Stored eligible winner exists; award exactly that winner and amount; no override |
| EVALUATED → NO_AWARD | Any fee payer | Stored result has zero eligible valid reveals |

EVALUATED with a winner remains pending if buyer refuses acknowledgment; do not silently choose another winner. AWARDED, NO_AWARD and CANCELLED are terminal. No cancellation after OPEN, deadline edits, bid replacements, reopening or winner override. These liveness restrictions are approved MVP limitations.

Use Compact `blockTimeLt(S)`, `blockTimeGte(S)`, `blockTimeLt(R)` and `blockTimeGte(R)` with Unix seconds, not backend clocks. Exact semantics: submission excludes S, reveal includes S and excludes R, evaluation includes R. Network time is approximate ledger context, not a promise of exact UTC-second execution. UI provides proving/inclusion margin without changing contract boundaries. Expired/stale actions must be rebuilt only if still semantically allowed; never backdate or extend deadlines. M01 demonstrated local execution rejection for an already-prepared late action; precise public-node rejection attribution remains unconfirmed.

## Privacy and approved requirement amendment

The owner approved this explicit MVP requirement amendment: **valid amounts become public when their reveal is accepted during [S,R), and remain public after the phase.** This replaces the earlier strict post-phase disclosure interpretation in REQUIREMENTS.md. Immediate accepted reveal disclosure is now the approved behavior. Suppliers can observe earlier revealed amounts and selectively withhold their own reveal; this MVP has no penalty mechanism or guarantee that every committed bid is revealed. Selection considers only valid eligible revealed bids. Do not present this as a sealed reveal phase.

Public at publication: contract/network/protocol IDs, buyer identity, tender ID, budget/unit, deadlines, eligibility minima, supplier identities/approved ceilings/test references, code/verifier-key manifest, maintenance-revocation evidence and metadata digest. Submission additionally publishes supplier participation, salted commitment, acceptance index and transaction/block metadata; it does not hide participation or timing. Reveal additionally publishes valid amount and revealed/eligible status, preserving index. Evaluation publishes selected supplier/index/amount or no-valid-bid result; award publishes buyer acknowledgment. Unrevealed amounts, exact private claims, secrets and nonces never become public through application fields. Invalid inputs may be visible to the prover chosen by the user, so use a local prover.

Private inputs stay in user-controlled encrypted local storage and encrypted offline backup; no server recovery. Define an authenticated-encryption format and test backup restoration before real use; restricted plaintext fixture files are not that facility. Neither PostgreSQL nor backend logs, telemetry, URLs or error reports may receive private inputs. Backend accepts public records only. Secrets lost before reveal imply an unrevealed bid; no central recovery bypass.

## Deterministic bounded evaluation

Store a fixed capacity 16-slot accepted-order array plus supplier membership/commitment maps. Atomically assign counter value 0..15 then increment only for accepted submissions; preserve the value during reveal. Ledger order is authoritative, not HTTP/wallet arrival time. Conflicting stale transactions rebuild against chain state, preserving duplicate checks.

At evaluation, a fixed 16-slot scan selects the minimum pair `(eligible revealed amount, original submission index)`, ignoring empty/unrevealed entries. Use an explicit winner-present Boolean, not an amount sentinel; never allow overflow or a caller-provided subset to omit bids. Zero valid reveals stores no winner and permits NO_AWARD. Test a matching bigint TypeScript reference over all tie, boundary, empty/full and invalid cases. Compact fixed-bound/unrolled evaluation is the recommended approach; its full circuit, proof cost and 16-slot viability are untested. Compile and benchmark before accepting the cap; do not fall back to backend-authoritative selection. Capacity changes need review and a new version.

## Deployment, authority and migration

1. Deploy DRAFT with expected constructor configuration and circuit keys; accept no bids.
2. Independently retrieve deployed state and compare every rule, registry entry, code manifest and verifier key with reviewed artifacts; check canonical/finalized inclusion.
3. Submit maintenance revocation to zero members, threshold one, next authority counter.
4. Independently retrieve the finalized revocation and current authority, verify all expected keys again and absence of unreviewed circuit/IR changes. Record address, block/transaction IDs and artifact hashes.
5. Only then permit buyer publication/open and supplier participation through clients. Fail closed on missing or inconsistent evidence.

The client publication gate is an explicit trust boundary: the current experiment does not establish an in-circuit read of maintenance authority. Do not claim the contract independently proves its own revocation. Honest suppliers independently verify the address/locked configuration before proving. M02 must test whether a malicious early-open contract is clearly rejected by supported clients; do not advertise absolute protocol-level publication gating.

The supported authority envelope covers authority replacement, verifier-key insert/remove and IR insert/remove. No supported former-key path was identified after revocation under the inspected ledger rules; this is not immunity from network upgrades, implementation bugs or unreviewed contract logic. Do not deploy arbitrary administrative mutation circuits.

A bug fix requires a separately reviewed deployment/version. Never alter, cancel, reopen or migrate accepted bids of an already-open tender. Preserve old records and deadlines; if unusable, publicly document failure and seek a separately authorized new tender with fresh enrollment/commitments/nonces. Do not portray replacement as continuation or silently transfer bids. New drafts may replace unpublished cancelled drafts with explicit cross-references.

## Trust, architecture and M02 acceptance gates

Keep Midnight authoritative; PostgreSQL indexes public data and coordination only. Keep existing modular monorepo, Node 22.23.5/pnpm 10.34.9/TS 5.9.3 and pinned chain stack until a separately justified compatibility change. React client owns private inputs/proving; Express never sees witnesses. Cardano anchors canonical public evidence digests asynchronously through an idempotent coordinator; a missing anchor is pending/failed, never verified. Anchor inclusion is not a trustless bridge or Midnight proof verification. No new Cardano execution is part of M01-E.

Trust assumptions: registrar/buyer honesty for real-world enrollment and claims; secure CSPRNG and private storage/backups; wallet/software integrity and user control of application secrets; Preview consensus and approximate time; verified maintenance revocation and client publication gate; RPC/indexer availability and consistency; durable public artifact availability; honest coordinator reporting with independently checkable hashes. Cross-check node canonical blocks and indexer state; retain public evidence exports and show unavailable/stale states rather than inventing confirmations. No production security certification or formal privacy proof is claimed.

The owner approved immediate-reveal disclosure, test registry/manual Sybil trust and claim semantics, v2 encoding/unit/cap, terminal-state policy, client-enforced publication gate and migration limits. EX-01 and EX-02 are approved in M01_ACCEPTANCE_EXCEPTIONS.md; their failed/blocked experimental classifications remain unchanged. Approval of this architecture does not authorize M02 implementation.

M02 implementation acceptance must include full circuit compile/prove tests, 16-slot performance, all lifecycle negatives, tie/reference agreement, private-storage/log checks, genuine network positive flows and accurate public evidence. Verify authoritative contract-context address support; if unsupported, report the blocker and obtain review before changing the binding design. Require contract-specific deadline validation. Deadline/revocation claims must retain the documented enforcement layers. Maintain a replaceable Cardano provider boundary; no backend-authoritative winner fallback.
