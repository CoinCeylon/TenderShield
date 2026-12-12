import { KoiosProvider } from '@meshsdk/core';
import { assertPreprod } from './anchor.js';
export const endpoint = 'https://preprod.koios.rest/api/v1';
// Replaceable experiment boundary; no production provider commitment or credentials.
export async function connectPreprod() {
  const response = await fetch(`${endpoint}/genesis`, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('Preprod identity request failed');
  const genesis = await response.json() as { networkmagic: string; networkid: string }[];
  assertPreprod('preprod', genesis[0]?.networkmagic ?? '');
  if (genesis[0]?.networkid !== 'Testnet') throw new Error('Unexpected network identity');
  return new KoiosProvider('preprod');
}
