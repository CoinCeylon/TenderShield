# M06-B3 historical public evidence (captured 2026-12-11)

**Historical evidence, not new verification.** These files preserve the public state of the accepted TenderShield index. In that index the verification run `cached-13d9f7a0-278c-4a11-b764-9ffafa7bf540`, completed **2026-12-10T22:32:47.639Z**, verified **37 / 37** audit events:
- 33 events of the 4 recorded demonstration tenders;
- the 4 events of the real testnet M06-B3 synthetic tender.

The files let anyone inspect that result from a clean checkout without a database. They do **not** make the portal display it, and they must never be imported or presented as fresh verification. To obtain a new verification, follow [`docs/DEMONSTRATION_REPRODUCTION.md`](../../DEMONSTRATION_REPRODUCTION.md).

TenderShield is a competition MVP on test networks.
- Midnight Preview is authoritative for procurement decisions.
- Cardano Preprod anchors deterministic audit-evidence digests.
- Cardano does not verify Midnight zero-knowledge proofs, and the anchoring is not a trustless bridge.

## Files

Hashes are in [`MANIFEST.json`](MANIFEST.json) and [`SHA256SUMS`](SHA256SUMS).

| File | Content | Source |
| --- | --- | --- |
| `api-tenders.json` | Five-tender overview (4 RECORDED_DEMONSTRATION, 1 LIVE) | `GET /api/tenders?limit=50` |
| `api-audit-summary.json` | Index summary: 5 tenders, 37 events, 38 anchors, 37 VERIFIED at the 22:32:47Z run | `GET /api/audit/summary` |
| `api-m06b3-tender.json` | M06-B3 rules, 8 finalized Midnight actions, outcome (phase 4 AWARDED, 1,650,000,000 cents) | `GET /api/tenders/b16b…7612` |
| `api-m06b3-events.json` | The 4 M06-B3 audit events with payloads and evidence digests | `GET /api/tenders/b16b…7612/events?limit=50` |
| `api-m06b3-verification.json` | Per-event verdicts, coverage, and the bound Cardano anchors (transaction, block, label 65536 metadata) | `GET /api/tenders/b16b…7612/verification?limit=50` |
| `verification-runs.json` | The complete run history, including the preserved UNAVAILABLE attempt of 2026-12-10T21:43:43.882 | Read-only query (allowlisted metadata) |
| `m03-auditor-report.json` | The independent M03 auditor result on the accepted state: 37 / 37 VERIFIED, 68 actions, observed 2026-12-10T22:46:50.727Z | Allowlisted copy of the auditor report |

The following public evidence is already tracked elsewhere and is not duplicated here:
- `packages/contracts/midnight/evidence/m06b3-lifecycle.json`: the lifecycle claims.
- `packages/contracts/midnight/evidence/m06b3-verification.json`: lifecycle verifier, 21 / 21.
- `packages/blockchain/coordinator/test-fixtures/m06b3-step3-registration-report.json`: the accepted registration report, SHA-256 `23b7d5e6…65b9`.
- `packages/blockchain/cardano/test-fixtures/m06b3-anchor-plan-reviewed.json`: the reviewed anchor plan, SHA-256 `968a482f…eeef`.

## Provenance and limitations

- **How the files were captured.** The API captures were read on 2026-12-11 from the local, **non-authoritative** PostgreSQL index of the accepted M06-C Step 7 state (295 rows), through the read-only public API.
  - Every `data` object was validated against the shared strict public-API schemas (`packages/shared/src/public-api.ts`).
  - Each file records its own `capturedAt`.
  - No verdict, timestamp or observation was edited.
- **What `freshness` means.** `freshness` in a capture is the API state **at capture time**: FRESH, because the capture happened within 24 hours of the run. It becomes STALE after 2026-12-11T22:32:47Z, and the captures are not updated to reflect that. The verification itself happened at the run time shown in `lastSuccessfulAt` and in each event's `observation`.
- **Coordination records.** `api-m06b3-verification.json` contains coordination status from the operator's private journal (status, attempt count, anchor transaction). A clean reconstruction has no such records.
- **Content is public only.** The files contain:
  - testnet contract addresses and transaction hashes, block hashes and heights;
  - evidence digests and payloads;
  - synthetic public identities (digests);
  - the already revealed synthetic bid amount.

  They contain no wallet material, signing keys, signed transaction bytes, supplier secrets, bid-opening nonces, vault content, credentials, environment values or local paths. Every file was scanned before it was tracked.
- **Known limitations.** EX-01 and EX-02, the Preview HTTP 403 and transport outage, the single Cardano provider, the address-history discovery boundary, and the remaining disclosures are listed in [M06_EVIDENCE.md](../../M06_EVIDENCE.md) §21.22.

## Offline inspection

From the repository root, after `pnpm install --frozen-lockfile` and `pnpm build:packages`:

```bash
cd docs/evidence/m06b3 && shasum -a 256 -c SHA256SUMS && cd -
```

```bash
node --input-type=module -e "import { digestOf } from './packages/blockchain/cardano/dist/audit/index.js'; import { readFileSync } from 'node:fs'; for (const e of JSON.parse(readFileSync('docs/evidence/m06b3/api-m06b3-events.json', 'utf8')).response.data.items) console.log(e.event, digestOf(e.payload) === e.digest ? 'digest matches' : 'MISMATCH')"
```

```bash
node --input-type=module -e "import * as s from './packages/shared/dist/public-api.js'; import { readFileSync } from 'node:fs'; const r = f => JSON.parse(readFileSync('docs/evidence/m06b3/' + f, 'utf8')).response.data; s.tenderListSchema.parse(r('api-tenders.json')); s.auditSummarySchema.parse(r('api-audit-summary.json')); s.tenderDetailSchema.parse(r('api-m06b3-tender.json')); s.tenderEventsSchema.parse(r('api-m06b3-events.json')); s.tenderVerificationSchema.parse(r('api-m06b3-verification.json')); console.log('all captures match the public API schemas')"
```

The four anchor transactions in `api-m06b3-verification.json` can be looked up on any Cardano Preprod explorer. Their label 65536 metadata carries the same digests.
