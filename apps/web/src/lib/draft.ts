// Local tender draft validation. A draft is public configuration prepared in the browser; saving
// it deploys nothing. Fields map to the M02 constructor configuration where marked "contract".
import { encodePaddedText, parseLkrInput, parseYears } from './format'

export interface RegistryInput { identity: string; organization: string; experienceCeiling: string; warrantyCeiling: string; attestation: string }
export interface DraftInput {
  title: string
  description: string
  budget: string
  /** Unix seconds as decimal text (converted from the date inputs by the form). */
  submissionEnd: string
  revealEnd: string
  minExperience: string
  minWarranty: string
  registry: RegistryInput[]
}

export interface ContractConfig {
  budgetCents: string
  submissionEnd: string
  revealEnd: string
  minExperience: string
  minWarranty: string
  registry: { identity: string; organization: string; experienceCeiling: string; warrantyCeiling: string; attestation: string }[]
}

export type DraftErrors = Record<string, string>
export const MAX_REGISTRY = 16
/** UI margin so proving and inclusion can finish before the submission deadline; not a contract rule. */
export const MIN_LEAD_SECONDS = 15 * 60

export function emptyRegistryEntry(): RegistryInput { return { identity: '', organization: '', experienceCeiling: '', warrantyCeiling: '', attestation: '' } }

export function validateDraft(input: DraftInput, nowSeconds: number): { errors: DraftErrors; config: ContractConfig | null } {
  const errors: DraftErrors = {}
  if (input.title.trim().length === 0) errors.title = 'Give the draft a descriptive title.'
  else if (input.title.trim().length > 120) errors.title = 'At most 120 characters.'
  if (input.description.length > 2000) errors.description = 'At most 2,000 characters.'
  const budget = parseLkrInput(input.budget)
  if (!budget.ok) errors.budget = budget.error
  const S = /^\d{1,12}$/.test(input.submissionEnd) ? Number(input.submissionEnd) : NaN
  const R = /^\d{1,12}$/.test(input.revealEnd) ? Number(input.revealEnd) : NaN
  if (Number.isNaN(S)) errors.submissionEnd = 'Choose a submission deadline.'
  else if (S < nowSeconds + MIN_LEAD_SECONDS) errors.submissionEnd = 'Allow at least 15 minutes from now for publication, proving and inclusion.'
  if (Number.isNaN(R)) errors.revealEnd = 'Choose a reveal deadline.'
  else if (!Number.isNaN(S) && R <= S) errors.revealEnd = 'The reveal deadline must be after the submission deadline.'
  const minExp = parseYears(input.minExperience)
  if (!minExp.ok) errors.minExperience = minExp.error
  const minWar = parseYears(input.minWarranty)
  if (!minWar.ok) errors.minWarranty = minWar.error
  if (input.registry.length > MAX_REGISTRY) errors.registry = `At most ${MAX_REGISTRY} approved suppliers.`
  if (input.registry.length === 0) errors.registry = 'Approve at least one supplier; an empty registry can receive no bids.'
  const identities = new Set<string>(), orgs = new Set<string>()
  const registry: ContractConfig['registry'] = []
  input.registry.forEach((entry, i) => {
    const p = `registry.${i}.`
    const identity = entry.identity.trim().toLowerCase()
    if (!/^[0-9a-f]{64}$/.test(identity)) errors[`${p}identity`] = 'Supplier identity is 64 hexadecimal characters (from enrollment).'
    else if (identities.has(identity)) errors[`${p}identity`] = 'Duplicate supplier identity.'
    identities.add(identity)
    const org = encodePaddedText(entry.organization.trim())
    if (!org.ok) errors[`${p}organization`] = org.error
    else if (orgs.has(org.hex)) errors[`${p}organization`] = 'Duplicate organisation identifier.'
    if (org.ok) orgs.add(org.hex)
    const exp = parseYears(entry.experienceCeiling)
    if (!exp.ok) errors[`${p}experienceCeiling`] = exp.error
    else if (minExp.ok && exp.value < minExp.value) errors[`${p}experienceCeiling`] = 'Below the minimum experience: this supplier could never be eligible.'
    const war = parseYears(entry.warrantyCeiling)
    if (!war.ok) errors[`${p}warrantyCeiling`] = war.error
    else if (minWar.ok && war.value < minWar.value) errors[`${p}warrantyCeiling`] = 'Below the minimum warranty: this supplier could never be eligible.'
    const att = encodePaddedText(entry.attestation.trim())
    if (!att.ok) errors[`${p}attestation`] = att.error
    if (org.ok && exp.ok && war.ok && att.ok) registry.push({ identity, organization: org.hex, experienceCeiling: exp.value.toString(), warrantyCeiling: war.value.toString(), attestation: att.hex })
  })
  if (Object.keys(errors).length > 0 || !budget.ok || !minExp.ok || !minWar.ok) return { errors, config: null }
  return { errors, config: { budgetCents: budget.cents.toString(), submissionEnd: String(S), revealEnd: String(R), minExperience: minExp.value.toString(), minWarranty: minWar.value.toString(), registry } }
}

/** Local draft store (public configuration only; never secrets). */
const DRAFTS_KEY = 'tendershield.buyer-drafts.v1'
export interface SavedDraft { id: string; savedAt: string; input: DraftInput }
const isText = (x: unknown): x is string => typeof x === 'string' && x.length <= 4000
function isDraft(x: unknown): x is SavedDraft {
  if (typeof x !== 'object' || x === null) return false
  const d = x as Partial<SavedDraft>
  const i = d.input as Partial<DraftInput> | undefined
  return isText(d.id) && isText(d.savedAt) && typeof i === 'object' && i !== null
    && (['title', 'description', 'budget', 'submissionEnd', 'revealEnd', 'minExperience', 'minWarranty'] as const).every(k => isText(i[k]))
    && Array.isArray(i.registry) && i.registry.length <= 64
    && i.registry.every(r => typeof r === 'object' && r !== null && (['identity', 'organization', 'experienceCeiling', 'warrantyCeiling', 'attestation'] as const).every(k => isText((r as unknown as Record<string, unknown>)[k])))
}
/** Loads saved drafts, dropping any entry that is not a well-formed public draft (never throws). */
export function loadDrafts(storage: Pick<Storage, 'getItem'> = localStorage): SavedDraft[] {
  try { const v = JSON.parse(storage.getItem(DRAFTS_KEY) ?? '[]') as unknown; return Array.isArray(v) ? v.filter(isDraft) : [] } catch { return [] }
}
export function saveDrafts(drafts: SavedDraft[], storage: Pick<Storage, 'setItem'> = localStorage) {
  storage.setItem(DRAFTS_KEY, JSON.stringify(drafts))
}
