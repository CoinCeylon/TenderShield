import { useEffect, useState } from 'react'
import { fetchHealth } from '../lib/api'

/** API connectivity indicator (GET /api/health). Reports reachability only, never chain state. */
export function ServiceStatus() {
  const [status, setStatus] = useState<'checking' | 'available' | 'unavailable'>('checking')
  useEffect(() => {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 5000)
    let active = true
    void fetchHealth(controller.signal).then(() => {
      if (active) setStatus('available')
    }).catch(() => {
      if (active) setStatus('unavailable')
    }).finally(() => window.clearTimeout(timeout))
    return () => { active = false; window.clearTimeout(timeout); controller.abort() }
  }, [])
  const tone = status === 'available' ? 'positive' : status === 'unavailable' ? 'critical' : 'neutral'
  const text = status === 'checking' ? 'API: checking…' : status === 'available' ? 'API connected' : 'API unavailable'
  return <span role="status" className={`badge tone-${tone}`} title="Connectivity to the TenderShield read-only API and its database">{text}</span>
}
