# M01-C Cardano Preprod experiment

The top-level files (`anchor.ts`, `run.ts`) are the M01-C feasibility experiment. `src/audit/` is the M03 audit layer: `TenderShield.audit.v1` schema, label-65536 metadata, a file-journalled single-worker coordinator, a Koios destination and a read-only auditor. Its CLIs and the Midnight source adapter are in `packages/contracts/midnight/src/procurement/audit-*.mjs`, and results are in docs/M03_EVIDENCE.md. Neither part is a trustless bridge or Midnight proof verification.

Use Node 22.23.5 and pnpm 10.34.9 from the workspace. Commands:

```sh
pnpm --filter @tendershield/cardano-feasibility evidence
pnpm --filter @tendershield/cardano-feasibility prepare:wallet
pnpm --filter @tendershield/cardano-feasibility test
```

`evidence` hashes the public record in `evidence/midnight-execution-v1.json` and writes public artifacts into ignored `tmp/m01-cardano/`. Serialization is UTF-8 without a BOM or final newline, recursively sorted object keys, preserved array order, compact JSON escaping, and safe-integer numbers only. This is a restricted experimental format, not a general RFC 8785 implementation. Label 65536 is in CIP-10's private-use range, not a registered TenderShield label. Every metadata text/map-key value is limited to 64 UTF-8 bytes; the hex SHA-256 digest is exactly 64 ASCII bytes. No identifiers are truncated.

`prepare:wallet` verifies Preprod network magic 1 via the fixed Koios endpoint, creates exactly one isolated wallet or restores that same wallet, exercises a synthetic local metadata transaction, and queries live UTxOs. The synthetic transaction references an explicitly nonexistent zero-hash input. It is never submitted and its local signing is not network acceptance. Private material stays in ignored `wallets/m01-cardano-preprod/` with 0700/0600 permissions. Do not paste or commit wallet files.

Current blocker: manual free test-ADA funding through https://docs.cardano.org/cardano-testnets/tools/faucet. Select **Preprod**, use the address printed by the script and click **Receive test ada**. No API credential is needed for the currently tested Koios read path. Do not buy ADA or use mainnet funds.

After funding, the genuine submission/confirmation flow still must be implemented and tested: choose actual UTxOs; validate live minimum output and fees; inspect signed metadata; journal the computed transaction hash before submission; confirm inclusion and depth independently; retrieve metadata and compare the digest. Never retry an uncertain submission without querying its computed hash and wallet state first. A submission identifier alone is not acceptance, and confirmation depth is not absolute finality.

The provider module is replaceable. Mesh 2.0.0 resolves provider 1.9.0-beta.101, whose common/core-cst dependencies are 1.9.0-beta.100. Tested paths do not establish compatibility of every Mesh feature. Preserve the peer warning and blocked native optional build scripts until a demonstrated requirement justifies a scoped change.

See `docs/M01_EVIDENCE.md` at the repository root for exact public evidence and the preserved Midnight standalone-verification limitation.

## Funded execution checkpoint

The 2026-12-04 faucet funding and genuine anchor succeeded. The earlier funding blocker above is historical. The anchor hash is `4605cc49cc974f8b2b601ec0a672a90cc7766abfe4a196d5944f2c8835bc080a`; see the engineering evidence for block, fee and observed depth.

Build, then run `node packages/blockchain/cardano/dist/run.js` from the root for read-only confirmation using the existing local journal. `--submit` was used once for the initial authorized submission. An exclusive, flushed journal prevents another submission, including after an uncertain result. Never remove it to retry. Fresh checkouts must use the public hash in the evidence for read-only queries; the script requires the original ignored journal. `complete()` balances the transaction; `completeSync()` only serializes the synthetic fixture and is not suitable for the genuine flow. Exact `@meshsdk/core-cst` 2.0.0 is explicitly declared to decode and inspect signed metadata, output balance and fee before submission. Public API queries are independent of the submission response but still rely on Koios infrastructure, not a locally operated Cardano node.
