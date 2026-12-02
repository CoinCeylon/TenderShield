import { healthResponseSchema } from '@tendershield/shared'

export async function fetchHealth(signal?: AbortSignal) {
  // Only the public API origin is allowed in frontend configuration.
  const origin = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')
  const response = await fetch(`${origin}/api/health`, { signal })
  if (!response.ok) throw new Error('Service unavailable')
  return healthResponseSchema.parse(await response.json()).data
}
