import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {combine} from './suite.mjs'

const SUITE_FILES = ['smoke', 'reasoning']
const ALLOWED_KEYS = new Set(['id', 'prompt', 'expected', 'match'])

test('combine merges suites deterministically and rejects invalid inputs', () => {
  const inputs = SUITE_FILES.map(f => readFileSync('benchmarks/' + f + '.jsonl', 'utf8'))
  const full = combine(inputs)
  assert.equal(full.count, 18)
  assert.equal(combine([full.data]).digest, full.digest)
  assert.notEqual(combine([...inputs].reverse()).digest, full.digest)
  for (const bad of [[], ['null'], [inputs[0], inputs[0]]]) {
    assert.throws(() => combine(bad))
  }
})

test('all benchmark JSONL files satisfy the exact-case schema', () => {
  const globalIds = new Set()
  for (const name of SUITE_FILES) {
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
