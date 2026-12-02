import { useEffect, useState } from 'react'
import { fetchHealth } from '../lib/api'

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
  return <p role="status" className="service-status">{status === 'checking' ? 'Checking service availability…' : status === 'available' ? 'Service available · Procurement features coming soon' : 'Service unavailable · You can still explore the preview'}</p>
}
