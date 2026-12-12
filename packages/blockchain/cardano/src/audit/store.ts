// Minimal durable M03 coordination state: one JSON record per idempotency key, created
// exclusively (uniqueness) and replaced atomically with fsync. Not the M04 database.
import assert from 'node:assert/strict';
import { mkdir, open, readFile, readdir, rename, unlink, lstat } from 'node:fs/promises';
import type { AuditEvent } from './schema.js';
import type { AuditMetadata } from './metadata.js';

export type AnchorStatus = 'PENDING' | 'SIGNED' | 'SUBMITTED' | 'INCLUDED' | 'CONFIRMED' | 'EXPIRED' | 'FAILED';
export interface Input { txHash: string; index: number }
export interface Attempt {
  n: number; txHash: string; cborHex: string; ttlSlot: number; inputs: Input[]; fee: string; size: number;
  state: 'signed' | 'submitted' | 'expired' | 'included'; submitError?: string;
}
export interface AnchorRecord {
  key: string; event: AuditEvent; contract: string; sourceTx: string; digest: string; metadata: AuditMetadata;
  status: AnchorStatus; attempts: Attempt[];
  inclusion?: { txHash: string; blockHash: string; blockHeight: number; fee: string };
  confirmation?: { depth: number; tipHeight: number };
  notes: string[];
}
export interface CoordinationStore {
  /** Create a new record; must fail if the key already exists. */
  create(record: AnchorRecord): Promise<void>;
  get(key: string): Promise<AnchorRecord | null>;
  /** Durably replace an existing record (journal semantics: completes before resolving). */
  put(record: AnchorRecord): Promise<void>;
  list(): Promise<AnchorRecord[]>;
}
const KEY = /^[0-9a-f]{64}$/;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export class MemoryStore implements CoordinationStore {
  readonly records = new Map<string, AnchorRecord>();
  readonly writes: { key: string; status: AnchorStatus }[] = [];
  async create(record: AnchorRecord) { assert.ok(!this.records.has(record.key), 'duplicate key'); this.records.set(record.key, clone(record)); this.writes.push({ key: record.key, status: record.status }); }
  async get(key: string) { const r = this.records.get(key); return r ? clone(r) : null; }
  async put(record: AnchorRecord) { assert.ok(this.records.has(record.key), 'unknown key'); this.records.set(record.key, clone(record)); this.writes.push({ key: record.key, status: record.status }); }
  async list() { return [...this.records.values()].map(clone); }
}

async function writeDurable(path: string, data: string, flag: 'wx' | 'w') {
  const handle = await open(path, flag, 0o600);
  try { await handle.writeFile(data, 'utf8'); await handle.sync(); } finally { await handle.close(); }
}
export class FileStore implements CoordinationStore {
  constructor(readonly directory: string) {}
  private path(key: string) { assert.match(key, KEY); return `${this.directory}/${key}.json`; }
  async init() {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const info = await lstat(this.directory); assert.ok(info.isDirectory() && !info.isSymbolicLink() && (info.mode & 0o077) === 0, 'store directory must be private (0700)');
  }
  async create(record: AnchorRecord) { await writeDurable(this.path(record.key), JSON.stringify(record, null, 2), 'wx'); }
  async get(key: string) {
    try { return JSON.parse(await readFile(this.path(key), 'utf8')) as AnchorRecord; }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
  }
  async put(record: AnchorRecord) {
    assert.ok(await this.get(record.key), 'unknown key');
    const tmp = `${this.path(record.key)}.tmp`;
    await writeDurable(tmp, JSON.stringify(record, null, 2), 'w');
    await rename(tmp, this.path(record.key));
    const dir = await open(this.directory, 'r'); try { await dir.sync(); } finally { await dir.close(); }
  }
  async list() {
    const names = (await readdir(this.directory)).filter(n => /^[0-9a-f]{64}\.json$/.test(n));
    return Promise.all(names.map(async n => JSON.parse(await readFile(`${this.directory}/${n}`, 'utf8')) as AnchorRecord));
  }
}
/** Single signing/submission worker for the disposable wallet: exclusive lock file. */
export async function acquireWorkerLock(path: string): Promise<() => Promise<void>> {
  const handle = await open(path, 'wx', 0o600).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'EEXIST') throw new Error('Another audit worker holds the signing lock; inspect before removing it');
    throw error;
  });
  await handle.writeFile(String(process.pid)); await handle.sync(); await handle.close();
  return async () => { await unlink(path); };
}
