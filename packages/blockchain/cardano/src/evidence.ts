import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { canonical, digest, metadata, type Json } from './anchor.js';
const evidence = JSON.parse(await readFile(new URL('../evidence/midnight-execution-v1.json', import.meta.url), 'utf8')) as Json;
const target = new URL('../../../../tmp/m01-cardano/', import.meta.url);
await mkdir(target, { recursive: true });
await writeFile(new URL('evidence.canonical.json', target), canonical(evidence));
await writeFile(new URL('metadata.json', target), JSON.stringify({ '65536': metadata(evidence) }, null, 2));
console.log(JSON.stringify({ sha256: digest(evidence), metadata: metadata(evidence) }));
