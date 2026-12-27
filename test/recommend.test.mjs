import assert from 'node:assert/strict'
import test from 'node:test'
import {DEFAULT_CATALOG_PATH, loadCatalog} from '../catalog.mjs'
import {VALID_TASKS, recommendModels} from '../recommend.mjs'

const catalog = loadCatalog(DEFAULT_CATALOG_PATH)

test('recommendModels covers every supported task and returns deterministic rationale', () => {
  for (const task of VALID_TASKS) {
    const res = recommendModels({models: catalog.models, vramGb: 24, task, context: 8192})
    assert.equal(res.task, task)
    assert.ok(res.recommendations.length > 0, `Expected recommendations for task=${task}`)
    assert.equal(res.recommendations[0].rank, 1)
    assert.ok(res.recommendations[0].rationale.includes('24 GB VRAM'))
    for (let i = 1; i < res.recommendations.length; i += 1) {
      assert.ok(res.recommendations[i - 1].score >= res.recommendations[i].score)
    }
  }
})

test('coding task ranks qwen35-9b-kodcu first on 12 GB VRAM', () => {
  const res = recommendModels({models: catalog.models, vramGb: 12, task: 'coding', context: 8192})
  assert.equal(res.recommendations[0].tag, 'qwen35-9b-kodcu:latest')
  assert.equal(res.recommendations[0].fitsInVram, true)
  assert.ok(res.recommendations[0].marginGb > 0)
  // 27B models must be excluded without includeOffload
  assert.ok(res.recommendations.every(r => !r.tag.includes('27b') && !r.tag.includes('27B')))
})

test('fast task prioritizes smallest model even on high-VRAM GPUs', () => {
  const res = recommendModels({models: catalog.models, vramGb: 48, task: 'fast', context: 8192})
  assert.equal(res.recommendations[0].tag, 'hf.co/HauhauCS/Qwen3.5-4B-Uncensored-HauhauCS-Aggressive:Q4_K_M')
})

test('8 GB VRAM suggests q8_0/q4_0 KV quant hints for models barely exceeding f16 budget', () => {
  const res = recommendModels({models: catalog.models, vramGb: 8, task: 'coding', context: 8192, kvQuant: 'f16'})
  assert.ok(res.kvQuantHints.length > 0)
  const qwen9bHint = res.kvQuantHints.find(h => h.tag.includes('qwen35-9b'))
  assert.ok(qwen9bHint, 'Expected KV quantization hint for 9B model on 8 GB VRAM')
  assert.equal(qwen9bHint.suggestedKvQuant, 'q8_0')
})

test('uniqueWeights deduplicates aliases and includeOffload surfaces tight/offload options', () => {
  const deduped = recommendModels({
    models: catalog.models,
    vramGb: 16,
    task: 'turkish',
    context: 8192,
    uniqueWeights: true,
  })
  const qwen9bMatches = deduped.recommendations.filter(r => r.tag.includes('9b') || r.tag.includes('9B'))
  assert.equal(qwen9bMatches.length, 1)

  const tiny = recommendModels({models: catalog.models, vramGb: 4, task: 'fast', context: 4096})
  assert.equal(tiny.compatibleCount, 0)
  assert.equal(tiny.recommendations.length, 0)

  const withOffload = recommendModels({
    models: catalog.models,
    vramGb: 4,
    task: 'fast',
    context: 4096,
    includeOffload: true,
    limit: 2,
  })
  assert.equal(withOffload.recommendations.length, 2)
  assert.equal(withOffload.recommendations[0].status, 'partial-offload')
  assert.ok(withOffload.recommendations[0].offloadGb > 0)
})

test('recommendModels rejects invalid parameters', () => {
  assert.throws(() => recommendModels({models: [], vramGb: 12, task: 'coding'}))
  assert.throws(() => recommendModels({models: catalog.models, vramGb: -8, task: 'coding'}))
  assert.throws(() => recommendModels({models: catalog.models, vramGb: 12, task: 'invalid'}))
  assert.throws(() => recommendModels({models: catalog.models, vramGb: 12, task: 'coding', limit: 0}))
})
