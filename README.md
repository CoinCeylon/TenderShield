<div align="center">

# TenderShield

**Private bids. Transparent decisions. Verifiable trust.**

Privacy-preserving public procurement on **Midnight**, with independent audit evidence on **Cardano**.

UniHack 2026 · Blockchain for Real-World Adoption · Team Algorynth, Rajarata University of Sri Lanka

[▶ Watch the demo video (3:20)](https://drive.google.com/file/d/1HuNM5LvWnIn3EDpqgsWmno7uccBQKDzN/view?usp=sharing) · [Quick start](#quick-start) · [How it works](#how-it-works) · [Evidence](#evidence-and-reproducibility) · [Limitations](#limitations-and-trust-boundaries)

</div>

> **Competition MVP on test networks only** (Midnight Preview, Cardano Preprod). Not production software, no security certification, no mainnet transactions or real payments.

![TenderShield overview page](docs/screenshots/m07/overview.jpg)
<sub>Screenshots in this README were taken on 13 Dec 2026 from a local read-only build over the full five-tender index (see [Evidence and reproducibility](#evidence-and-reproducibility)). The quick start loads the four recorded scenarios only, so its counts differ.</sub>

## The problem

Public tenders need two things that pull against each other:

- **Confidential bids.** Suppliers must not see each other's prices before the deadline.
- **Public accountability.** Anyone should be able to check, afterwards, that the published rules picked the winner.

Today both depend on trusting whoever runs the process: the sealed envelope, the e-procurement operator, the evaluation committee. Bidders and the public cannot check the result for themselves.

## Our solution

TenderShield puts the rules, the sealed bids and the decision into a smart contract, and lets anyone check the evidence afterwards.

1. **The buyer publishes the rules once.** Budget, eligibility minimums, approved suppliers and deadlines are fixed on chain and cannot be edited.
2. **Suppliers submit sealed bids.** Only a salted fingerprint (commitment) of each bid goes on chain. The price stays in the supplier's encrypted browser vault.
3. **After the deadline, suppliers reveal.** The contract checks each reveal against its sealed fingerprint and the eligibility rules.
4. **The contract picks the winner.** Lowest eligible price wins; ties go to the earliest bid. The buyer can only confirm that result. There is no override.
5. **Anyone can audit.** Fingerprints of every key event are anchored on Cardano, and an auditor can recompute and compare them in the browser.

## Key features

| | |
| --- | --- |
| **Sealed, contract-checked bids** | Salted commitments on Midnight; reveals are checked against the commitment, the budget and in-circuit eligibility claims. |
| **Deterministic award** | A fixed 16-slot scan selects the lowest eligible revealed amount (integer LKR cents), earliest submission on ties. No buyer override. |
| **Rules that cannot change** | Tender rules and the supplier registry are immutable after publication. |
| **Encrypted supplier vault** | Bid data stays in the browser (AES-GCM, PBKDF2-derived key) until the supplier chooses to reveal. It never reaches the server. |
| **Independent audit anchors** | Deterministic digests of finalized Midnight evidence are anchored as Cardano Preprod metadata (label 65536). |
| **In-browser verification** | Auditors recompute evidence digests locally and see per-event verdicts, confirmation depth and freshness. |
| **Role portals** | Auditor, buyer, supplier and a guided eight-step demonstration, on desktop and mobile. |
| **Safe by default** | The default build is read-only: no wallet needed and transaction submission disabled. |

## Who it is for

Intended users. The MVP demonstrates these roles on test networks; no organisation has adopted it yet.

| Audience | What they get |
| --- | --- |
| **Procuring organisations** (universities, donor-funded and NGO programmes; public bodies are a possible later market) | A tender process whose outcome is decided by published rules and can be defended with public evidence. |
| **Suppliers** | Confidential prices before the deadline and assurance that the stated rule, not discretion, picks the winner. |
| **Auditors, oversight bodies and the public** | Evidence they can check independently, without trusting the operator's database. |

## How it works

| Layer | Role |
| --- | --- |
| **Midnight Preview** (authoritative) | A Compact smart contract ([`procurement.compact`](packages/contracts/midnight/src/procurement/procurement.compact)) holds the immutable rules, frozen supplier registry and deadlines; accepts commitments; checks reveals; and selects the winner. Procurement outcomes come only from this contract. |
| **Cardano Preprod** (audit anchors) | `TenderShield.audit.v1` digests of finalized Midnight evidence are anchored in transaction metadata (label 65536), so anyone can check that the evidence was published and has not changed. |
| **Browser** | The encrypted supplier vault, wallet proving (Lace via the Midnight dApp connector) and local digest recomputation. |
| **API and PostgreSQL** | A read-only public index of chain evidence. It never decides an outcome and never stores unrevealed amounts, private witnesses or opening secrets. |

**Lifecycle:** Draft → Open (sealed submission) → Reveal → Evaluated → Awarded, enforced against ledger time and contract identities.

**What "dual-chain verification" means here:** every audit event rebuilt from finalized Midnight evidence must match exactly one sufficiently deep Cardano anchor. Cardano does **not** verify Midnight's zero-knowledge proofs, and the anchoring is **not** a trustless bridge.

More detail: [architecture](docs/ARCHITECTURE.md), [security](docs/SECURITY.md), [decisions](docs/DECISIONS.md).

## Demo video

**[▶ Watch the TenderShield demonstration video (Google Drive)](https://drive.google.com/file/d/1HuNM5LvWnIn3EDpqgsWmno7uccBQKDzN/view?usp=sharing)**

A 3-minute-20-second demonstration of TenderShield's refined interface, with synthesized English narration and burned-in subtitles. It shows the guided tender walkthrough (sealed bids, reveal, the contract's award), the auditor's evidence and freshness checks, in-browser digest recomputation and the disabled-by-default live mode. It was recorded on 13 Dec 2026 from a local read-only build over the full five-tender testnet evidence index, with no wallet connected and no transactions submitted.

## Quick start

This runs the **recorded demonstration**: the four recorded testnet scenarios, imported offline from a tracked snapshot. It needs no wallet, no blockchain access and no secrets.

**You need:**

- Node.js **22.23.5** (`.nvmrc`; with nvm: `nvm install && nvm use`);
- pnpm **10.34.9** (`corepack enable && corepack prepare pnpm@10.34.9 --activate`);
- Docker with Docker Compose v2, running;
- free ports 4000 (API), 5173 (web) and 5432 (database);
- a POSIX shell (zsh or bash). The commands below are written for macOS or Linux.

```sh
nvm use                          # Node 22.23.5
pnpm install --frozen-lockfile
pnpm env:init                    # creates an ignored .env with random local credentials
pnpm db:up                       # PostgreSQL in Docker
pnpm index:setup                 # migrations + offline import of the recorded scenarios
pnpm dev                         # API on :4000, web app on :5173
```

Open **http://127.0.0.1:5173**. To stop, press `Ctrl+C`, then run `pnpm db:down` (your local data volume is kept).

**Where this has been tested.**

| Platform | What was tested |
| --- | --- |
| macOS ARM64 | These quick-start steps, by the team. The offline import was also run from a fresh clone with an isolated database on 11 Dec 2026. |
| Ubuntu (GitHub Actions) | Install, database setup and migration, build and every test suite, on each pull request and merge. CI does not run `pnpm index:setup` or `pnpm dev`. |
| Windows, Intel macOS | **Not tested** |

### What to look at (judge walkthrough)

1. **Guided demo** (top menu). Step through the primary scenario: 100 laptops, a LKR 20,000,000 budget, four sealed bids.
   - *Private bid commitments:* only sealed fingerprints are public.
   - *Reveal:* bid #2 is never revealed, so its price stays private.
   - *Deterministic evaluation:* the on-chain contract outcome (LKR 16,500,000) and the browser's own reference check agree.
   - *Award:* the buyer can only confirm the contract's result.
2. **Auditor** (top menu). Verified events, freshness and the last completed verification. Results older than 24 hours are clearly marked **Stale**: they are historical, not current confirmation.
3. **Tenders → any tender → Audit evidence.** Click **Recompute digests in this browser** and compare each fingerprint with its Cardano anchor.
4. **More → Live demo.** The read-only build shows *Submission is disabled in this build*. No wallet is needed for anything above.

![Guided demo: deterministic evaluation](docs/screenshots/m07/guided-demo-evaluation.jpg)
<sub>Guided demo, step 6 of the primary recorded scenario: the contract's outcome and the browser's reference check agree.</sub>

## Evidence and reproducibility

Two kinds of tender appear in the application, and they are kept apart:

- **4 recorded scenarios** (7–8 Dec 2026): 60 finalized Midnight Preview transactions and 33 audit events, all anchored on Cardano Preprod. Labelled *Recorded testnet demonstration* in the app.
- **1 live synthetic tender, M06-B3** (10 Dec 2026): run by the team through the Lace wallet. 8 finalized Midnight transactions (6 carrying contract zero-knowledge proofs), 4 audit events anchored by 4 Cardano transactions, awarded at LKR 16,500,000.00. It is a synthetic demonstration, **not a real government procurement**.

| Result | Value | When |
| --- | --- | --- |
| Indexed tenders | 5 (4 recorded, 1 live synthetic) | Accepted index, 10 Dec 2026 |
| Midnight lifecycle actions / audit events | 68 / 37 | Accepted index |
| Cardano anchors indexed | 38 (37 audit anchors + 1 feasibility anchor) | Accepted index |
| Dual-chain verification | **37 / 37 verified** | Run completed 10 Dec 2026, 22:32:47 UTC ([evidence package](docs/evidence/m06b3/README.md)) |
| Independent reconstruction | **37 / 37 verified** again, from a fresh clone, isolated database, no wallet | 11 Dec 2026, 16:56:46 UTC ([M06 evidence §21.24](docs/M06_EVIDENCE.md)) |

Verification results are point-in-time observations; a new run records new timestamps and depths.

**Two ways to check this yourself:**

| | Recorded demonstration (Part 1) | Network reconstruction (Part 2) |
| --- | --- | --- |
| **What it rebuilds** | The 4 recorded scenarios (4 tenders, 60 actions, 33 events, 34 anchors) | The full 5-tender index, then a **new** verification against the public chains |
| **Network** | None after installation | Public Midnight Preview and Koios (Cardano Preprod) providers |
| **Extra tools** | None | Compact compiler 0.36.1 |
| **Tested on** | macOS ARM64 (Node, pnpm and Docker only) | **macOS ARM64 only.** The scripted compiler install supports macOS ARM64 only; Linux, Windows and Intel macOS are untested. |
| **Measured time** | Not separately timed | About 22 minutes on 11 Dec 2026 (compile ~1 min, registration ~8 min, verification ~13 min) |

Step-by-step instructions for both parts: [docs/DEMONSTRATION_REPRODUCTION.md](docs/DEMONSTRATION_REPRODUCTION.md). Neither part needs a wallet, private key or secret, and neither submits a transaction.

The historical 37 / 37 result is also preserved as sanitized public evidence with a manifest and checksums. It can be checked offline:

```sh
cd docs/evidence/m06b3 && shasum -a 256 -c SHA256SUMS
```

![Auditor portal: verification results](docs/screenshots/m07/auditor-verification.jpg)
<sub>Auditor portal on 13 Dec 2026: the 10 Dec result is shown as <b>Stale</b>, because it is historical and not current confirmation.</sub>

## Viability and sustainability

> **Proposed, not yet validated.** None of the business model below has been tested with customers.

- **First market:** universities and donor-funded or NGO programmes that run their own tenders and must show donors a fair process.
- **Who pays:** the procuring organisation, per tender or by subscription. Suppliers and auditors use it free, which keeps participation and scrutiny open.
- **Path to adoption:** a non-binding **shadow pilot** that runs alongside an official tender, to build evidence while limiting operational and legal risk.

**Needed before production (proposed).** None of the following is implemented or started; it is the work the team expects real adoption to require:

- mainnet readiness of the Midnight toolchain and contract;
- an independent security audit;
- legal review of on-chain procurement records in each target jurisdiction;
- redundant blockchain data providers;
- validation of demand and pricing with real procuring organisations.

## Running the tests

All tests need the local database from the quick start to be running (`pnpm db:up`). Some create temporary, isolated test schemas in it and remove them afterwards; they never touch the imported demonstration data.

**Quick check:**

```sh
pnpm test                 # unit tests
```

**Full suite**, the same steps as CI. Stop `pnpm dev` first so that ports 4000 and 5173 are free:

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm db:check             # real database query
pnpm test:integration     # API, database and verification-coverage checks
PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright" pnpm exec playwright install chromium
PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright" pnpm test:e2e    # browser tests at 1440, 375 and 320 px
```

The end-to-end tests start their own API and web servers and use mocked API responses for some scenarios; they check interface behaviour, not chain state.

**Latest results:** unit 494 passed, 3 skipped (2 proving integrations and 1 live Preview read, all disclosed); integration passed (26 verification-coverage checks); end-to-end 102 / 102. Full CI on `develop` passed: run [49113094044](https://github.com/CoinCeylon/TenderShield/actions/runs/49113094044), merge `1d4dfe1`, 13 Dec 2026.

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Build libraries, then start the API (watch) and the web app |
| `pnpm index:setup` | Migrate and import the recorded scenarios (offline) |
| `pnpm verify:refresh` | New dual-chain verification from public providers (read-only) |
| `pnpm db:up` / `pnpm db:down` | Start / stop PostgreSQL (the data volume is kept) |

The API is public, read-only and unauthenticated: `GET /api/health`, `/api/version`, `/api/tenders`, `/api/tenders/:contract`, `/api/tenders/:contract/events`, `/api/tenders/:contract/verification` and `/api/audit/summary`.

<details>
<summary>Repository layout and configuration notes</summary>

```text
apps/web                 React + Vite frontend (portals, vault, wallet, verification)
apps/api                 Express read-only REST API
packages/contracts       Midnight Compact procurement contract, evidence and CLIs
packages/blockchain      Cardano audit layer, indexer and verification coordinator
packages/shared          Shared contracts and validation
packages/database        Prisma schema and migrations
infrastructure           Local PostgreSQL Compose configuration
tests/e2e                Playwright browser tests
tests/integration        API, database and verification-coverage tests
docs                     Architecture, requirements, security and evidence
```

- `pnpm env:init` writes a root `.env` (mode 0600) and never overwrites one. Never commit `.env`, wallet material or private inputs.
- The frontend never reads the root `.env`. Only `VITE_API_URL` may be set, in an ignored `apps/web/.env.local`. Never prefix credentials with `VITE_`.
- The web app's `/api` proxy is fixed at port 4000. To use other ports, see [DEMONSTRATION_REPRODUCTION.md](docs/DEMONSTRATION_REPRODUCTION.md).
- Operator CLIs (`index:register`, `index:sync`, `verify:refresh`) only read from the chains. Anchoring uses a journalled single-worker coordinator with a funded test wallet and is **not** part of the public demonstration.

</details>

## Limitations and trust boundaries

- **Test networks only.** Midnight Preview and Cardano Preprod; no mainnet, no real money, no certification.
- **Cardano does not verify Midnight proofs.** It anchors evidence digests. The link between the chains is not a trustless bridge.
- **Revealed bids become public by design.** Unrevealed bids are excluded from evaluation and stay private.
- **EX-01:** standalone verification of a completed Midnight proof is not available for the pinned toolchain; outcomes rely on observed canonical network execution.
- **EX-02:** deadlines use approximate ledger time; exact UTC-boundary enforcement is not claimed.
- **Wallet submission is disabled in the default build.** The demonstration grant is a client-side interlock, not an on-chain security boundary.
- **Providers:** a Midnight Preview HTTP 403 and a transport outage were observed and are not known to be resolved; Cardano data comes from a single provider (Koios).
- **Operator trust:** anchoring relies on a local durable journal; the index and API are convenience layers, not authorities.
- **Platforms:** the network reconstruction is tested on macOS ARM64 only; Windows is untested.
- **Accessibility:** checked by role- and name-based tests only; no accessibility certification.

<details>
<summary>Further technical disclosures</summary>

- **Trust boundaries:** the data-provider, address-history discovery and verified-cache validation boundaries; the local durable-journal assumption for anchoring; and the Step 6 external stop-guard limitation.
- **Midnight fees:** a fee discrepancy is disclosed in the M06 evidence.
- **Tests:** cache-dependent tests were not executed, and 3 tests are skipped (2 proving integrations, 1 live Preview read).
- **Dependencies and build:** 26 transitive tooling advisories were assessed; none is reachable from the web bundle. The build reports a bundle-size warning.
- **Operator workflow:** the operator commands are local CLIs. There is no hosted indexer, and anchoring needs a local journal and a funded test wallet.
- **Ports:** the web app's `/api` proxy is fixed at port 4000.

</details>

Full disclosures: [SECURITY.md](docs/SECURITY.md) and [M06 evidence](docs/M06_EVIDENCE.md) §21.22.7, §21.25.4 and §21.26. Project status: [STATUS.md](docs/STATUS.md).

## Team

**Team Algorynth**, Rajarata University of Sri Lanka.

Developed by Team Algorynth, Rajarata University of Sri Lanka. AI-assisted development tools, including Claude and ChatGPT, were used under the team's direction and review.

`main` holds tested releases, `develop` integrates work through pull requests, and history is never rewritten ([AGENTS.md](AGENTS.md)).

## License

[Apache License 2.0](LICENSE)
