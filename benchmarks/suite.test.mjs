import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {combine} from './suite.mjs'
const inputs = ['smoke','reasoning'].map(f => readFileSync('benchmarks/'+f+'.jsonl','utf8'))
const full = combine(inputs)
assert.equal(full.count,18)
assert.equal(combine([full.data]).digest, full.digest)
assert.notEqual(combine(inputs.reverse()).digest, full.digest)
for (const bad of [[],['null'],[inputs[0],inputs[0]]]) assert.throws(() => combine(bad))
