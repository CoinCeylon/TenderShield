import { z } from 'zod'

export const APP_VERSION = '0.1.0'
export const tenderLifecycleSchema = z.enum(['DRAFT', 'OPEN', 'REVEAL', 'EVALUATED', 'AWARDED', 'CANCELLED', 'NO_AWARD'])
export type TenderLifecycle = z.infer<typeof tenderLifecycleSchema>
export const userRoleSchema = z.enum(['BUYER', 'SUPPLIER', 'AUDITOR'])
export type UserRole = z.infer<typeof userRoleSchema>
// JSON-safe canonical nonnegative integer, denominated in the currency's minor units.
// This is a serialization foundation, not an implemented bid or eligibility rule.
export const monetaryAmountSchema = z.string().regex(/^(0|[1-9][0-9]{0,29})$/)
export const publicTenderMetadataSchema = z.strictObject({
  id: z.uuid(), title: z.string().trim().min(1).max(200), lifecycle: tenderLifecycleSchema,
})
export type PublicTenderMetadata = z.infer<typeof publicTenderMetadataSchema>
export type ApiResponse<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string }; requestId: string }
export const healthDataSchema = z.strictObject({ status: z.literal('ok'), service: z.literal('tendershield-api'), database: z.literal('connected') })
export const healthResponseSchema = z.strictObject({ ok: z.literal(true), data: healthDataSchema })
export type HealthData = z.infer<typeof healthDataSchema>
export interface VersionData { version: string; service: 'tendershield-api' }
export { evaluateReference, parseLkrCents, MAX_SUPPLIERS, MAX_AMOUNT, newApplicationSecret, newPrivateBid } from './procurement.ts'
export type { RevealedSlot, ReferenceOutcome, PrivateBidV2, PrivateBidContext, EncryptedBidStore } from './procurement.ts'
export * from './public-api.ts'
