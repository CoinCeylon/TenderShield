// Read-only M01-E evidence recovery. Never opens a wallet or submits a transaction.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import * as lr from '@midnightntwrk/ledger-v9';
import { directory, verifyNetwork } from './preview-wallet.mjs';
import { publicProvider } from './preview-providers.mjs';
const load = async name => JSON.parse(await readFile(`${directory}${name}.json`, 'utf8'));
const journal = await load('security-resume-delayed-submission');
const error = await load('security-resume-delayed-error');
const prepared = await load('security-resume-delayed-prepared');
const tx = lr.Transaction.deserialize('signature', 'proof', 'binding', Buffer.from(journal.transactionHex, 'hex'));
const intents = [...tx.intents].map(([segment, intent]) => ({ segment, ttl: intent.ttl.toISOString(), dustCreation: intent.dustActions?.ctime.toISOString() }));
assert.ok(intents.every(i => Date.parse(i.ttl) > Date.parse(error.observedAt)));
await verifyNetwork();
const pd = publicProvider();
try {
  const { address } = await load('security-address');
  const current = await pd.queryContractState(address);
  assert.ok(current);
  const state = current.contractState.deserialize({ v9: lr.ContractState });
  const authority = state.maintenanceAuthority;
  assert.equal(authority.committee.length, 0); assert.equal(authority.threshold, 1); assert.equal(authority.counter, 3n);
  const keys = {};
  for (const name of ['buyerOnly', 'submit', 'reveal', 'finalize']) {
    const expected = await readFile(new URL(`../generated/security/keys/${name}.verifier`, import.meta.url));
    assert.deepEqual(Buffer.from(state.operation(name).verifierKey), expected);
    keys[name] = { matchesCompiled: true, bytes: expected.length };
  }
  const result = { checkedAt: new Date().toISOString(), delayed: { ...prepared, ...error, intents,
    acknowledged: journal.submitted, identifiers: journal.identifiers,
    limitation: 'Journal proves submission path was invoked, not node receipt or rejection reason. No resubmission.' },
  maintenance: { address, committeeSize: authority.committee.length, threshold: authority.threshold, counter: String(authority.counter), keys,
    limitation: 'Current indexer state observation; canonical revocation transaction independently checked by security-confirm.' } };
  await writeFile('tmp/m01-security/closure.json', JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally { await pd.dispose(); }
