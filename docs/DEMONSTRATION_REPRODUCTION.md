# Reproducing the TenderShield demonstration from a clean checkout

TenderShield is a **competition MVP on test networks** (Midnight Preview, Cardano Preprod).
- **Midnight is authoritative** for procurement decisions.
- **Cardano Preprod anchors** deterministic audit-evidence digests.
- The application performs **dual-chain evidence verification**: each audit event rebuilt from finalized Midnight evidence must match a sufficiently deep Cardano anchor.

Cardano does **not** verify Midnight zero-knowledge proofs, the anchoring is **not** a trustless bridge, and TenderShield is not a production-certified procurement system.

This guide rebuilds the public demonstration index **without any wallet**. It has two parts, and keeps four kinds of evidence apart:

| Kind | What it is | Where |
| --- | --- | --- |
| **Recorded scenarios** | The 4 M02 demonstration tenders (33 audit events), recorded and verified on 2026-12-08 | Tracked snapshot, imported offline (Part 1) |
| **Real testnet M06-B3 demonstration** | One synthetic tender executed through Lace on Midnight Preview (8 finalized actions, 4 audit events) and anchored on Cardano Preprod (4 transactions) on 2026-12-10 | Public chains; reconstructed read-only with network access (Part 2) |
| **Historical public evidence captures** | The accepted index's public API responses and auditor result, with **37 / 37 VERIFIED** at the run completed 2026-12-10 22:32:47Z | [`docs/evidence/m06b3/`](evidence/m06b3/README.md), inspectable offline |
| **Newly collected verification** | The result of running `pnpm verify:refresh` on your machine, at the time you run it | Your local index (Part 2) |

**Local simulation** is a separate thing: the E2E tests and the `FIXTURE` screenshots use mocked API responses. They prove UI behaviour, not chain state.

> **Verified end to end on 2026-12-11** (M06_EVIDENCE.md §21.24). The setup ran from a fresh clone of commit `1d51af9` on macOS ARM64, with an isolated database and no wallet, journal, cache or original file. The result was 5 tenders, 68 actions, 37 events, 38 anchors and a newly obtained **37 / 37 VERIFIED**. Timings:
> - compiler download and M01 compile: 60 s;
> - procurement compile: 12 s;
> - registration: 8 min;
> - verification: 13 min.
>
> Linux, Windows and Intel macOS have not been tested. The architect accepted this run and closed release blocker RB-1 on 2026-12-12 (§21.25).
>
> Reconstruction needs the Midnight Preview and Koios providers to be available. The earlier HTTP 403 and transport outage remain unresolved disclosures. Each fresh run records new timestamps and depths. Cardano anchors evidence digests and does not verify Midnight proofs.

**No secret material is needed.** This reconstruction needs no funded wallet, private signing key, recovery phrase, supplier secret, bid-opening material, browser vault or existing local journal. It reads only public chain data, from the default Midnight Preview indexer and node and from Koios (Cardano Preprod), and it submits nothing.

## Requirements

| Requirement | Version or notes |
| --- | --- |
| Node | 22.23.5 (`.nvmrc`; `nvm install && nvm use`) |
| pnpm | 10.34.9 (`corepack enable && corepack prepare pnpm@10.34.9 --activate`) |
| Docker | Docker Engine with Compose v2 (PostgreSQL 16 image pinned in `infrastructure/compose.yaml`) |
| Compact compiler | 0.36.1. **Part 2 only:** the Midnight collector decodes contract state with the generated procurement contract. The scripted install is macOS ARM64 only (see Part 2, step 1). |
| Network | Part 1: none after installation. Part 2: public Midnight Preview and Cardano Preprod (Koios) providers, plus the Compact release download. |
| Proof server, Lace, tDUST | **Not needed.** Only for submitting new transactions, which is disabled in the default build and not part of this guide. |

> **Existing TenderShield database on the same machine.** The Compose project is named `tendershield`, so a second checkout's `pnpm db:up` targets the **same** container and volume. For a side-by-side test, use a distinct project name and port, for example:
>
> ```bash
> docker compose -p tendershield-repro --env-file .env -f infrastructure/compose.yaml up -d --wait
> ```
>
> Set `POSTGRES_PORT` and the port in `DATABASE_URL` in `.env` to a free port such as 55433, and `PORT` to, for example, 4100. Remove it afterwards with `docker compose -p tendershield-repro --env-file .env -f infrastructure/compose.yaml down -v`. If you change the API port, the web server's `/api` proxy (fixed at port 4000 in `apps/web/vite.config.ts`) and the same-origin CSP will not reach it. Either run the API on 4000 when no other TenderShield API is running, or query the API directly. The 2026-12-11 verification served the web build on another port (`vite preview --port 5273`) and forwarded the page's `/api` requests to the isolated API from the browser test harness; no application change was made.

