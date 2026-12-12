// Public, read-only API contracts (M04). Every object is a strict allowlist of publicly
// observable or publicly derived fields. Monetary values and chain heights are canonical
// decimal strings or safe integers; no floating point. Private bid material (identity
// secrets, nonces, unrevealed amounts, exact eligibility claims, witnesses, signed
// transactions, wallet data) has no representation here and is rejected by strict parsing.
// Midnight is authoritative; these are index/observation views, never decisions.
import { z } from 'zod'

export const hex64Schema = z.string().regex(/^[0-9a-f]{64}$/, 'expected lowercase 64-hex')
export const decimalSchema = z.string().regex(/^(0|[1-9][0-9]{0,29})$/, 'expected canonical decimal string')
export const centsSchema = decimalSchema
const isoTime = z.iso.datetime()
const height = z.number().int().nonnegative()

/** Where a value came from: recorded demonstration evidence (created earlier, labelled), a live chain read, or a verified cache. */
export const evidenceClassSchema = z.enum(['RECORDED_DEMONSTRATION', 'LIVE'])
export const observationKindSchema = z.enum(['RECORDED', 'LIVE', 'CACHED'])
export const observationSchema = z.strictObject({
  kind: observationKindSchema,
  observedAt: isoTime,
  /** Midnight source mode used for the observation. */
  sourceMode: z.enum(['recorded', 'fresh', 'verified-cache', 'incremental']),
})
export type Observation = z.infer<typeof observationSchema>

export const providerStatusSchema = z.enum(['AVAILABLE', 'UNAVAILABLE', 'UNKNOWN'])
export const providerAvailabilitySchema = z.strictObject({
  provider: z.enum(['midnight-indexer', 'midnight-node', 'cardano-koios']),
  status: providerStatusSchema,
  checkedAt: isoTime.nullable(),
  /** Sanitised reason; providers rarely state why they refuse (e.g. HTTP 403 is not assumed to be rate limiting). */
  detail: z.string().max(200).nullable(),
})
export type ProviderAvailability = z.infer<typeof providerAvailabilitySchema>

/**
 * FRESH: last completed run was a live (or verified-cache) chain observation within staleAfterSeconds.
 * RECORDED: last completed run is recorded evidence imported from a snapshot — never presented as live.
 * STALE: live results older than staleAfterSeconds. UNAVAILABLE: the most recent attempt failed (earlier
 * results remain, with their own timestamps). NEVER_VERIFIED: no completed run.
 */
export const freshnessStatusSchema = z.enum(['FRESH', 'RECORDED', 'STALE', 'UNAVAILABLE', 'NEVER_VERIFIED'])
export const sourceFreshnessSchema = z.strictObject({
  status: freshnessStatusSchema,
  /** Last completed verification (recorded or live); its results remain shown with this timestamp. */
  lastSuccessfulAt: isoTime.nullable(),
  lastSuccessfulKind: observationKindSchema.nullable(),
  lastAttemptAt: isoTime.nullable(),
  lastAttemptStatus: z.enum(['COMPLETED', 'UNAVAILABLE', 'FAILED']).nullable(),
  staleAfterSeconds: z.number().int().positive(),
  midnightFinalizedHeight: height.nullable(),
  cardanoTipHeight: height.nullable(),
})
export type SourceFreshness = z.infer<typeof sourceFreshnessSchema>

export const lifecycleNameSchema = z.enum(['DRAFT', 'OPEN', 'REVEAL', 'EVALUATED', 'AWARDED', 'NO_AWARD', 'CANCELLED'])
export const recordedLifecycleSchema = z.strictObject({
  phase: lifecycleNameSchema,
  phaseCode: z.number().int().min(0).max(6),
  /** Number of accepted commitments (next submission index). */
  acceptedBids: z.number().int().min(0).max(16),
  latestActionTx: hex64Schema,
  latestActionHeight: height,
})

export const procurementRulesSchema = z.strictObject({
  tender: hex64Schema,
  buyer: hex64Schema,
  budgetCents: centsSchema,
  submissionEnd: decimalSchema,
  revealEnd: decimalSchema,
  minExperience: decimalSchema,
  minWarranty: decimalSchema,
  rulesDigest: hex64Schema,
})
export type ProcurementRules = z.infer<typeof procurementRulesSchema>

