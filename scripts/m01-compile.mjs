import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
assert.equal(process.platform, 'darwin', 'This verified artifact is macOS-only.');
assert.equal(process.arch, 'arm64', 'This verified artifact is ARM64-only.');
const tooling = resolve(root, 'tmp/m01/tooling');
const archive = resolve(tooling, 'compiler.zip');
const compiler = resolve(tooling, 'compiler');
const url = 'https://github.com/midnightntwrk/compact/releases/download/compactc-v0.36.1/compactc_v0.36.1_aarch64-darwin.zip';
const checksum = '96ee68a59d9e8b093f05c97479a4cf08c79760015dcc26ecc797ec0160ca27f9';
mkdirSync(compiler, { recursive: true });
if (!existsSync(archive)) execFileSync('curl', ['-fsSL', '--retry', '2', url, '-o', archive], { stdio: 'inherit' });
assert.equal(createHash('sha256').update(readFileSync(archive)).digest('hex'), checksum, 'Compiler archive checksum mismatch');
execFileSync('unzip', ['-oq', archive, '-d', compiler]);
const executable = resolve(compiler, 'compactc');
const version = execFileSync(executable, ['--version'], { encoding: 'utf8' }).trim();
assert.ok(version.startsWith('0.36.1 '));
assert.ok(process.argv.length === 2 || (process.argv.length === 3 && process.argv[2] === '--security'));
const security = process.argv[2] === '--security';
const generated = resolve(root, 'packages/contracts/midnight/generated', security ? 'security' : '.');
const start = performance.now();
execFileSync(executable, [resolve(root, `packages/contracts/midnight/src/${security ? 'security' : 'feasibility'}.compact`), generated], {
  cwd: root, stdio: 'inherit', env: { ...process.env, XDG_CACHE_HOME: resolve(root, 'tmp/m01/cache') },
});
const names = security ? ['buyerOnly', 'submit', 'reveal', 'finalize'] : ['demonstrate'];
const artifacts = names.flatMap(name => [`keys/${name}.prover`, `keys/${name}.verifier`, `zkir/${name}.bzkir`]);
console.log(JSON.stringify({ version, milliseconds: Math.round(performance.now() - start), artifacts: artifacts.map((path) => {
  const fullPath = resolve(generated, path);
  assert.ok(statSync(fullPath).size > 0);
  return { path, bytes: statSync(fullPath).size, sha256: createHash('sha256').update(readFileSync(fullPath)).digest('hex') };
}) }));
