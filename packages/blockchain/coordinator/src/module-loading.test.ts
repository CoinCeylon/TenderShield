// Regression (M06-C Step 2, CI run 48553355565): the locally generated Compact contract
// (packages/contracts/midnight/generated/, git-ignored, absent in CI) must be needed only for actual
// Midnight collection, never for loading the coordinator's shared script helpers or the audit-source
// configuration. Each case runs in a child Node process with a resolve hook that makes the generated
// contract unresolvable, so the result is the same whether or not it exists locally. No network, no database.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const hook = `import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  const r = next(specifier, context);
  if (r.url.includes('/contracts/midnight/generated/')) { const e = new Error('generated Compact contract unavailable (test): ' + r.url); e.code = 'ERR_MODULE_NOT_FOUND'; throw e; }
  return r;
} });`
const runWithoutGeneratedContract = (script: string) => spawnSync(process.execPath, [
  '--import', `data:text/javascript,${encodeURIComponent(hook)}`, '--input-type=module', '-e',
  `globalThis.fetch = () => { throw new Error('network access is not allowed in this test'); };\n${script}`,
], { cwd: root, encoding: 'utf8', timeout: 60000, env: { ...process.env, DATABASE_URL: '' } })
const lib = new URL('../scripts/lib.mjs', import.meta.url).href
const sources = new URL('../../../contracts/midnight/src/procurement/audit-sources.mjs', import.meta.url).href

describe('loading without the generated Compact contract', () => {
  it('the coordinator script helpers (used by evidence:import) load and validate the audit sources', () => {
    const r = runWithoutGeneratedContract(`const lib = await import(${JSON.stringify(lib)}); console.log(JSON.stringify({ sources: lib.sources.sources.length, recorded: lib.manifest.tenders.length }));`)
    expect(r.stderr).toBe('')
    expect(r.status).toBe(0)
    expect(JSON.parse(r.stdout.trim())).toEqual({ sources: 5, recorded: 4 })
  })
  it('actual collection still needs the collector and fails explicitly when the contract is missing', () => {
    const r = runWithoutGeneratedContract(`const m = await import(${JSON.stringify(sources)});
const s = m.loadAuditSources();
try { await m.collectAuditSources(s.sources.slice(0, 1)); console.log('UNEXPECTED: collection succeeded'); }
catch (e) { console.log(JSON.stringify({ code: e.code, binding: e instanceof m.SourceBindingError, message: String(e.message) })); }`)
    expect(r.status).toBe(0)
    const out = JSON.parse(r.stdout.trim()) as { code: string; binding: boolean; message: string }
    expect(out.code).toBe('ERR_MODULE_NOT_FOUND')
    expect(out.binding).toBe(false)
    expect(out.message).toMatch(/contracts\/midnight\/generated\//)
  })
})
