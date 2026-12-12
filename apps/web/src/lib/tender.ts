import type { TenderDetail } from '@tendershield/shared'
import { decodePaddedAscii } from './format'

export type Portal = 'auditor' | 'buyer' | 'supplier'
export const tenderPath = (portal: Portal, contract: string) => `/${portal}/tenders/${contract}`

/** Organisation label from the public registry (zero-padded test identifier), if any. */
export function supplierLabel(registry: TenderDetail['registry'] | undefined, supplier: string): string | null {
  const entry = registry?.find(r => r.identity === supplier)
  return entry ? decodePaddedAscii(entry.organization) ?? null : null
}
