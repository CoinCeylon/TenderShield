# M05 engineering handoff — frontend portals

> Update 2026-12-08: M05 is implemented and conditionally accepted. See [M05_EVIDENCE.md](M05_EVIDENCE.md) for what was built and [M06_HANDOFF.md](M06_HANDOFF.md) for what remains. The text below is the original pre-M05 handoff.

Prepared 2026-12-08 at the end of the M04 build. **At that time M05 was not authorized and nothing in this document was implemented in `apps/web`.** It describes the M04 API that M05 should consume, and the recommended order: the Auditor portal first.

Read first: AGENTS.md, STATUS.md, HANDOFF.md, [M04_EVIDENCE.md](M04_EVIDENCE.md), [M03_EVIDENCE.md](M03_EVIDENCE.md), SECURITY.md and the M05 section of [M04_HANDOFF.md](M04_HANDOFF.md) (wallet, vault and Buyer/Supplier guidance there still applies).

## What M04 provides

A read-only REST API over a **non-authoritative** PostgreSQL index of public data:
- the four recorded M02 Midnight Preview tenders (60 actions);
- 33 `TenderShield.audit.v1` events and their 33 Cardano Preprod anchors, plus the M01 feasibility anchor;
- persisted verification runs, each with its own timestamp and kind.

Midnight decides every outcome. The API never selects a winner and never accepts bid material. Indexed tender fields are bound to the digest-anchored audit evidence, and `verify:refresh` reports any edited index row as MISMATCH. Cardano anchors prove publication of evidence digests only. They are not Midnight proof verification (EX-01), and observed depth is not finality.

Local startup:

```bash
source ~/.nvm/nvm.sh && nvm use
pnpm db:up
pnpm index:setup        # migrate (non-destructive) + idempotent recorded-evidence import
pnpm dev                # web on :5173 (proxies /api), API on :4000
```

Optional, read-only operator refresh (needs public providers; may report UNAVAILABLE):

```bash
pnpm index:sync         # incremental: latest action per contract + canonical re-check
pnpm verify:refresh     # fresh re-derivation + Cardano check; persists a VerificationRun
```

## API contract

All responses use the existing envelope:
- success: `{ "ok": true, "data": … }`;
- failure: `{ "ok": false, "error": { "code", "message" }, "requestId" }`.

Every response carries `X-Request-Id`, `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`. CORS uses the exact origin allowlist and allows GET, HEAD and OPTIONS only.

Every response body is parsed against the strict zod schemas in `packages/shared/src/public-api.ts` before it is sent. Import those schemas and types in the web app; do not redefine them.

| Endpoint | Query | Schema | Notes |
| --- | --- | --- | --- |
| `GET /api/tenders` | `limit` 1–100 (default 50), `offset` 0–10000 | `tenderListSchema` | Tender summaries in deployment order |
| `GET /api/tenders/:contract` | none | `tenderDetailSchema` | Rules, registry, public slots, revealed bids, contract outcome, informational reference evaluation, Midnight actions |
| `GET /api/tenders/:contract/events` | `limit`, `offset` | `tenderEventsSchema` | Canonical audit payloads and digests in chain order; `chainComplete` |
| `GET /api/tenders/:contract/verification` | `limit`, `offset` | `tenderVerificationSchema` | Per-event verdict from the latest completed run, anchors, freshness, coordination status |
| `GET /api/audit/summary` | none | `auditSummarySchema` | Totals, verdict counts, M01/unexpected/malformed anchors, providers, trust statement |

`:contract` must be exactly 64 lowercase hex characters.

Errors:

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | `INVALID_CONTRACT` | Malformed contract address |
| 400 | `INVALID_QUERY` | Malformed or unknown query parameter |
| 400 | `FORBIDDEN_INPUT` | Any query or body name resembling bid material: secret, nonce, witness, seed, mnemonic, private, opening, experience, warranty, amount, signed, cbor, password or key. The value is never echoed |
| 400 | `UNEXPECTED_BODY` | A request body was sent |
| 404 | `NOT_FOUND` | Unknown tender |
| 405 | `METHOD_NOT_ALLOWED` | Anything except GET or HEAD |
| 500 | `INTERNAL_ERROR` | The read model produced data that fails the public schema. Fail closed; nothing is sent |
| 503 | `INDEX_UNAVAILABLE` | Database unavailable, or index not configured |

