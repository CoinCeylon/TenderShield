-- CreateEnum
CREATE TYPE "EvidenceClass" AS ENUM ('RECORDED_DEMONSTRATION', 'LIVE');

-- CreateEnum
CREATE TYPE "ObservationKind" AS ENUM ('RECORDED', 'LIVE', 'CACHED');

-- CreateTable
CREATE TABLE "Tender" (
    "contract" CHAR(64) NOT NULL,
    "scenario" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "evidenceClass" "EvidenceClass" NOT NULL,
    "deployTx" CHAR(64) NOT NULL,
    "deployHeight" INTEGER NOT NULL,
    "tenderId" CHAR(64) NOT NULL,
    "rulesDigest" CHAR(64) NOT NULL,
    "rules" JSONB NOT NULL,
    "registryCount" INTEGER NOT NULL,
    "registry" JSONB NOT NULL,
    "phase" INTEGER NOT NULL,
    "nextIndex" INTEGER NOT NULL,
    "slots" JSONB NOT NULL,
    "outcome" JSONB NOT NULL,
    "latestActionTx" CHAR(64) NOT NULL,
    "latestActionHeight" INTEGER NOT NULL,
    "midnightFinalizedHeight" INTEGER NOT NULL,
    "observationKind" "ObservationKind" NOT NULL,
    "sourceMode" TEXT NOT NULL,
    "observedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Tender_pkey" PRIMARY KEY ("contract")
);

