import { readFile, writeFile } from 'node:fs/promises';
import { directory, endpoints, verifyNetwork } from './preview-wallet.mjs';
await verifyNetwork();
const { address } = JSON.parse(await readFile(`${directory}public.json`, 'utf8'));
const ws = new WebSocket(endpoints.ws, 'graphql-transport-ws');
const timer = setTimeout(() => { console.error('Public funding query timed out'); ws.close(); process.exitCode = 2; }, 45000);
const query = `subscription($address: UnshieldedAddress!) { unshieldedTransactions(address: $address) {
 ... on UnshieldedTransaction { transaction { id hash protocolVersion block { hash height timestamp }
 ... on RegularTransaction { identifiers transactionResult { status segments { id success } } } }
 createdUtxos { owner tokenType value outputIndex intentHash ctime registeredForDustGeneration }
 spentUtxos { value intentHash outputIndex } }
 ... on UnshieldedTransactionsProgress { highestTransactionId protocolVersion }
} }`;
ws.onopen = () => ws.send(JSON.stringify({ type: 'connection_init' }));
ws.onmessage = async ({ data }) => {
 const message = JSON.parse(data);
 if (message.type === 'connection_ack') ws.send(JSON.stringify({ id: 'funding', type: 'subscribe', payload: { query, variables: { address } } }));
 if (message.type === 'next') {
  const item = message.payload.data?.unshieldedTransactions;
  if (item?.transaction) {
    console.log(JSON.stringify(item));
    await writeFile(`${directory}funding-public.json`, JSON.stringify(item, null, 2), { mode: 0o600 });
    clearTimeout(timer); ws.close();
  }
 }
 if (message.type === 'error') { console.error('Public funding query rejected:', JSON.stringify(message.payload)); clearTimeout(timer); ws.close(); process.exitCode = 1; }
};
ws.onerror = () => { console.error('Public indexer socket failed'); clearTimeout(timer); process.exitCode = 1; };
