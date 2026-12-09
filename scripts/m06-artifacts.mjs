// M06 public artifact manifest for the browser (procurement contract, M02 compile).
//
//   node scripts/m06-artifacts.mjs generate  Verify the local M02 compile output, then write the
//                                            tracked trust root (apps/web/src/contract/artifact-manifest.json)
//                                            and the tracked contract runtime (index.js / index.d.ts).
//   node scripts/m06-artifacts.mjs verify    Check that the local compile output matches the tracked
//                                            manifest byte for byte (digest and size). Read-only.
//   node scripts/m06-artifacts.mjs stage DIR Copy the verified public artifacts into DIR/zk/procurement/
//                                            for static hosting (for example apps/web/dist). Never into src.
//
// Only public material is handled: prover/verifier keys, binary ZKIR and the generated contract
// module. Private witnesses never pass through this mechanism. Large keys are never committed.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const generated = resolve(root, 'packages/contracts/midnight/generated/procurement');
const source = resolve(root, 'packages/contracts/midnight/src/procurement/procurement.compact');
const webContract = resolve(root, 'apps/web/src/contract');
const manifestPath = resolve(webContract, 'artifact-manifest.json');
const compileRecord = resolve(root, 'tmp/m02/compile-procurement.json');

export const CIRCUITS = ['publish', 'cancel', 'advance', 'submit', 'reveal', 'evaluate', 'award', 'noAward'];
const EXPECTED = { compiler: '0.36.1', compilerCommit: '7fa3a117c5e7efe9d2c51da04263e5f0b3509144', language: '0.28.0', runtime: '0.21.0' };

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const describe = path => { const bytes = readFileSync(resolve(generated, path)); return { path, bytes: bytes.length, sha256: sha256(bytes) }; };

function inspectGenerated() {
  assert.ok(existsSync(generated), 'Missing local compile output; run the M02 compile first (pnpm --dir packages/contracts/midnight compile is not sufficient: use scripts/m02-compile.mjs).');
  const info = JSON.parse(readFileSync(resolve(generated, 'compiler/contract-info.json'), 'utf8'));
  const compilerManifest = JSON.parse(readFileSync(resolve(generated, 'compiler/contract-manifest.json'), 'utf8'));
  assert.equal(info['compiler-version'], EXPECTED.compiler);
  assert.equal(info['compiler-commit'], EXPECTED.compilerCommit);
  assert.equal(info['language-version'], EXPECTED.language);
  assert.equal(info['runtime-version'], EXPECTED.runtime);
  const provable = info.circuits.filter(c => c.proof).map(c => c.name).sort();
  assert.deepEqual(provable, [...CIRCUITS].sort(), 'Unexpected provable circuit set');
  const circuits = Object.fromEntries(CIRCUITS.map(name => [name, {
    prover: describe(`keys/${name}.prover`),
    verifier: describe(`keys/${name}.verifier`),
    zkir: describe(`zkir/${name}.bzkir`),
  }]));
  const contract = { module: describe('contract/index.js'), declarations: describe('contract/index.d.ts'), info: describe('compiler/contract-info.json') };
  // Cross-check 1: the compiler's own manifest.
  const fromCompiler = path => { const [dir, file] = path.split('/'); return compilerManifest[dir]?.[file]; };
  for (const entry of [...Object.values(circuits).flatMap(c => [c.prover, c.verifier, c.zkir]), ...Object.values(contract)]) {
    const recorded = fromCompiler(entry.path);
    assert.ok(recorded, `Compiler manifest lacks ${entry.path}`);
    assert.equal(recorded.hash, entry.sha256, `Compiler manifest digest mismatch: ${entry.path}`);
    assert.equal(recorded.size, entry.bytes, `Compiler manifest size mismatch: ${entry.path}`);
  }
  // Cross-check 2: verifier-key digests embedded in the generated contract module (expectedVk).
  const moduleText = readFileSync(resolve(generated, 'contract/index.js'), 'utf8');
  for (const name of CIRCUITS) {
    const match = moduleText.match(new RegExp(`'${name}': '([0-9a-f]{64})'`));
    assert.ok(match, `Generated module lacks expectedVk for ${name}`);
    assert.equal(match[1], circuits[name].verifier.sha256, `expectedVk mismatch: ${name}`);
  }
  // Cross-check 3: the independent M02 compile record, when present locally.
  if (existsSync(compileRecord)) {
    const record = JSON.parse(readFileSync(compileRecord, 'utf8'));
    assert.ok(record.version.startsWith(`${EXPECTED.compiler} `));
    for (const a of record.artifacts) {
      const [dir, file] = a.path.split('/');
      const name = file.replace(/\.(prover|verifier|bzkir)$/, '');
      const kind = dir === 'zkir' ? 'zkir' : file.endsWith('.prover') ? 'prover' : 'verifier';
      assert.equal(circuits[name][kind].sha256, a.sha256, `M02 compile record mismatch: ${a.path}`);
      assert.equal(circuits[name][kind].bytes, a.bytes, `M02 compile record size mismatch: ${a.path}`);
    }
  }
  return {
    schema: 'tendershield.artifact-manifest.v1',
    contract: 'procurement',
    contractVersion: 'TenderShieldProcurementV2',
    compilerVersion: EXPECTED.compiler,
    compilerCommit: EXPECTED.compilerCommit,
    languageVersion: EXPECTED.language,
    runtimeVersion: EXPECTED.runtime,
    ledger: '@midnightntwrk/ledger-v9@1.0.2',
    network: 'preview',
    source: { path: 'packages/contracts/midnight/src/procurement/procurement.compact', sha256: sha256(readFileSync(source)) },
    contractModule: contract,
    circuits,
    note: 'Public artifacts only. Keys are served from the local compile output or a staged copy and verified in the browser against this tracked file before use.',
  };
}