## Part 1: offline (the four recorded scenarios)

```bash
nvm use
pnpm install --frozen-lockfile
pnpm env:init      # writes the ignored .env with random local credentials (never overwrites)
pnpm db:up         # PostgreSQL in Docker
pnpm index:setup   # migrations, then import of the tracked recorded snapshot
```

`index:setup` runs `db:migrate` and `evidence:import`. The import reads the tracked `packages/blockchain/coordinator/evidence/recorded-snapshot.v1.json`. The private coordination journal (`wallets/…/audit`, never tracked) is skipped automatically when it is absent; it is operational metadata and verification does not depend on it.

Expected result:
- 4 tenders (RECORDED_DEMONSTRATION), 60 contract actions, 33 audit events;
- 34 Cardano anchor observations (the 33 audit anchors and the M01 feasibility anchor);
- 1 recorded verification run with 33 VERIFIED results, shown as **Recorded** (historical, 2026-12-08), not as fresh.

The same import runs in CI and in `pnpm test:integration`.

## Part 2: network (M06-B3 and the five-tender, 37-event index)

All commands below are read-only toward both chains. None submits a transaction or uses a wallet.

**1. Generate the procurement contract** (once; needs network access for the compiler download).

```bash
node scripts/m01-compile.mjs                 # downloads Compact 0.36.1 (macOS ARM64, checksum-pinned) into the ignored tmp/
node scripts/m02-compile.mjs procurement     # writes the ignored packages/contracts/midnight/generated/procurement/
node scripts/m06-artifacts.mjs verify        # must report that the output matches the tracked manifest byte for byte
```

`m01-compile.mjs` also compiles the M01 feasibility contract, a harmless side effect. On other platforms there is no scripted compiler install. A Compact 0.36.1 compiler for that platform must produce output that passes `m06-artifacts.mjs verify`; this has not been validated by the project. Without the generated contract, `index:register`, `index:sync` and `verify:refresh` stop at module loading, before any provider request; `index:register` exits 2 and writes nothing.

**2. Register M06-B3 against the tracked accepted report** (Midnight Preview indexer and node).

```bash
pnpm index:register \
  --contract b16b5e1665643a3a47a24191a6bd522d386ba2a17ec4f068ce7436a1713f7612 \
  --deploy-tx de3cfc8b2783dbe7d1d853fe173a1e37f7739eb6e012a1cd0ef15a06218c9a73 \
  --scenario m06b3 --apply \
  --expect packages/blockchain/coordinator/test-fixtures/m06b3-step3-registration-report.json \
  --expect-sha256 23b7d5e6b99ab5a7b4d2ff8be00de68e3e7387f6e9423ed0337b5886c15e65b9
```

How the command behaves:
- Only the approved live source in `packages/blockchain/cardano/evidence/m06-live-sources.json` can be registered.
- The command performs a fresh, paced block scan of 476774–478318 (1,545 blocks; about 8 minutes at the default pacing of about 3 requests per second).
- It verifies the 8 finalized actions (canonical blocks, live state binding, transitions, locked verifier keys).
- It imports **only if** the deterministic evidence equals the tracked report, whose SHA-256 must match. Otherwise nothing is written.
- It is classified **LIVE**.
- After registration the index holds 5 tenders, 68 actions and 37 events, but still only 34 anchors: the four M06-B3 anchors are discovered by the next step.
- A dry-run report is written to the ignored `tmp/m06/registrations/`.

> Do **not** use `pnpm evidence:import --snapshot <report>` for M06-B3. That path imports every tender with evidence class RECORDED_DEMONSTRATION and would misclassify the LIVE tender (finding R2 in [M06_EVIDENCE.md](M06_EVIDENCE.md) §21.22.2).

**3. `pnpm index:sync` is not required.**
- It only re-checks indexed Midnight actions against the canonical chain, refreshes observation fields, and re-collects tenders with new actions.
- It does **not** import Cardano anchors or coordination journal records, and it does not reconstruct the journal from public data.
- All five tenders are terminal, so on a fresh index it changes nothing material. Running it is safe but optional.

**4. Verify both chains (new verification).**

```bash
pnpm verify:refresh
```

What happens:
- The command re-derives every audit payload from Midnight with a fresh scan: about 2,150 blocks in two groups, roughly 11–12 minutes at default pacing.
- It reads the anchoring address history from Koios.
- It **discovers and indexes the Cardano anchors** found there, including the four M06-B3 anchors. This is how they enter a fresh index; `CardanoAnchor` rows are created during verification.
- It stores a new verification run.

