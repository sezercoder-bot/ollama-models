import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {DEFAULT_CATALOG_PATH, loadCatalog} from '../catalog.mjs'
import {
  buildUpdatedCatalog,
  diffInventories,
  parseApiTags,
  parseOllamaList,
  parseSizeToGb,
  parseSnapshot,
  renderMarkdownTable,
} from '../sync.mjs'

const catalog = loadCatalog(DEFAULT_CATALOG_PATH)
const listFixture = readFileSync('test/fixtures/ollama-list-sample.txt', 'utf8')
const apiFixture = readFileSync('test/fixtures/api-tags-sample.json', 'utf8')

test('parseSizeToGb converts decimal and binary units cleanly', () => {
  assert.equal(parseSizeToGb('3.4 GB'), 3.4)
  assert.equal(parseSizeToGb('13GB'), 13)
  assert.equal(parseSizeToGb('500 MB'), 0.5)
  assert.equal(parseSizeToGb(4683087332), 4.68)
  assert.equal(parseSizeToGb('1 GiB'), 1.07)
  assert.throws(() => parseSizeToGb('huge'))
})

test('parseOllamaList parses headered, short 2-col, and empty outputs and rejects duplicates', () => {
  const parsed = parseOllamaList(listFixture)
  assert.equal(parsed.length, 4)
  assert.equal(parsed[0].tag, 'hf.co/HauhauCS/Qwen3.5-4B-Uncensored-HauhauCS-Aggressive:Q4_K_M')
  assert.equal(parsed[1].size_gb, 6.8)
  assert.equal(parsed[3].tag, 'qwen2.5-coder:7b')
  assert.equal(parsed[3].modified, '10 minutes ago')

  const short = parseOllamaList('llama3.2:3b  2.0 GB\nphi4:14b  9.1 GB\n')
  assert.equal(short.length, 2)
  assert.equal(short[1].size_gb, 9.1)

  assert.deepEqual(parseOllamaList('NAME  ID  SIZE  MODIFIED\n'), [])
  assert.throws(() => parseOllamaList('a:latest  1.0 GB\na:latest  2.0 GB\n'), /Duplicate/)
  assert.throws(() => parseOllamaList('corrupt line without size'), /Unable to parse/)
})

test('parseApiTags parses /api/tags JSON snapshot and auto-detects format', () => {
  const auto = parseSnapshot(apiFixture)
  assert.equal(auto.format, 'json')
  assert.equal(auto.models.length, 3)
  assert.equal(auto.models[1].size_gb, 14.5)
  assert.equal(auto.models[2].details.parameter_size, '7.6B')

  assert.throws(() => parseApiTags('{"wrong": []}'), /models/)
  assert.throws(() => parseApiTags('{"models":[{"name":"a","size":-1}]}'), /non-negative/)
})

test('diffInventories accurately reports added, removed, changed, and unchanged models', () => {
  const incoming = parseOllamaList(listFixture)
  const diff = diffInventories(catalog.models, incoming)
  assert.equal(diff.hasDiff, true)
  assert.deepEqual(diff.counts, {
    baseline: 11,
    incoming: 4,
    added: 1,
    removed: 8,
    changed: 1,
    unchanged: 2,
  })
  assert.equal(diff.added[0].tag, 'qwen2.5-coder:7b')
  assert.equal(diff.changed[0].tag, 'qwen35-9b-kodcu:latest')
  assert.equal(diff.changed[0].old_size_gb, 6.5)
  assert.equal(diff.changed[0].new_size_gb, 6.8)
  assert.equal(diff.changed[0].delta_gb, 0.3)

  // Tolerance absorbs tiny rounding differences
  const same = diffInventories(
    [{tag: 'm:1', size_gb: 6.5}],
    [{tag: 'm:1', size_gb: 6.53}],
    {toleranceGb: 0.05},
  )
  assert.equal(same.hasDiff, false)
  assert.equal(same.counts.unchanged, 1)
})

test('buildUpdatedCatalog preserves existing metadata and infers metadata for added models', () => {
  const incoming = parseApiTags(apiFixture)
  const updated = buildUpdatedCatalog(catalog, incoming, {snapshotDate: '2026-12-27'})
  assert.equal(updated.snapshot_date, '2026-12-27')
  assert.equal(updated.models.length, 3)

  // Existing model preserves notes/capabilities while updating size
  const fable = updated.models.find(m => m.tag === 'fable-27b:iq3-m')
  assert.equal(fable.size_gb, 14.5)
  assert.ok(fable.capabilities.includes('reasoning'))

  // New model infers details from /api/tags
  const coder = updated.models.find(m => m.tag === 'qwen2.5-coder:7b')
  assert.equal(coder.params, '7.6B')
  assert.equal(coder.quantization, 'Q4_K_M')
  assert.equal(coder.family, 'qwen2')
  assert.ok(coder.capabilities.includes('coding'))
})

test('sync.mjs CLI handles file fixtures, stdin, markdown export, catalog export, and --fail-on-diff', () => {
  const diffJson = JSON.parse(execFileSync(
    process.execPath,
    ['sync.mjs', '--input', 'test/fixtures/ollama-list-sample.txt', '--json'],
    {encoding: 'utf8'},
  ))
  assert.equal(diffJson.inputFormat, 'text')
  assert.equal(diffJson.counts.added, 1)
  assert.equal(diffJson.counts.changed, 1)

  const stdinRes = spawnSync(
    process.execPath,
    ['sync.mjs', '--stdin', '--format-out', 'markdown'],
    {input: apiFixture, encoding: 'utf8'},
  )
  assert.equal(stdinRes.status, 0)
  assert.match(stdinRes.stdout, /^\| Installed tag \| Size \|/)
  assert.match(stdinRes.stdout, /`qwen2\.5-coder:7b` \| 4\.7 GB/)

  const failRes = spawnSync(
    process.execPath,
    ['sync.mjs', '--input', 'test/fixtures/api-tags-sample.json', '--fail-on-diff'],
    {encoding: 'utf8'},
  )
  assert.equal(failRes.status, 2)

  // Round-trip current README table matches baseline catalog with 0 diffs
  const md = renderMarkdownTable(catalog.models)
  const back = parseOllamaList(md.split('\n').slice(2).map(l => l.replace(/^\|\s*`([^`]+)`\s*\|\s*([^|]+?)\s*\|$/, '$1 $2')).join('\n'))
  assert.equal(diffInventories(catalog.models, back).hasDiff, false)
})