/** Public registry entry: identity, organisation, approved ceilings and test attestation are public at publication (M02 contract). */
export const registryEntrySchema = z.strictObject({
  identity: hex64Schema,
  organization: hex64Schema,
  experienceCeiling: decimalSchema,
  warrantyCeiling: decimalSchema,
  attestation: hex64Schema,
})
export const acceptedCommitmentSchema = z.strictObject({
  index: z.number().int().min(0).max(15),
  supplier: hex64Schema,
  commitment: hex64Schema,
})
/** A bid slot. Unrevealed slots carry no amount (null), never a private value. */
export const publicBidSlotSchema = acceptedCommitmentSchema.extend({
  revealed: z.boolean(),
  amountCents: centsSchema.nullable(),
}).strict().refine(s => s.revealed ? s.amountCents !== null && s.amountCents !== '0' : s.amountCents === null, 'unrevealed slots must not carry an amount')
export type PublicBidSlot = z.infer<typeof publicBidSlotSchema>
export const revealedBidSchema = z.strictObject({ index: z.number().int().min(0).max(15), supplier: hex64Schema, amountCents: centsSchema })

export const outcomeSchema = z.discriminatedUnion('present', [
  z.strictObject({ present: z.literal(true), supplier: hex64Schema, index: z.number().int().min(0).max(15), amountCents: centsSchema }),
  z.strictObject({ present: z.literal(false) }),
])
export type PublicOutcome = z.infer<typeof outcomeSchema>
/** Contract-computed outcome as recorded on Midnight (authoritative), or not yet evaluated. */
export const contractOutcomeSchema = z.strictObject({ evaluated: z.boolean(), outcome: outcomeSchema.nullable() })
/** Client-reproducible reference evaluation over public revealed slots; informational, never authoritative. */
export const referenceEvaluationSchema = z.strictObject({
  evaluator: z.literal('TenderShield.evaluateReference (bigint, lowest revealed amount, earliest index)'),
  outcome: outcomeSchema,
  agreesWithContract: z.boolean().nullable(),
})

export const midnightTxEvidenceSchema = z.strictObject({
  network: z.literal('midnight-preview'),
  tx: hex64Schema,
  actionPosition: z.number().int().nonnegative(),
  txPosition: z.number().int().nonnegative(),
  blockHeight: height,
  blockHash: hex64Schema,
  operation: z.enum(['ContractDeploy', 'ContractUpdate', 'publish', 'submit', 'reveal', 'advance', 'evaluate', 'award', 'noAward', 'cancel']),
  sequence: z.number().int().nonnegative(),
  stateSha256: hex64Schema,
})
export type MidnightTxEvidence = z.infer<typeof midnightTxEvidenceSchema>

export const auditEventNameSchema = z.enum(['TENDER_CREATED', 'BID_COMMITTED', 'TENDER_CLOSED', 'TENDER_AWARDED', 'TENDER_NO_AWARD'])
export const verificationVerdictSchema = z.enum(['VERIFIED', 'PENDING_ANCHOR', 'MISMATCH', 'UNAVAILABLE', 'DUPLICATE'])
export type VerificationVerdict = z.infer<typeof verificationVerdictSchema>

export const cardanoAnchorEvidenceSchema = z.strictObject({
  network: z.literal('cardano-preprod'),
  tx: hex64Schema,
  blockHeight: height,
  blockHash: hex64Schema,
  feeLovelace: decimalSchema,
  label: z.literal(65536),
  metadata: z.record(z.string(), z.union([z.string().max(64), z.number().int()])),
  /** Depth observed through the provider at observedAt; not absolute finality. */
  observedDepth: height.nullable(),
  observedAt: isoTime,
  /** Public Preprod explorer page for the transaction. */
  explorerUrl: z.string().url(),
})
export type CardanoAnchorEvidence = z.infer<typeof cardanoAnchorEvidenceSchema>

const jsonValue: z.ZodType<unknown> = z.lazy(() => z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(jsonValue), z.record(z.string(), jsonValue)]))
export const auditEventSchema = z.strictObject({
  key: hex64Schema,
  sequence: z.number().int().nonnegative(),
  event: auditEventNameSchema,
  schema: z.literal('TenderShield.audit.v1'),
  digest: hex64Schema,
  /** Canonical TenderShield.audit.v1 payload (public fields only; every scalar a string). */
  payload: z.record(z.string(), jsonValue),
  midnight: midnightTxEvidenceSchema,
})
export type PublicAuditEvent = z.infer<typeof auditEventSchema>