Sanitized live responses are in [docs/api-examples/](api-examples/). They are real data from the local index, with each list truncated (the truncation is marked).

## States the UI must render

| Field | Values | UI meaning |
| --- | --- | --- |
| `evidenceClass` | `RECORDED_DEMONSTRATION`, `LIVE` | All four tenders are `RECORDED_DEMONSTRATION`. Show a persistent "recorded demonstration evidence (created 2026-12-07, verified on public test networks)" banner. Never call them live tenders |
| `observation.kind` | `RECORDED`, `LIVE`, `CACHED` | How the displayed row was last observed: from the committed snapshot, a live provider read, or the verified finalized-block cache |
| `observation.sourceMode` | `recorded`, `fresh`, `verified-cache`, `incremental` | Midnight retrieval mode used |
| `freshness.status` | `FRESH`, `RECORDED`, `STALE`, `UNAVAILABLE`, `NEVER_VERIFIED` | `RECORDED` means the last completed verification is recorded evidence from the committed snapshot (never render it as live). `FRESH` is a live or verified-cache run within `staleAfterSeconds` (24 h by default); `STALE` is older. `UNAVAILABLE` means the last attempt failed: keep showing the `lastSuccessfulAt` results, labelled with their timestamp |
| `verdict` | `VERIFIED`, `PENDING_ANCHOR`, `MISMATCH`, `UNAVAILABLE`, `DUPLICATE` | An event with no completed run is `UNAVAILABLE` with the detail "no completed verification run recorded". Never render `UNAVAILABLE` as "not found" or "not anchored" |
| `providers[].status` | `AVAILABLE`, `UNAVAILABLE`, `UNKNOWN` | `UNKNOWN` after a recorded import (no live attempt yet). A refusal is described as "provider unavailable"; do not call an HTTP 403 rate limiting |
| `reference.agreesWithContract` | `true`, `false`, `null` | Informational client-reproducible check, never authoritative. `null` means not yet evaluated |
| `slots[].amountCents` | decimal string or `null` | `null` for every unrevealed slot. Never infer or display a private amount |

Amounts are integer LKR cents as decimal strings. Format them with `BigInt`, never floating point. Heights are integers; hashes are full 64-hex strings. Abbreviate hashes visually only, and offer a copy control.

Cardano anchors include `explorerUrl` (Preprod Cardanoscan). No verified Midnight Preview explorer URL is known, so show Midnight hashes without a link unless one is verified from official documentation.

## Recommended M05-A: Auditor portal (first, judge-visible)

1. **Overview** (`/auditor`): `GET /api/audit/summary` totals, verdict counts, freshness, providers and the trust statement (Midnight authoritative; Cardano digest anchors; EX-01/EX-02; depth ≠ finality). Also the M01 feasibility anchor, shown separately.
2. **Tender list:** `GET /api/tenders` with phase, outcome, event count, verdict counts and the evidence-class badge.
3. **Tender detail:** `GET /api/tenders/:contract`.
   - Rules (immutable), registry and slots, with unrevealed slots shown as "not revealed".
   - The contract outcome next to the reference evaluation and its agreement flag.
   - The Midnight action timeline.
4. **Evidence and verification:** `events` and `verification`, showing per event:
   - the digest and verdict;
   - the Cardano transaction, depth and `observedAt`;
   - the explorer link and coordination status.
5. **Optional independence check:** recompute `sha256(canonical payload)` in the browser with WebCrypto and compare it with `digest`. Canonicalization is in `packages/blockchain/cardano/src/anchor.ts` (`canonical`); port it, or expose it through `packages/shared`.
6. **Explicit states:** loading, live/recorded, pending, unavailable, mismatch and duplicate. Cover each with Playwright using route mocks, so CI needs no public providers.

## Not available from M04 (do not imply otherwise)

- There are no write endpoints. Buyer and Supplier flows need the Midnight wallet connector, client proving and the encrypted bid vault (`EncryptedBidStore` is still an interface only). Each needs separate authorization for new Preview transactions.
- There is no automatic indexer or anchor worker. Sync and verification are operator commands. The API serves the last persisted results with timestamps and never runs a scan in a request.
- There is no authentication; the API is public read-only data.
- Cardano anchoring of new events is not implemented as a service. The M03 coordinator now runs over `PrismaCoordinationStore`, but submission remains an operator action requiring authorization.
