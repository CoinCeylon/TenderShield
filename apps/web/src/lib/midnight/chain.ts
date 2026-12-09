// Read-only Midnight Preview access for the browser: public indexer GraphQL (v4) and node JSON-RPC.
// Both public endpoints answer CORS for any origin (verified 2026-12-08). Queries are the ones the
// M02/M03 Node verifiers use (publication.mjs, audit-source.mjs). Nothing here signs or submits.

export interface ChainEndpoints { indexer: string; rpc: string }
export const PREVIEW_ENDPOINTS: ChainEndpoints = {
  indexer: (import.meta.env?.VITE_MIDNIGHT_INDEXER as string | undefined) ?? 'https://indexer.preview.midnight.network/api/v4/graphql',
  rpc: (import.meta.env?.VITE_MIDNIGHT_RPC as string | undefined) ?? 'https://rpc.preview.midnight.network',
}
export const PREVIEW_CHAIN_NAME = 'Midnight Preview'

export class ProviderUnavailableError extends Error { override name = 'ProviderUnavailableError' }
export class ChainDataError extends Error { override name = 'ChainDataError' }

export type ActionKind = 'ContractDeploy' | 'ContractCall' | 'ContractUpdate'
export interface ChainAction { address: string; kind: ActionKind; entryPoint: string | null; state: string }
export interface ChainTransaction { hash: string; raw: string; height: number; blockHash: string; status: string | null; actions: ChainAction[] }
export interface LatestContractState { state: string; kind: ActionKind; txHash: string; height: number; ledgerParameters: string; protocolVersion: number; tipHeight: number }

export interface ChainClient {
  systemChain(): Promise<string>
  finalizedHeight(): Promise<number>
  canonicalHash(height: number): Promise<string>
  transaction(hash: string): Promise<ChainTransaction | null>
  latest(address: string): Promise<LatestContractState | null>
}

const HEX = /^[0-9a-f]*$/
const HEX64 = /^[0-9a-f]{64}$/
const KINDS = new Set(['ContractDeploy', 'ContractCall', 'ContractUpdate'])
const ACTION_FIELDS = '__typename address state ... on ContractCall { entryPoint }'

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export function createChainClient(options: { endpoints?: ChainEndpoints; fetchImpl?: FetchLike; timeoutMs?: number } = {}): ChainClient {
  const endpoints = options.endpoints ?? PREVIEW_ENDPOINTS
  const fetchImpl: FetchLike = options.fetchImpl ?? ((i, init) => globalThis.fetch(i, init))
  const timeoutMs = options.timeoutMs ?? 20000

  const post = async (url: string, body: unknown): Promise<unknown> => {
    let response: Response
    try {
      response = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'omit', signal: AbortSignal.timeout(timeoutMs) })
    } catch { throw new ProviderUnavailableError(`${new URL(url).host} is not reachable.`) }
    if (response.status === 403 || response.status === 429 || response.status >= 500) throw new ProviderUnavailableError(`${new URL(url).host} answered HTTP ${response.status}.`)
    if (!response.ok) throw new ChainDataError(`${new URL(url).host} answered HTTP ${response.status}.`)
    try { return await response.json() } catch { throw new ChainDataError('Provider returned malformed JSON.') }
  }
  const rpc = async (method: string, params: unknown[] = []) => {
    const body = await post(endpoints.rpc, { jsonrpc: '2.0', id: 1, method, params }) as { result?: unknown; error?: unknown }
    if (body.error !== undefined || body.result === undefined) throw new ChainDataError(`Node RPC ${method} returned an error.`)
    return body.result
  }
  const gql = async <T>(query: string, variables: Record<string, unknown>): Promise<T> => {
    const body = await post(endpoints.indexer, { query, variables }) as { data?: T; errors?: unknown }
    if (body.errors !== undefined || body.data === undefined) throw new ChainDataError('Indexer query returned an error.')
    return body.data
  }
  const strip = (h: unknown) => { const s = String(h).replace(/^0x/, '').toLowerCase(); if (!HEX64.test(s)) throw new ChainDataError('Malformed block hash.'); return s }
  const action = (a: { __typename?: unknown; address?: unknown; state?: unknown; entryPoint?: unknown }): ChainAction => {
    if (!KINDS.has(String(a.__typename)) || typeof a.address !== 'string' || !HEX64.test(a.address) || typeof a.state !== 'string' || !HEX.test(a.state)) throw new ChainDataError('Malformed contract action.')
    return { address: a.address, kind: a.__typename as ActionKind, entryPoint: typeof a.entryPoint === 'string' ? a.entryPoint : null, state: a.state }
  }

  return {
    systemChain: async () => String(await rpc('system_chain')),
    async finalizedHeight() {
      const head = await rpc('chain_getFinalizedHead')
      const header = await rpc('chain_getHeader', [head]) as { number?: unknown }
      const n = Number(BigInt(String(header.number)))
      if (!Number.isSafeInteger(n) || n < 0) throw new ChainDataError('Malformed finalized header.')
      return n
    },
    canonicalHash: async height => strip(await rpc('chain_getBlockHash', [height])),
    async transaction(hash) {
      if (!HEX64.test(hash)) throw new ChainDataError('Malformed transaction hash.')
      const d = await gql<{ transactions: { hash: string; raw: string; block: { height: number; hash: string }; contractActions: unknown[]; transactionResult?: { status: string } }[] }>(
        `query($h:HexEncoded!){transactions(offset:{hash:$h}){hash raw block{height hash} contractActions{${ACTION_FIELDS}} ... on RegularTransaction{transactionResult{status}}}}`, { h: hash })
      if (d.transactions.length === 0) return null
      if (d.transactions.length !== 1) throw new ChainDataError('The indexer returned several transactions for one hash.')
      const t = d.transactions[0]!
      if (t.hash !== hash || typeof t.raw !== 'string' || !HEX.test(t.raw)) throw new ChainDataError('Indexer transaction does not match the requested hash.')
      return { hash: t.hash, raw: t.raw, height: t.block.height, blockHash: strip(t.block.hash), status: t.transactionResult?.status ?? null, actions: (t.contractActions as never[]).map(action) }
    },
    async latest(address) {
      if (!HEX64.test(address)) throw new ChainDataError('Malformed contract address.')
      const d = await gql<{ block: { height: number; protocolVersion: number; ledgerParameters: string }; contractAction: null | { __typename: string; state: string; transaction: { hash: string; block: { height: number } } } }>(
        'query($a:HexEncoded!){block{height protocolVersion ledgerParameters} contractAction(address:$a){__typename state transaction{hash block{height}}}}', { a: address })
      if (!d.contractAction) return null
      const a = action({ ...d.contractAction, address })
      if (typeof d.block.ledgerParameters !== 'string' || !HEX.test(d.block.ledgerParameters)) throw new ChainDataError('Malformed ledger parameters.')
      return { state: a.state, kind: a.kind, txHash: d.contractAction.transaction.hash, height: d.contractAction.transaction.block.height, ledgerParameters: d.block.ledgerParameters, protocolVersion: d.block.protocolVersion, tipHeight: d.block.height }
    },
  }
}