export const eventVerificationSchema = z.strictObject({
  key: hex64Schema,
  event: auditEventNameSchema,
  sequence: z.number().int().nonnegative(),
  verdict: verificationVerdictSchema,
  detail: z.string().max(300),
  expectedDigest: hex64Schema,
  anchors: z.array(cardanoAnchorEvidenceSchema).max(8),
  requiredDepth: z.number().int().positive(),
  /**
   * When `covered` is true: the completed run that produced this verdict (kind, completion time). When false:
   * the tender's index observation (when the event was read into the index), never a verification time.
   */
  observation: observationSchema,
  /**
   * True only when the latest completed verification run holds a result for this specific event. False when
   * no completed run exists or that run has no result for the event (for example, the event was indexed after
   * it); the verdict is then a placeholder (UNAVAILABLE) and must be shown as "not yet verified", not as a
   * failed check. Optional for compatibility with responses captured before the field existed (2026-12-11).
   */
  covered: z.boolean().optional(),
})
export type EventVerification = z.infer<typeof eventVerificationSchema>

export const coordinationStatusSchema = z.strictObject({
  status: z.enum(['PENDING', 'SIGNED', 'SUBMITTED', 'INCLUDED', 'CONFIRMED', 'EXPIRED', 'FAILED', 'NONE']),
  attempts: z.number().int().nonnegative(),
  anchorTx: hex64Schema.nullable(),
  updatedAt: isoTime.nullable(),
})

export const tenderSummarySchema = z.strictObject({
  contract: hex64Schema,
  scenario: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
  label: z.string().max(120),
  evidenceClass: evidenceClassSchema,
  lifecycle: recordedLifecycleSchema,
  outcome: contractOutcomeSchema,
  audit: z.strictObject({
    events: z.number().int().nonnegative(),
    counts: z.record(verificationVerdictSchema, z.number().int().nonnegative()),
    freshness: sourceFreshnessSchema,
  }),
  observation: observationSchema,
})
export type TenderSummary = z.infer<typeof tenderSummarySchema>

export const tenderDetailSchema = tenderSummarySchema.extend({
  deployTx: hex64Schema,
  rules: procurementRulesSchema,
  registry: z.array(registryEntrySchema).max(16),
  slots: z.array(publicBidSlotSchema).max(16),
  revealedBids: z.array(revealedBidSchema).max(16),
  reference: referenceEvaluationSchema,
  midnightFinalizedHeight: height,
  actions: z.array(midnightTxEvidenceSchema).max(64),
}).strict()
export type TenderDetail = z.infer<typeof tenderDetailSchema>

export const pageSchema = z.strictObject({ limit: z.number().int().min(1).max(100), offset: z.number().int().min(0), total: z.number().int().nonnegative() })
export const tenderListSchema = z.strictObject({ items: z.array(tenderSummarySchema), page: pageSchema })
export const tenderEventsSchema = z.strictObject({ contract: hex64Schema, evidenceClass: evidenceClassSchema, items: z.array(auditEventSchema), page: pageSchema, chainComplete: z.boolean() })
export const tenderVerificationSchema = z.strictObject({
  contract: hex64Schema,
  evidenceClass: evidenceClassSchema,
  freshness: sourceFreshnessSchema,
  items: z.array(eventVerificationSchema),
  page: pageSchema,
  coordination: z.record(hex64Schema, coordinationStatusSchema),
})
export const auditSummarySchema = z.strictObject({
  tenders: z.strictObject({ total: z.number().int().nonnegative(), byEvidenceClass: z.record(evidenceClassSchema, z.number().int().nonnegative()), byPhase: z.record(lifecycleNameSchema, z.number().int().nonnegative()) }),
  events: z.strictObject({ total: z.number().int().nonnegative(), byType: z.record(auditEventNameSchema, z.number().int().nonnegative()) }),
  verification: z.strictObject({ counts: z.record(verificationVerdictSchema, z.number().int().nonnegative()), requiredDepth: z.number().int().positive(), outcomesAgree: z.boolean().nullable() }),
  anchors: z.strictObject({ total: z.number().int().nonnegative(), unexpected: z.array(hex64Schema), malformed: z.array(hex64Schema), m01Feasibility: z.array(hex64Schema), anchoringAddress: z.string().regex(/^addr_test1[0-9a-z]{50,120}$/).nullable() }),
  freshness: sourceFreshnessSchema,
  providers: z.array(providerAvailabilitySchema),
  trust: z.strictObject({ authoritative: z.literal('midnight-preview'), cardano: z.literal('evidence-digest-anchors-not-proof-verification'), depthIsFinality: z.literal(false), exceptions: z.array(z.enum(['EX-01', 'EX-02'])) }),
})
export type AuditSummary = z.infer<typeof auditSummarySchema>

/** Request field names that must never reach the API (private bid / witness material). */
export const FORBIDDEN_INPUT_NAMES = /secret|nonce|witness|seed|mnemonic|private|opening|experience|warranty|amount|signed|cbor|password|key/i
export const contractParamSchema = hex64Schema
export const paginationQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
})
