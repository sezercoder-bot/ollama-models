import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {
  DEFAULT_CATALOG_PATH,
  DEFAULT_README_PATH,
  filterModels,
  findModel,
  loadCatalog,
  parseReadmeSnapshot,
  verifyCatalogMatchesReadme,
} from '../catalog.mjs'
import {VALID_TASKS} from '../recommend.mjs'

test('catalog.json matches README.md snapshot table exactly', () => {
  const catalog = loadCatalog(DEFAULT_CATALOG_PATH)
  const readme = readFileSync(DEFAULT_README_PATH, 'utf8')
  const parsed = parseReadmeSnapshot(readme)
  assert.equal(parsed.length, 11)
  assert.equal(catalog.models.length, 11)

  const check = verifyCatalogMatchesReadme(catalog, readme)
  assert.equal(check.ok, true)
  assert.deepEqual(check.issues, [])
})

test('catalog.json entries have complete, valid structured metadata', () => {
  const catalog = loadCatalog(DEFAULT_CATALOG_PATH)
  assert.equal(catalog.schema_version, '2.0.0')
  assert.equal(catalog.snapshot_date, '2026-11-29')
  assert.ok(Array.isArray(catalog.missing_defaults) && catalog.missing_defaults.length >= 1)
  assert.equal(catalog.missing_defaults[0].tag, 'qwen2.5-coder:7b')

  const tags = new Set(catalog.models.map(m => m.tag))
  assert.equal(tags.size, 11)

  for (const m of catalog.models) {
    assert.equal(typeof m.params, 'string')
    assert.ok(m.params_b > 0)
    assert.equal(typeof m.quantization, 'string')
    assert.equal(typeof m.quantization_inferred, 'boolean')
    assert.equal(typeof m.family, 'string')
    assert.ok(m.size_gb > 0)
    assert.ok(Number.isInteger(m.context_default) && m.context_default >= 4096)
    assert.ok(Array.isArray(m.capabilities) && m.capabilities.length > 0)
    for (const cap of m.capabilities) {
      assert.ok(VALID_TASKS.includes(cap), `Unexpected capability "${cap}" on ${m.tag}`)
    }
    if (m.alias_of !== null) {
      assert.ok(tags.has(m.alias_of), `alias_of "${m.alias_of}" must exist in catalog`)
    }
    assert.ok(m.kv_profile && m.kv_profile.layers > 0 && m.kv_profile.kv_heads > 0 && m.kv_profile.head_dim > 0)
    assert.equal(typeof m.notes, 'string')
    assert.ok(m.notes.trim().length > 0)
  }
})

test('filterModels and findModel handle exact, substring, and error cases', () => {
  const catalog = loadCatalog(DEFAULT_CATALOG_PATH)
  assert.equal(filterModels(catalog.models, {family: 'qwen3.5'}).length, 4)
  assert.equal(filterModels(catalog.models, {quant: 'IQ3_M'}).length, 3)
  assert.equal(filterModels(catalog.models, {task: 'coding', maxSize: 7}).length, 6)

  const kodcu = findModel(catalog.models, 'kodcu')
  assert.equal(kodcu.tag, 'qwen35-9b-kodcu:latest')
  assert.throws(() => findModel(catalog.models, 'qwen'), /Ambiguous/)
  assert.throws(() => findModel(catalog.models, 'does-not-exist-xyz'), /No model found/)
})

test('verifyCatalogMatchesReadme detects tag and size drift', () => {
  const catalog = loadCatalog(DEFAULT_CATALOG_PATH)
  const mutated = readFileSync(DEFAULT_README_PATH, 'utf8').replace('6.5 GB', '6.9 GB')
  const check = verifyCatalogMatchesReadme(catalog, mutated)
  assert.equal(check.ok, false)
  assert.ok(check.issues.some(i => i.includes('size mismatch')))
})

test('catalog.mjs CLI commands work end-to-end', () => {
  const verifyOut = execFileSync(process.execPath, ['catalog.mjs', 'verify-readme'], {encoding: 'utf8'})
  assert.match(verifyOut, /OK: catalog\.json matches README\.md snapshot \(11 models\)/)

  const listJson = JSON.parse(execFileSync(process.execPath, ['catalog.mjs', 'list', '--family', 'bimo', '--json'], {encoding: 'utf8'}))
  assert.equal(listJson.length, 2)

  const showJson = JSON.parse(execFileSync(process.execPath, ['catalog.mjs', 'show', 'fable-27b', '--json'], {encoding: 'utf8'}))
  assert.equal(showJson.tag, 'fable-27b:iq3-m')

  const vramJson = JSON.parse(execFileSync(process.execPath, ['catalog.mjs', 'vram', 'qwen38-27b', '--context', '4k,131072', '--kv-quant', 'f16,q4_0', '--vram', '24', '--json'], {encoding: 'utf8'}))
  assert.equal(vramJson.length, 4)
  assert.equal(vramJson.find(r => r.context === 4096 && r.kvQuant === 'f16').fitsInVram, true)
  assert.equal(vramJson.find(r => r.context === 131072 && r.kvQuant === 'f16').status, 'partial-offload')
  assert.equal(vramJson.find(r => r.context === 131072 && r.kvQuant === 'q4_0').fitsInVram, true)

  const recJson = JSON.parse(execFileSync(process.execPath, ['catalog.mjs', 'recommend', '--vram', '16', '--task', 'coding', '--context', '8k', '--json'], {encoding: 'utf8'}))
  assert.ok(recJson.compatibleCount > 0)
  assert.equal(recJson.recommendations[0].tag, 'qwen35-9b-kodcu:latest')

  // Reject trailing garbage in CLI numeric overrides
  assert.throws(() => execFileSync(process.execPath, ['catalog.mjs', 'vram', 'kodcu', '--layers', '32abc', '--kv-heads', '8', '--head-dim', '128'], {stdio: 'pipe'}))
})
