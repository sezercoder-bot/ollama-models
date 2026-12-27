import assert from 'node:assert/strict'
import test from 'node:test'
import {
  KV_QUANT_BYTES,
  estimateKvCacheBytes,
  estimateMatrix,
  estimateRuntimeOverheadGb,
  estimateVram,
  parseContextLength,
} from '../vram.mjs'

const MODEL_27B = {
  tag: 'qwen38-27b-uncensored-aggressive-131072:latest',
  size_gb: 13,
  kv_profile: {layers: 64, kv_heads: 8, head_dim: 128, source: 'estimated-by-scale'},
}

test('parseContextLength accepts integers and binary k/m suffixes and rejects invalid values', () => {
  assert.equal(parseContextLength(4096), 4096)
  assert.equal(parseContextLength('4k'), 4096)
  assert.equal(parseContextLength('32K'), 32768)
  assert.equal(parseContextLength('128k'), 131072)
  assert.equal(parseContextLength('131072'), 131072)
  assert.equal(parseContextLength('256k'), 262144)
  assert.equal(parseContextLength('1m'), 1048576)

  for (const bad of [0, -1, 4.5, '', 'abc', '0k', '4g', null]) {
    assert.throws(() => parseContextLength(bad))
  }
})

test('KV cache byte formula matches llama.cpp block sizes for f16, q8_0, and q4_0', () => {
  // 2 * 64 * 8 * 128 = 131072 elements/token
  const ctx = 32768
  const elements = 2 * 64 * 8 * 128 * ctx
  assert.equal(estimateKvCacheBytes({layers: 64, kvHeads: 8, headDim: 128, context: ctx, kvQuant: 'f16'}), elements * KV_QUANT_BYTES.f16)
  assert.equal(estimateKvCacheBytes({layers: 64, kvHeads: 8, headDim: 128, context: ctx, kvQuant: 'q8_0'}), elements * (34 / 32))
  assert.equal(estimateKvCacheBytes({layers: 64, kvHeads: 8, headDim: 128, context: ctx, kvQuant: 'q4_0'}), elements * (18 / 32))

  // At 32k ctx, F16 = 8 GiB exact
  assert.equal((elements * 2) / (1024 ** 3), 8)
})

test('runtime overhead scales with context and honors explicit override', () => {
  assert.equal(estimateRuntimeOverheadGb({context: 32768}), 0.75)
  assert.equal(estimateRuntimeOverheadGb({context: 131072}), 1.5)
  assert.equal(estimateRuntimeOverheadGb({context: 1048576}), 2.5) // 0.5 + 2.0 cap
  assert.equal(estimateRuntimeOverheadGb({context: 131072, overheadGb: 1.2}), 1.2)
  assert.throws(() => estimateRuntimeOverheadGb({context: 4096, overheadGb: -0.5}))
})

test('estimateVram accurately classifies fits, tight, and partial-offload across 4k–131k+', () => {
  // 27B at 4k F16 on 24 GB GPU -> fits comfortably
  const r4k = estimateVram({model: MODEL_27B, context: '4k', kvQuant: 'f16', vramGb: 24})
  assert.equal(r4k.kvCacheGb, 1)
  assert.equal(r4k.overheadGb, 0.53)
  assert.equal(r4k.totalGb, 14.53)
  assert.equal(r4k.marginGb, 9.47)
  assert.equal(r4k.fitsInVram, true)
  assert.equal(r4k.status, 'fits')
  assert.equal(r4k.offloadGb, 0)
  assert.equal(r4k.estimatedGpuPct, 100)

  // 27B at 131072 Q4_0 on 24 GB GPU -> tight fit (13 + 9 + 1.5 = 23.5 GB)
  const r131kQ4 = estimateVram({model: MODEL_27B, context: 131072, kvQuant: 'q4_0', vramGb: 24})
  assert.equal(r131kQ4.kvCacheGb, 9)
  assert.equal(r131kQ4.overheadGb, 1.5)
  assert.equal(r131kQ4.totalGb, 23.5)
  assert.equal(r131kQ4.marginGb, 0.5)
  assert.equal(r131kQ4.fitsInVram, true)
  assert.equal(r131kQ4.status, 'tight')

  // 27B at 131072 F16 on 24 GB GPU -> partial offload (13 + 32 + 1.5 = 46.5 GB)
  const r131kF16 = estimateVram({model: MODEL_27B, context: 131072, kvQuant: 'f16', vramGb: 24})
  assert.equal(r131kF16.totalGb, 46.5)
  assert.equal(r131kF16.fitsInVram, false)
  assert.equal(r131kF16.status, 'partial-offload')
  assert.equal(r131kF16.offloadGb, 22.5)
  assert.equal(r131kF16.estimatedGpuPct, Math.round((24 / 46.5) * 100))

  // Override KV profile
  const custom = estimateVram({
    model: MODEL_27B,
    context: '32k',
    kvQuant: 'f16',
    kvProfile: {layers: 32, kv_heads: 4, head_dim: 128, source: 'cli-override'},
  })
  assert.equal(custom.kvCacheGb, 2)
  assert.equal(custom.kvProfile.source, 'cli-override')
  assert.equal(custom.vramGb, null)
  assert.equal(custom.status, 'estimated')
})

test('estimateMatrix spans multiple contexts and KV quants in order', () => {
  const rows = estimateMatrix({
    model: MODEL_27B,
    contexts: [4096, 32768, 131072, 262144],
    kvQuants: ['f16', 'q8_0', 'q4_0'],
    vramGb: 24,
  })
  assert.equal(rows.length, 12)
  assert.equal(rows[0].context, 4096)
  assert.equal(rows[0].kvQuant, 'f16')
  assert.equal(rows[11].context, 262144)
  assert.equal(rows[11].kvQuant, 'q4_0')
  assert.equal(rows[11].status, 'partial-offload')
})

test('estimateVram validates bad arguments', () => {
  assert.throws(() => estimateVram({model: {...MODEL_27B, size_gb: -1}, context: 4096}))
  assert.throws(() => estimateVram({model: MODEL_27B, context: 4096, kvQuant: 'q2_k'}))
  assert.throws(() => estimateVram({model: MODEL_27B, context: 4096, vramGb: 0}))
  assert.throws(() => estimateVram({model: {...MODEL_27B, kv_profile: null}, context: 4096}))
})