Exit codes:
- **0:** every event VERIFIED.
- **1:** completed with a non-verified result, a chain or outcome problem, or a source-binding refusal.
- **3:** a provider was unavailable. An UNAVAILABLE run is stored, no verdict is issued, and earlier results are kept.

Expected result when both providers are available and the evidence is still canonical:
- 5 tenders (4 RECORDED_DEMONSTRATION and M06-B3 LIVE), 68 contract actions, 37 audit events;
- 38 Cardano anchors (34 plus the 4 M06-B3 anchors);
- a new completed run with **37 / 37 VERIFIED**;
- M06-B3 in phase 4 (AWARDED), with a winning amount of 1,650,000,000 cents (LKR 16,500,000.00).

The four M06-B3 anchors are these Cardano Preprod transactions:

| Event | Cardano Preprod transaction |
| --- | --- |
| TENDER_CREATED | `7229c905069b501e82e53e7ad8ad1e3489b37646b97551904dfced712436b8c0` |
| BID_COMMITTED | `85237c955733b63646d6f0b9bfba870098109d4719ab834cd82bc9bd12245a1f` |
| TENDER_CLOSED | `b54b12c0210f7a5e0ee97de503f79e488b4a253c16485a8bb8f1baa1de785115` |
| TENDER_AWARDED | `ab605dba1bc07e21433e4ff433dd27594d4d1e9817159dcf0f0f823168cf3b02` |

**This is newly obtained verification.** It is not the historical 2026-12-10 result.
- Run IDs, timestamps, observed depths and heights will differ from the accepted local index.
- There will be **no coordination records**: they come only from the operator's private journal.
- The total row counts will therefore differ.
- If anything was anchored to the address since 2026-12-10, it is reported as an unexpected anchor.
- The historical result is preserved separately in [`docs/evidence/m06b3/`](evidence/m06b3/README.md).

**5. Run the API and portal.**

```bash
pnpm dev   # API on 127.0.0.1:4000 and the web app on http://localhost:5173 (the /api proxy targets port 4000)
```

In the browser:
1. Open **Auditor**: the overview lists "Indexed tenders" with their evidence classes and "Event coverage".
2. Choose **Browse tenders**, then **M06-B3 live synthetic demonstration (2026-12-10)** (`/auditor/tenders/b16b5e16…7612`).
3. The stepper shows all five lifecycle steps Completed, with the Live badge.
4. Open **Outcome**: the contract-selected supplier `41b59ae1…4917` (TS-DEMO-SUPPLIER-A) at LKR 16,500,000.00. The browser reference evaluation agrees.
5. Open **Audit evidence (4)** and choose **Recompute digests in this browser**. Each event shows its bound Cardano transaction and the time of your new run.

The default build is **submission-disabled**. The buyer and supplier portals are read-only, and the guided demo plays only the recorded scenarios.

## Provider outages, rate limits and safe failure

- **Pacing and retries.** Requests are paced at about 3 per second (`TS_SOURCE_MIN_INTERVAL_MS`, default 300). Transient errors and HTTP 429 are retried up to 6 times with backoff, honouring `Retry-After` up to 120 s. If a provider still fails, the command exits 3 and writes nothing, apart from an UNAVAILABLE run in the case of `verify:refresh`. Wait and rerun; increase `TS_SOURCE_MIN_INTERVAL_MS` if you are rate-limited.
- **Known provider issues.** An unexplained Midnight Preview HTTP 403 (EX-02) and a transport outage (2026-12-10) were observed during the project. Neither is known to be resolved. Koios is the only Cardano provider, and anchor discovery relies on its address history.
- **Refusals.** A changed or reorganised block, a binding mismatch or a report mismatch is reported and refused. Nothing is overwritten.
- **Unavailable verification.** When a verification run is UNAVAILABLE, the portal shows the attempt separately from the last completed run and does not label it completed.
- **Missing generated contract.** If registration, sync or verification fails immediately with a module-not-found error for `generated/procurement/contract/index.js`, complete step 1.
- **Stale results.** Results older than 24 hours are shown as STALE, with the time of the run that produced them.

## Offline inspection of the historical result

[`docs/evidence/m06b3/README.md`](evidence/m06b3/README.md) explains how to check the historical captures offline:
- the manifest SHA-256 values;
- schema validation;
- digest recomputation;
- the bindings to the four Cardano transactions.

The project's own consistency checks are recorded in [M06_EVIDENCE.md](M06_EVIDENCE.md) §21.23.
