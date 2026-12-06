# M01 acceptance exceptions — proposed, not approved

> Historical M01-E proposal, superseded by the owner-approved [M01_ACCEPTANCE_EXCEPTIONS.md](M01_ACCEPTANCE_EXCEPTIONS.md). Retained for decision history; not the active acceptance record.

Prepared M01-E, 2026-12-06. Owner/architect approval is required. Neither exception changes the original result to passed.

## E1: standalone completed-proof verification

Original criterion: independently verify a genuine completed proof, including rejecting a mutated proof. Actual result: `verify-ledger.mjs` generates a genuine proof and applies its transaction locally, but Ledger-v9 1.0.2 WASM `wellFormed` also accepts a one-byte-mutated completed proof. Diagnostic exit 2 was reproduced during M01-E. Classification: **Failed** original criterion; **Proposed acceptance exception** disposition.

Bounded investigation inspected pinned JS declarations/provider interfaces and official upstream ledger source/release guidance. The HTTP provider offers proof-preimage `/check` and `/prove`, not a completed-proof verification API. Upstream ledger has `proof-verifying` feature-gated verification; the inspected WASM Cargo configuration disables ledger default features. Source on upstream main is explanatory, not a reproducible attestation of the installed npm binary. No practical official supported completed-proof verifier artifact for this exact pinned stack was identified in this bounded investigation. This is not a claim that none exists anywhere. Native rebuild/custom verifier/new dependency work was deliberately excluded.

Sources: [WASM manifest](https://github.com/midnightntwrk/midnight-ledger/blob/main/ledger-wasm/Cargo.toml), [ledger proof implementation](https://github.com/midnightntwrk/midnight-ledger/blob/main/ledger/src/structure.rs), [Ledger 9 release notes](https://docs.midnight.network/relnotes/ledger/ledger-9-1-0-1). Existing evidence records the earlier inspected source tree; current remote main may differ from the pinned binary.

Separate network evidence: arithmetic invocation `3d2095212db933077f95704268b8eb4f021a3488844d473c4b501e77a4f54ef7` carried a 3,852-byte proof and changed counter 0→1. M01-D buyer/submission/reveal/finalization calls each carried 5,420-byte proofs; all five were re-observed SucceedEntirely with canonical finalized inclusion during M01-E. Exact hashes/blocks are preserved in M01_EVIDENCE.md. This demonstrates network acceptance/execution; it does not independently verify the original local proof or attest every node's verifier build.

Residual risk: reliance on Preview consensus and its deployed verification implementation; inability to use this WASM result as a security oracle; no offline auditor verification guarantee. M02 must rely on independently observed canonical network outcomes and preserve the failing diagnostic. Cardano digest matching cannot replace proof verification.

Recommended wording: “Accept genuine proof generation and public-network proof-bearing execution for the test-network MVP feasibility gate. Waive standalone completed-proof verification for the pinned toolchain, explicitly recording that the original mutated-proof criterion failed. No standalone-verification capability is claimed. Revisit when a supported verifying artifact is available.”

## E2: precise delayed-public-rejection attribution

Original question: can a transaction prepared before S execute after S? Local pinned-ledger controls accept the genuine prepared transaction at S−1 and reject it at S and S+1 in `LedgerState.apply` with a public-transcript read mismatch. Public timely submissions succeeded. The delayed public attempt failed at `submitTx` with a sanitized provider error; its exact node/mempool/ledger rejection layer cannot be recovered from the retained evidence. The signed transaction TTL was still live at the error time. No failed transaction was resent.

Classification: local enforcement **Locally demonstrated**; precise public reason **Blocked**; bounded acceptance disposition **Proposed acceptance exception**. No supported submission-path bypass was identified: changing transport does not remove the committed transcript or ledger predicates. This is supported-rule reasoning plus local testing, not a network-wide bypass proof. The discovered node RPC exposes `system_dryRun`, but a present-state dry run cannot retrospectively establish original node receipt or original rejection reason; no unspecified runtime/extrinsic encoding was invented.

Recommended wording: “Accept Compact ledger-time predicates provisionally for M02 development based on genuine local ledger positive/negative controls and timely public positives. Retain the unresolved delayed-public-rejection attribution. Do not advertise exact UTC-boundary or consensus-negative validation. Require deadline-focused public acceptance evidence before claiming production-grade deadline enforcement.”

If this bounded evidence is unacceptable, M02 remains blocked pending a separately reviewed instrumented network experiment. The owner explicitly permits documenting this limitation rather than repeated invalid public submissions.

## Other approval gates

Immediate disclosure during reveal differs from REQUIREMENTS.md's strict post-phase reading: approve the explicit amendment in M02_ENGINEERING_CONTRACT_PROPOSED.md or redesign before implementation. Approve manual test-registry trust, v2 encoding, cap 16, lost-secret/award liveness, client publication gate and immutable migration policy. These are product/security decisions, not passed experiments. Neither this document nor M01-E authorizes M02, Git operations or production use.
