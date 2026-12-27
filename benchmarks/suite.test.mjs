import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {combine, validateSuite} from './suite.mjs'

const CORE_SUITES = ['smoke', 'reasoning']
const ALL_SUITES = ['smoke', 'reasoning', 'coding', 'turkish']
const ALLOWED_KEYS = new Set(['id', 'prompt', 'expected', 'match'])
const BASELINE_18_SHA256 = '595e2fe28ea6eb7713933773f6e941b9d16713f3d388fc8fafe94d657693b45d'

test('combine merges smoke + reasoning deterministically with unchanged baseline digest', () => {
  const inputs = CORE_SUITES.map(f => readFileSync('benchmarks/' + f + '.jsonl', 'utf8'))
  const full = combine(inputs)
  assert.equal(full.count, 18)
  assert.equal(full.digest, BASELINE_18_SHA256)
  assert.equal(combine([full.data]).digest, full.digest)
  assert.notEqual(combine([...inputs].reverse()).digest, full.digest)
  for (const bad of [[], ['null'], [inputs[0], inputs[0]]]) {
    assert.throws(() => combine(bad))
  }
})

test('combine merges all 4 suites deterministically (42 cases)', () => {
  const inputs = ALL_SUITES.map(f => readFileSync(`benchmarks/${f}.jsonl`, 'utf8'))
  const full = combine(inputs)
  assert.equal(full.count, 42)
  assert.equal(combine([full.data]).digest, full.digest)
  assert.notEqual(combine([...inputs].reverse()).digest, full.digest)
})

test('all benchmark JSONL files satisfy the exact-case schema', () => {
  const globalIds = new Set()
  for (const name of ALL_SUITES) {
    const raw = readFileSync(`benchmarks/${name}.jsonl`, 'utf8')
    const lines = raw.split(/\r?\n/).filter(line => line.trim())
    assert.ok(lines.length > 0, `${name}.jsonl must not be empty`)

    for (const [index, line] of lines.entries()) {
      const row = JSON.parse(line)
      assert.equal(typeof row, 'object', `${name}.jsonl:${index + 1} must be an object`)
      assert.ok(row !== null && !Array.isArray(row), `${name}.jsonl:${index + 1} must be a JSON object`)

      for (const key of Object.keys(row)) {
        assert.ok(ALLOWED_KEYS.has(key), `${name}.jsonl:${index + 1} has unexpected key "${key}"`)
      }

      for (const field of ['id', 'prompt', 'expected']) {
        assert.equal(typeof row[field], 'string', `${name}.jsonl:${index + 1} "${field}" must be a string`)
        assert.ok(row[field].trim().length > 0, `${name}.jsonl:${index + 1} "${field}" must be non-empty`)
      }

      assert.equal(row.id, row.id.trim(), `${name}.jsonl:${index + 1} "id" must not have surrounding whitespace`)
      assert.match(row.id, /^[a-z0-9-]+$/, `${name}.jsonl:${index + 1} "id" must be kebab-case`)
      assert.ok(!globalIds.has(row.id), `Duplicate case id "${row.id}" across suites`)
      globalIds.add(row.id)

      if (row.match !== undefined) {
        assert.equal(row.match, 'exact', `${name}.jsonl:${index + 1} "match" must be "exact"`)
      }
    }
  }
  assert.equal(globalIds.size, 42)
})

test('validateSuite reports clean pass and catches schema violations', () => {
  const sources = ALL_SUITES.map(name => ({
    name: `${name}.jsonl`,
    content: readFileSync(`benchmarks/${name}.jsonl`, 'utf8'),
  }))
  const okReport = validateSuite(sources)
  assert.equal(okReport.ok, true)
  assert.equal(okReport.totalCases, 42)
  assert.equal(okReport.errors.length, 0)

  const badReport = validateSuite([
    {name: 'bad.jsonl', content: '{"id":"Bad_ID","prompt":"hi","expected":"ok","extra":1}\n{"id":"dup","prompt":"x","expected":"y"}\n{"id":"dup","prompt":"x","expected":"y","match":"fuzzy"}\n{broken'},
  ])
  assert.equal(badReport.ok, false)
  assert.ok(badReport.errors.length >= 4)

  const emptyReport = validateSuite([])
  assert.equal(emptyReport.ok, false)
})

test('suite.mjs --validate CLI passes across all suites', () => {
  const out = execFileSync(process.execPath, ['benchmarks/suite.mjs', '--validate', '--json'], {encoding: 'utf8'})
  const parsed = JSON.parse(out)
  assert.equal(parsed.ok, true)
  assert.equal(parsed.totalCases, 42)
  assert.equal(parsed.suites.length, 4)
})

test('combine rejects malformed schema variants', () => {
  const malformed = [
    ['{"id":"a","prompt":"hi"}'],
    ['{"id":" a ","prompt":"hi","expected":"ok"}'],
    ['{"id":"a","prompt":123,"expected":"ok"}'],
    ['{"id":"a","prompt":"hi","expected":"ok","match":"fuzzy"}'],
    ['{not-json'],
  ]
  for (const input of malformed) {
    assert.throws(() => combine(input))
  }
})

test('coding.jsonl and turkish.jsonl ground-truth answers check out programmatically', () => {
  const coding = readFileSync('benchmarks/coding.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l))
  const byId = Object.fromEntries(coding.map(r => [r.id, r.expected]))
  assert.equal(byId['code-js-filter-len-en'], String([1, 2, 2, 3].filter(x => x > 1).length))
  assert.equal(byId['code-js-typeof-null-en'], typeof null)
  assert.equal(byId['code-regex-digits-en'], String('a12b345c6'.match(/\d+/g).length))
  assert.equal(byId['code-bitwise-xor-en'], String(5 ^ 3))
  assert.equal(byId['code-py-mod-neg-en'], String(((-1 % 5) + 5) % 5))
  assert.equal(byId['code-json-keys-tr'], String(Object.keys({k: 1, m: [10, 20, 30], n: {p: true}}).length))

  const turkish = readFileSync('benchmarks/turkish.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l))
  const trById = Object.fromEntries(turkish.map(r => [r.id, r.expected]))
  assert.equal(trById['tr-word-count'], String('Hava bugün çok güzel görünüyor.'.split(' ').length))
  assert.equal(trById['tr-char-count'], String('İstanbul'.length))
  assert.equal(trById['tr-upper-dotless'], 'ıspanak'.toLocaleUpperCase('tr-TR'))
  assert.equal(trById['tr-lower-dotted'], 'İSTANBUL'.toLocaleLowerCase('tr-TR'))
  assert.equal(trById['tr-lower-dotless'], 'IŞIK'.toLocaleLowerCase('tr-TR'))
  assert.equal(trById['tr-math-word-problem'], String(15 + 9 - 6))
})
