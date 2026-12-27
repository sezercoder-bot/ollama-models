// Pure VRAM and KV-cache estimator for local Ollama models (zero dependencies).
// Unit note: KV cache bytes follow exact llama.cpp tensor block sizes and convert
// via 1024^3 (GiB). Ollama's README size_gb values (reported in decimal GB by
// Ollama) are treated conservatively as GiB-equivalent headroom when compared to
// GPU VRAM capacity.

export const KV_QUANT_BYTES = Object.freeze({
  f16: 2,
  q8_0: 34 / 32, // 32 int8 elements + 2-byte fp16 scale per block
  q4_0: 18 / 32, // 16 bytes (32 x 4-bit) + 2-byte fp16 scale per block
})

export const KV_QUANTS = Object.freeze(Object.keys(KV_QUANT_BYTES))
export const CONTEXT_PRESETS = Object.freeze([4096, 8192, 16384, 32768, 65536, 131072, 262144])

const BYTES_PER_GIB = 1024 ** 3

export function round2(value) {
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? 0 : rounded
}

export function parseContextLength(input) {
  if (typeof input === 'number') {
    if (!Number.isInteger(input) || input <= 0) {
      throw new Error(`Invalid context length: ${input}. Expected a positive integer.`)
    }
    return input
  }
  if (typeof input !== 'string' || !input.trim()) {
    throw new Error(`Invalid context length: ${input}. Expected e.g. 4096, 32k, 128k, or 131072.`)
  }
  const normalized = input.trim().toLowerCase()
  const match = normalized.match(/^(\d+)([km])?$/)
  if (!match) {
    throw new Error(`Invalid context length "${input}". Expected a positive integer with optional k/m suffix.`)
  }
  const base = Number(match[1])
  const suffix = match[2]
  const multiplier = suffix === 'm' ? 1024 * 1024 : suffix === 'k' ? 1024 : 1
  const value = base * multiplier
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`Invalid context length "${input}".`)
  }
  return value
}

export function normalizeKvQuant(kvQuant = 'f16') {
  if (typeof kvQuant !== 'string') {
    throw new Error(`Invalid KV quantization "${kvQuant}". Allowed: ${KV_QUANTS.join(', ')}.`)
  }
  const key = kvQuant.trim().toLowerCase()
  if (!Object.hasOwn(KV_QUANT_BYTES, key)) {
    throw new Error(`Invalid KV quantization "${kvQuant}". Allowed: ${KV_QUANTS.join(', ')}.`)
  }
  return key
}

export function validateKvProfile(kvProfile) {
  if (!kvProfile || typeof kvProfile !== 'object') {
    throw new Error('Missing kv_profile object.')
  }
  const layers = kvProfile.layers
  const kvHeads = kvProfile.kv_heads ?? kvProfile.kvHeads
  const headDim = kvProfile.head_dim ?? kvProfile.headDim
  for (const [name, value] of [
    ['layers', layers],
    ['kv_heads', kvHeads],
    ['head_dim', headDim],
  ]) {
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error(`Invalid kv_profile.${name}: ${value}. Expected a positive integer.`)
    }
  }
  return {
    layers,
    kv_heads: kvHeads,
    head_dim: headDim,
    source: typeof kvProfile.source === 'string' && kvProfile.source.trim()
      ? kvProfile.source
      : 'custom',
  }
}

export function estimateKvCacheBytes({ layers, kvHeads, headDim, context, kvQuant = 'f16' }) {
  const profile = validateKvProfile({ layers, kv_heads: kvHeads, head_dim: headDim })
  const ctx = parseContextLength(context)
  const quant = normalizeKvQuant(kvQuant)
  const bytesPerElement = KV_QUANT_BYTES[quant]
  // 2 tensors (K and V) per layer per token
  return 2 * profile.layers * profile.kv_heads * profile.head_dim * ctx * bytesPerElement
}

export function estimateRuntimeOverheadGb({ context, overheadGb = null }) {
  if (overheadGb !== null && overheadGb !== undefined) {
    if (typeof overheadGb !== 'number' || !Number.isFinite(overheadGb) || overheadGb < 0) {
      throw new Error(`Invalid overhead "${overheadGb}". Expected a non-negative number in GB.`)
    }
    return overheadGb
  }
  const ctx = parseContextLength(context)
  // Base GPU runtime/scratch allocation (0.5 GB) plus context-scaled compute buffer (capped at +2.0 GB).
  return 0.5 + Math.min(2.0, (ctx / 32768) * 0.25)
}

export function estimateVram({
  model,
  context,
  kvQuant = 'f16',
  vramGb = null,
  overheadGb = null,
  kvProfile = null,
}) {
  if (!model || typeof model !== 'object' || typeof model.size_gb !== 'number' || !Number.isFinite(model.size_gb) || model.size_gb <= 0) {
    throw new Error('Model must include a positive numeric size_gb.')
  }
  if (vramGb !== null && vramGb !== undefined) {
    if (typeof vramGb !== 'number' || !Number.isFinite(vramGb) || vramGb <= 0) {
      throw new Error(`Invalid VRAM limit "${vramGb}". Expected a positive number in GB.`)
    }
  } else {
    vramGb = null
  }

  const ctx = parseContextLength(context)
  const quant = normalizeKvQuant(kvQuant)
  const profile = validateKvProfile(kvProfile ?? model.kv_profile)
  const kvBytes = estimateKvCacheBytes({
    layers: profile.layers,
    kvHeads: profile.kv_heads,
    headDim: profile.head_dim,
    context: ctx,
    kvQuant: quant,
  })
  const kvCacheExactGb = kvBytes / BYTES_PER_GIB
  const overheadExactGb = estimateRuntimeOverheadGb({ context: ctx, overheadGb })
  const weightsGb = round2(model.size_gb)
  const kvCacheGb = round2(kvCacheExactGb)
  const resolvedOverheadGb = round2(overheadExactGb)
  const totalGb = round2(model.size_gb + kvCacheExactGb + overheadExactGb)

  const result = {
    tag: model.tag,
    context: ctx,
    kvQuant: quant,
    kvProfile: profile,
    kvBytes,
    weightsGb,
    kvCacheGb,
    overheadGb: resolvedOverheadGb,
    totalGb,
    vramGb,
    marginGb: null,
    fitsInVram: null,
    status: 'estimated',
    offloadGb: null,
    estimatedGpuPct: null,
  }

  if (vramGb !== null) {
    const marginGb = round2(vramGb - totalGb)
    const fitsInVram = marginGb >= 0
    const status = marginGb >= 1.0
      ? 'fits'
      : marginGb >= 0
        ? 'tight'
        : 'partial-offload'
    const offloadGb = fitsInVram ? 0 : round2(totalGb - vramGb)
    const estimatedGpuPct = Math.min(100, Math.max(0, Math.round((vramGb / totalGb) * 100)))
    result.marginGb = marginGb
    result.fitsInVram = fitsInVram
    result.status = status
    result.offloadGb = offloadGb
    result.estimatedGpuPct = estimatedGpuPct
  }

  return result
}

export function estimateMatrix({
  model,
  contexts = CONTEXT_PRESETS,
  kvQuants = KV_QUANTS,
  vramGb = null,
  overheadGb = null,
  kvProfile = null,
}) {
  const rows = []
  for (const ctx of contexts) {
    for (const quant of kvQuants) {
      rows.push(estimateVram({
        model,
        context: ctx,
        kvQuant: quant,
        vramGb,
        overheadGb,
        kvProfile,
      }))
    }
  }
  return rows
}
