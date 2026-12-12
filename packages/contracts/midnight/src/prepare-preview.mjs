import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile, lstat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WalletSeeds } from '@midnightntwrk/wallet-sdk/hd';
import { createKeystore } from '@midnightntwrk/wallet-sdk/unshielded';

// Fixed Preview-only endpoints. This command never submits a transaction.
const rpc = 'https://rpc.preview.midnight.network';
const indexer = 'https://indexer.preview.midnight.network/api/v4/graphql';
const response = await fetch(rpc, { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'system_chain', params: [] }), signal: AbortSignal.timeout(15000) });
assert.equal((await response.json()).result, 'Midnight Preview');
const query = await fetch(indexer, { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ query: '{ __typename }' }), signal: AbortSignal.timeout(15000) });
assert.equal((await query.json()).data.__typename, 'Query');
console.log('Preview RPC identity and public indexer HTTP verified; no credentials required.');
const root = fileURLToPath(new URL('../../../../', import.meta.url));
const directory = `${root}wallets/m01-preview`;
execFileSync('git', ['check-ignore', '-q', 'wallets/m01-preview/master.seed'], { cwd: root });
// Exclusive directory creation deliberately refuses reuse of any existing wallet.
await mkdir(`${root}wallets`, { recursive: true, mode: 0o700 });
assert.ok(!(await lstat(`${root}wallets`)).isSymbolicLink());
await mkdir(directory, { mode: 0o700 });
const seed = randomBytes(32);
try {
  const seeds = WalletSeeds.fromMasterSeed(seed);
  const keystore = createKeystore({ kind: 'schnorr', secret: seeds.unshielded }, 'preview');
  const address = keystore.getBech32Address().toString();
  assert.ok(address.startsWith('mn_addr_preview1'));
  await writeFile(`${directory}/master.seed`, seed, { mode: 0o600, flag: 'wx' });
  await writeFile(`${directory}/public.json`, JSON.stringify({ network: 'preview', address }, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  console.log(`Disposable Preview unshielded address: ${address}`);
  console.log('Manual prerequisite: open https://midnight-tmnight-preview.nethermind.dev/ and request free tNIGHT for this address after completing its CAPTCHA. Do not share the seed. DUST registration and deployment have not run.');
} finally {
  seed.fill(0);
}