const command = process.argv[2];
if (command === 'generate') {
  const manifest = inspectGenerated();
  mkdirSync(resolve(webContract, 'procurement'), { recursive: true });
  copyFileSync(resolve(generated, 'contract/index.js'), resolve(webContract, 'procurement/index.js'));
  copyFileSync(resolve(generated, 'contract/index.d.ts'), resolve(webContract, 'procurement/index.d.ts'));
  copyFileSync(resolve(generated, 'contract/index.js.map'), resolve(webContract, 'procurement/index.js.map'));
  // Verifier keys are small (1.3-2.1 KB) public artifacts pinned by the manifest and by expectedVk;
  // tracking them lets CI run deployment/verification tests without the compiler. Prover keys are not tracked.
  mkdirSync(resolve(webContract, 'verifier-keys'), { recursive: true });
  for (const name of CIRCUITS) copyFileSync(resolve(generated, `keys/${name}.verifier`), resolve(webContract, `verifier-keys/${name}.verifier`));
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(JSON.stringify({ written: [manifestPath, 'procurement/index.js', 'procurement/index.d.ts'], manifestSha256: sha256(readFileSync(manifestPath)) }));
} else if (command === 'verify') {
  const tracked = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const local = inspectGenerated();
  assert.deepEqual(local, tracked, 'Local compile output differs from the tracked manifest');
  for (const file of ['index.js', 'index.d.ts']) assert.equal(sha256(readFileSync(resolve(webContract, 'procurement', file))), tracked.contractModule[file === 'index.js' ? 'module' : 'declarations'].sha256, `Tracked ${file} differs`);
  console.log(JSON.stringify({ verified: true, circuits: CIRCUITS.length, manifestSha256: sha256(readFileSync(manifestPath)) }));
} else if (command === 'stage') {
  const out = process.argv[3];
  assert.ok(out, 'Usage: stage <directory>');
  const target = resolve(root, out, 'zk/procurement');
  assert.ok(!target.startsWith(resolve(root, 'apps/web/src')), 'Never stage keys into tracked sources');
  const tracked = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.deepEqual(inspectGenerated(), tracked, 'Refusing to stage: local compile output differs from the tracked manifest');
  let bytes = 0;
  for (const entry of Object.values(tracked.circuits).flatMap(c => [c.prover, c.verifier, c.zkir])) {
    mkdirSync(dirname(resolve(target, entry.path)), { recursive: true });
    copyFileSync(resolve(generated, entry.path), resolve(target, entry.path));
    assert.equal(statSync(resolve(target, entry.path)).size, entry.bytes);
    bytes += entry.bytes;
  }
  console.log(JSON.stringify({ staged: target, bytes }));
} else {
  console.error('Usage: node scripts/m06-artifacts.mjs generate|verify|stage <dir>');
  process.exitCode = 2;
}
