import { useEffect, useState } from 'react'
import { discoverWallets, EXPECTED_NETWORK_ID, TRANSACTION_BUILDER_VALIDATED, walletCapability, type ConnectedApiLike, type DiscoveredWallet } from '../lib/wallet'
import { txStageLabel, type TxStage } from '../lib/transaction'
import { Badge, Callout, PageHeader } from '../components/ui'

type Connection = { status: 'connected'; networkId: string } | { status: 'disconnected' } | null

export function WalletPage() {
  const [wallets, setWallets] = useState<DiscoveredWallet[]>([])
  const [connection, setConnection] = useState<Connection>(null)
  const [proving, setProving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    // Extensions may inject window.midnight shortly after load; re-check once.
    setWallets(discoverWallets())
    const t = window.setTimeout(() => setWallets(discoverWallets()), 800)
    return () => window.clearTimeout(t)
  }, [])
  const view = walletCapability({ wallets, connection, provingProviderExposed: proving, transactionBuilderValidated: TRANSACTION_BUILDER_VALIDATED })
  const connect = async (key: string) => {
    setError(null); setBusy(true)
    try {
      const initial = (window as unknown as { midnight?: Record<string, { connect: (n: string) => Promise<ConnectedApiLike> }> }).midnight?.[key]
      if (!initial) throw new Error('The wallet is no longer available.')
      const api = await initial.connect(EXPECTED_NETWORK_ID)
      const status = typeof api.getConnectionStatus === 'function' ? await api.getConnectionStatus() : null
      setConnection(status ?? { status: 'disconnected' })
      setProving(typeof api.getProvingProvider === 'function')
    } catch (err) {
      const e = err as { type?: unknown; code?: unknown; reason?: unknown }
      setError(e?.type === 'DAppConnectorAPIError' ? `Wallet refused or failed (${String(e.code)}): ${String(e.reason).slice(0, 200)}` : 'The wallet did not connect.')
      setConnection({ status: 'disconnected' })
    } finally { setBusy(false) }
  }
  const stages: TxStage[] = ['preparing', 'proving', 'awaiting-approval', 'submitted', 'pending-finalization', 'finalized', 'failed']
  const tone = view.state === 'ready' ? 'positive' : view.state === 'wallet-unavailable' || view.state === 'disconnected' ? 'neutral' : view.state === 'connected' ? 'info' : 'critical'
  return <>
    <PageHeader eyebrow="Wallet" title="Midnight wallet compatibility" lede="Detects a Midnight DApp connector in this browser and reports what is and is not supported. Connecting never authorizes a procurement action." crumbs={[{ label: 'Overview', to: '/' }, { label: 'Wallet' }]} />
    <div className="split">
      <div className="stack">
        <section className="panel" aria-labelledby="cap-h">
          <div className="panel-head"><h2 id="cap-h">Capability</h2><Badge tone={tone}>{view.label}</Badge></div>
          <div className="panel-body stack">
            <p>{view.detail}</p>
            {view.blockers.length > 0 && <div><p className="small"><strong>Before transactions can be prepared:</strong></p><ul className="small" style={{ margin: '4px 0 0', paddingLeft: 18 }}>{view.blockers.map(b => <li key={b}>{b}</li>)}</ul></div>}
            {error && <p className="error small" role="alert">{error}</p>}
          </div>
        </section>
        <section className="panel" aria-labelledby="det-h">
          <div className="panel-head"><h2 id="det-h">Detected connectors</h2></div>
          {wallets.length === 0 ? <div className="state"><h3>No Midnight wallet detected</h3><p>window.midnight is not present. Install a Midnight-compatible wallet extension (DApp connector API 4.x), then reload.</p></div> :
            <div className="table-wrap"><table className="data responsive"><caption className="sr-only">Detected DApp connectors</caption><thead><tr><th scope="col">Wallet</th><th scope="col">Connector API</th><th scope="col">Support</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
              <tbody>{wallets.map(w => <tr key={w.key}><td data-label="Wallet"><span className="cell-title">{w.name}</span><div className="cell-sub">{w.rdns}</div></td><td data-label="Connector API">{w.apiVersion || 'unknown'}</td><td data-label="Support">{w.supported ? <Badge tone="positive">Supported version</Badge> : <Badge tone="critical">{w.reason}</Badge>}</td>
                <td data-label="Action"><button type="button" className="btn small" disabled={!w.supported || busy} onClick={() => void connect(w.key)}>{busy ? 'Waiting for wallet…' : 'Connect (read-only)'}</button></td></tr>)}</tbody></table></div>}
        </section>
        <section className="panel" aria-labelledby="tx-h">
          <div className="panel-head"><div><h2 id="tx-h">Transaction progress model</h2><p>How wallet-backed actions will report progress once enabled. A submission response is never shown as final.</p></div><Badge tone="neutral">Not active</Badge></div>
          <ol className="stepper" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', padding: 18, rowGap: 12 }}>{stages.map(s => <li key={s}><div className="bar" /><strong>{txStageLabel[s]}</strong></li>)}</ol>
        </section>
      </div>
      <aside className="stack">
        <Callout kind="trust" title="Compatibility findings (M05).">Midnight.js 5.0.1's DApp connector proof provider depends on connector API 4.1.0, which defines <code>window.midnight</code> discovery, <code>connect(networkId)</code>, <code>getConnectionStatus()</code>, <code>getConfiguration()</code> and <code>getProvingProvider()</code>. A real wallet was not available in this environment, so connection, network reporting and proving are unverified here.</Callout>
        <Callout kind="warning" title="Why writes stay disabled.">Preparing procurement transactions needs the compiled contract circuits and keys, the v2 commitment encoding and the client publication gate running in the browser. These are validated only in Node (M02). New Preview transactions also need separate authorization. There is no simulated fallback.</Callout>
        <Callout kind="recorded" title="Authorization is separate.">Buyer and supplier rights come from application secrets proved in-circuit. A connected wallet pays fees and balances transactions; it does not identify you as a buyer or supplier.</Callout>
      </aside>
    </div>
  </>
}
