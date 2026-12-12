import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { classifyWalletError, connectWallet, discoverWallets, refreshSession, type DiscoveredWallet, type WalletSession } from '../lib/wallet'

interface WalletState {
  wallets: DiscoveredWallet[]
  session: WalletSession | null
  busy: boolean
  error: string | null
  connect: (key: string) => Promise<void>
  /** The connector API has no disconnect call: this forgets the session in this tab. Revoke the site in the wallet to remove its permission. */
  disconnect: () => void
  refresh: () => Promise<void>
  rediscover: () => void
}
const Ctx = createContext<WalletState | null>(null)

export function WalletProvider({ children }: { children: ReactNode }) {
  const [wallets, setWallets] = useState<DiscoveredWallet[]>([])
  const [session, setSession] = useState<WalletSession | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const rediscover = useCallback(() => setWallets(discoverWallets()), [])
  useEffect(() => {
    // Extensions may inject window.midnight shortly after load; re-check once.
    rediscover()
    const t = window.setTimeout(rediscover, 800)
    return () => window.clearTimeout(t)
  }, [rediscover])
  const connect = useCallback(async (key: string) => {
    setError(null); setBusy(true)
    try { setSession(await connectWallet(key)) } catch (err) { setSession(null); setError(classifyWalletError(err).message) } finally { setBusy(false) }
  }, [])
  const disconnect = useCallback(() => { setSession(null); setError(null) }, [])
  const refresh = useCallback(async () => {
    if (!session) return
    try { setSession(await refreshSession(session)) } catch (err) { setError(classifyWalletError(err).message); setSession(s => s && { ...s, status: { status: 'disconnected' } }) }
  }, [session])
  const value = useMemo(() => ({ wallets, session, busy, error, connect, disconnect, refresh, rediscover }), [wallets, session, busy, error, connect, disconnect, refresh, rediscover])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useWallet(): WalletState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useWallet outside WalletProvider')
  return v
}