-- CreateTable
CREATE TABLE "ContractAction" (
    "tx" CHAR(64) NOT NULL,
    "actionPosition" INTEGER NOT NULL,
    "contract" CHAR(64) NOT NULL,
    "sequence" INTEGER NOT NULL,
    "txPosition" INTEGER NOT NULL,
    "blockHeight" INTEGER NOT NULL,
    "blockHash" CHAR(64) NOT NULL,
    "kind" TEXT NOT NULL,
    "entryPoint" TEXT,
    "operation" TEXT NOT NULL,
    "stateSha256" CHAR(64) NOT NULL,
    "status" TEXT NOT NULL,
    "rawVerified" BOOLEAN NOT NULL,
    "stateBound" BOOLEAN NOT NULL,
    "observedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContractAction_pkey" PRIMARY KEY ("tx","actionPosition")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "key" CHAR(64) NOT NULL,
    "contract" CHAR(64) NOT NULL,
    "sequence" INTEGER NOT NULL,
    "event" TEXT NOT NULL,
    "sourceTx" CHAR(64) NOT NULL,
    "sourceActionPosition" INTEGER NOT NULL,
    "sourceBlockHeight" INTEGER NOT NULL,
    "digest" CHAR(64) NOT NULL,
    "payload" JSONB NOT NULL,
    "evidence" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "CardanoAnchor" (
    "txHash" CHAR(64) NOT NULL,
    "classification" TEXT NOT NULL,
    "eventKey" CHAR(64),
    "blockHeight" INTEGER NOT NULL,
    "blockHash" CHAR(64) NOT NULL,
    "feeLovelace" TEXT NOT NULL,
    "metadata" JSONB NOT NULL,
    "observedDepth" INTEGER,
    "observationKind" "ObservationKind" NOT NULL,
    "firstObservedAt" TIMESTAMP(3) NOT NULL,
    "lastObservedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CardanoAnchor_pkey" PRIMARY KEY ("txHash")
);

-- CreateTable
CREATE TABLE "VerificationRun" (
    "id" TEXT NOT NULL,
    "kind" "ObservationKind" NOT NULL,
    "status" TEXT NOT NULL,
    "sourceMode" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "midnightFinalizedHeight" INTEGER,
    "cardanoTipHeight" INTEGER,
    "requiredDepth" INTEGER NOT NULL,
    "summary" JSONB NOT NULL,
    "reason" TEXT,

    CONSTRAINT "VerificationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventVerification" (
    "runId" TEXT NOT NULL,
    "key" CHAR(64) NOT NULL,
    "verdict" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "anchorTxs" TEXT[],
    "depth" INTEGER,
    "observedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EventVerification_pkey" PRIMARY KEY ("runId","key")
);

-- CreateTable
CREATE TABLE "AnchorCoordination" (
    "key" CHAR(64) NOT NULL,
    "event" TEXT NOT NULL,
    "contract" CHAR(64) NOT NULL,
    "sourceTx" CHAR(64) NOT NULL,
    "digest" CHAR(64) NOT NULL,
    "metadata" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "attempts" JSONB NOT NULL,
    "inclusion" JSONB,
    "confirmation" JSONB,
    "notes" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnchorCoordination_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "WorkerLock" (
    "name" TEXT NOT NULL,
    "holder" TEXT NOT NULL,
    "acquiredAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkerLock_pkey" PRIMARY KEY ("name")
);

-- CreateTable
CREATE TABLE "IndexerCursor" (
    "network" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "height" INTEGER NOT NULL,
    "blockHash" CHAR(64) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IndexerCursor_pkey" PRIMARY KEY ("network","scope")
);

-- CreateIndex
CREATE UNIQUE INDEX "Tender_scenario_key" ON "Tender"("scenario");

-- CreateIndex
CREATE UNIQUE INDEX "Tender_deployTx_key" ON "Tender"("deployTx");

-- CreateIndex
CREATE INDEX "ContractAction_blockHeight_idx" ON "ContractAction"("blockHeight");

-- CreateIndex
CREATE UNIQUE INDEX "ContractAction_contract_sequence_key" ON "ContractAction"("contract", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "AuditEvent_contract_sequence_key" ON "AuditEvent"("contract", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "AuditEvent_contract_event_sourceTx_key" ON "AuditEvent"("contract", "event", "sourceTx");

-- CreateIndex
CREATE INDEX "CardanoAnchor_eventKey_idx" ON "CardanoAnchor"("eventKey");

-- CreateIndex
CREATE INDEX "VerificationRun_status_completedAt_idx" ON "VerificationRun"("status", "completedAt");

-- CreateIndex
CREATE INDEX "EventVerification_key_idx" ON "EventVerification"("key");

-- CreateIndex
CREATE INDEX "AnchorCoordination_status_idx" ON "AnchorCoordination"("status");

-- AddForeignKey
ALTER TABLE "ContractAction" ADD CONSTRAINT "ContractAction_contract_fkey" FOREIGN KEY ("contract") REFERENCES "Tender"("contract") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_contract_fkey" FOREIGN KEY ("contract") REFERENCES "Tender"("contract") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardanoAnchor" ADD CONSTRAINT "CardanoAnchor_eventKey_fkey" FOREIGN KEY ("eventKey") REFERENCES "AuditEvent"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventVerification" ADD CONSTRAINT "EventVerification_runId_fkey" FOREIGN KEY ("runId") REFERENCES "VerificationRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventVerification" ADD CONSTRAINT "EventVerification_key_fkey" FOREIGN KEY ("key") REFERENCES "AuditEvent"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Defence in depth (not modelled by Prisma): public identifiers are lowercase 64-hex,
-- positions/heights are non-negative, monetary/fee values are canonical decimal strings.
ALTER TABLE "Tender" ADD CONSTRAINT "Tender_hex_check" CHECK ("contract" ~ '^[0-9a-f]{64}$' AND "deployTx" ~ '^[0-9a-f]{64}$' AND "tenderId" ~ '^[0-9a-f]{64}$' AND "rulesDigest" ~ '^[0-9a-f]{64}$' AND "latestActionTx" ~ '^[0-9a-f]{64}$');
ALTER TABLE "Tender" ADD CONSTRAINT "Tender_range_check" CHECK ("phase" BETWEEN 0 AND 6 AND "nextIndex" BETWEEN 0 AND 16 AND "registryCount" BETWEEN 0 AND 16 AND "deployHeight" >= 0 AND "latestActionHeight" >= "deployHeight" AND "midnightFinalizedHeight" >= "latestActionHeight");
ALTER TABLE "ContractAction" ADD CONSTRAINT "ContractAction_check" CHECK ("tx" ~ '^[0-9a-f]{64}$' AND "blockHash" ~ '^[0-9a-f]{64}$' AND "stateSha256" ~ '^[0-9a-f]{64}$' AND "actionPosition" >= 0 AND "txPosition" >= 0 AND "sequence" >= 0 AND "blockHeight" >= 0);
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_check" CHECK ("key" ~ '^[0-9a-f]{64}$' AND "digest" ~ '^[0-9a-f]{64}$' AND "sourceTx" ~ '^[0-9a-f]{64}$' AND "event" IN ('TENDER_CREATED','BID_COMMITTED','TENDER_CLOSED','TENDER_AWARDED','TENDER_NO_AWARD') AND "sequence" >= 0);
ALTER TABLE "CardanoAnchor" ADD CONSTRAINT "CardanoAnchor_check" CHECK ("txHash" ~ '^[0-9a-f]{64}$' AND "blockHash" ~ '^[0-9a-f]{64}$' AND "feeLovelace" ~ '^(0|[1-9][0-9]*)$' AND "classification" IN ('audit-v1','m01-feasibility','malformed') AND ("classification" = 'audit-v1') = ("eventKey" IS NOT NULL OR "classification" = 'audit-v1'));
ALTER TABLE "EventVerification" ADD CONSTRAINT "EventVerification_check" CHECK ("verdict" IN ('VERIFIED','PENDING_ANCHOR','MISMATCH','UNAVAILABLE','DUPLICATE'));
ALTER TABLE "VerificationRun" ADD CONSTRAINT "VerificationRun_check" CHECK ("status" IN ('COMPLETED','UNAVAILABLE','FAILED') AND "requiredDepth" > 0);
ALTER TABLE "AnchorCoordination" ADD CONSTRAINT "AnchorCoordination_check" CHECK ("key" ~ '^[0-9a-f]{64}$' AND "status" IN ('PENDING','SIGNED','SUBMITTED','INCLUDED','CONFIRMED','EXPIRED','FAILED') AND "version" >= 1 AND position('cborHex' in "attempts"::text) = 0);
