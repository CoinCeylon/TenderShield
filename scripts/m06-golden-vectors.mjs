// Node reference vectors for browser identity/commitment computation (M06).
// Uses the original M02 generated module (packages/contracts/midnight/generated/procurement), not
// the browser copy, and synthetic fixed byte patterns only: no genuine secret, nonce or bid.
//   node scripts/m06-golden-vectors.mjs > apps/web/src/lib/fixtures/procurement-golden-vectors.json
import { pureCircuits } from '../packages/contracts/midnight/generated/procurement/contract/index.js';

const fill = (byte) => new Uint8Array(32).fill(byte);
const hex = (b) => Buffer.from(b).toString('hex');
const pad = (text) => { const b = new Uint8Array(32); b.set(new TextEncoder().encode(text)); return b; };
const seq = (start) => Uint8Array.from({ length: 32 }, (_, i) => (start + i * 7) & 0xff);

const identities = [fill(0x00), fill(0x11), fill(0xff), seq(1), seq(200)].map(secret => ({ secret: hex(secret), identity: hex(pureCircuits.identity(secret)) }));

const base = { address: fill(0x01), tender: fill(0x02), supplier: fill(0x03), amount: 1650000000n, experience: 4n, warranty: 2n, nonce: fill(0x04) };
const cases = [
  { label: 'M02 documented vector', ...base },
  { label: 'other contract address', ...base, address: fill(0x05) },
  { label: 'other tender', ...base, tender: fill(0x06) },
  { label: 'other supplier', ...base, supplier: seq(9) },
  { label: 'amount + 1', ...base, amount: 1650000001n },
  { label: 'maximum Uint64 amount', ...base, amount: (1n << 64n) - 1n },
  { label: 'minimum amount', ...base, amount: 1n },
  { label: 'experience changed', ...base, experience: 5n },
  { label: 'warranty changed', ...base, warranty: 3n },
  { label: 'maximum Uint16 fields', ...base, experience: 65535n, warranty: 65535n },
  { label: 'other nonce', ...base, nonce: seq(77) },
];
const commitments = cases.map(c => {
  const bid = { domain: pad('TenderShield.bid.v2'), version: 2n, network: pad('midnight-preview'), address: c.address, tender: c.tender, supplier: c.supplier, amount: c.amount, experience: c.experience, warranty: c.warranty };
  return { label: c.label, address: hex(c.address), tender: hex(c.tender), supplier: hex(c.supplier), amount: String(c.amount), experience: String(c.experience), warranty: String(c.warranty), nonce: hex(c.nonce), commitment: hex(pureCircuits.encodeCommitment(bid, c.nonce)) };
});
console.log(JSON.stringify({ schema: 'tendershield.procurement-golden-vectors.v1', source: 'Node, packages/contracts/midnight/generated/procurement (compiler 0.36.1, runtime 0.21.0)', synthetic: true, identities, commitments }, null, 2));
