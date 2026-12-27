// Hardware-tier model recommender built on top of catalog metadata and VRAM estimates.
import { KV_QUANTS, estimateVram, normalizeKvQuant, parseContextLength, round2 } from './vram.mjs'

export const VALID_TASKS = Object.freeze(['coding', 'reasoning', 'turkish', 'general', 'fast'])
export const DEFAULT_RECOMMEND_CONTEXT = 8192

const QUANT_SCORES = Object.freeze({
  f16: 10,
  fp16: 10,
  q8_0: 9,
  q6_k: 8,
  q5_k_m: 8,
  q4_k_m: 7,
  iq4_xs: 6,
  q4_0: 6,
  q3_k_m: 4,
  iq3_m: 4,
  q2_k: 1,
})

export function normalizeTask(task = 'general') {
  if (typeof task !== 'string') {
    throw new Error(`Invalid task "${task}". Allowed: ${VALID_TASKS.join(', ')}.`)
  }
  const key = task.trim().toLowerCase()
  if (!VALID_TASKS.includes(key)) {
    throw new Error(`Invalid task "${task}". Allowed: ${VALID_TASKS.join(', ')}.`)
  }
  return key
}

function getQuantScore(quantization = '') {
  const key = String(quantization).trim().toLowerCase()
  return QUANT_SCORES[key] ?? 3
}

function scoreModel(model, vram, task, effectiveContext) {
  const caps = Array.isArray(model.capabilities) ? model.capabilities : []
  const capIndex = caps.indexOf(task)
  let taskScore = 0
  if (capIndex === 0) {
    taskScore = 40
  } else if (capIndex > 0) {
    taskScore = 30
  } else if (task === 'general' || caps.includes('general')) {
    taskScore = 12
  }

  let qualityScore = 0
  if (task === 'fast') {
    qualityScore = Math.max(0, Math.round(42 - model.size_gb * 3.2))
  } else {
    const paramsB = typeof model.params_b === 'number' && model.params_b > 0 ? model.params_b : 4
    const sizeScore = Math.min(28, Math.round(Math.log2(paramsB + 1) * 5.8))
    qualityScore = sizeScore + getQuantScore(model.quantization)
  }

  let marginScore = 0
  if (vram.marginGb >= 4) {
    marginScore = 15
  } else if (vram.marginGb >= 2) {
    marginScore = 12
  } else if (vram.marginGb >= 1) {
    marginScore = 9
  } else if (vram.marginGb >= 0) {
    marginScore = 5
  } else {
    marginScore = -Math.min(20, Math.round(Math.abs(vram.marginGb) * 2))
  }

  let contextScore = 2
  if (task === 'fast') {
    contextScore = model.context_default >= effectiveContext ? 5 : 2
  } else if (model.context_default >= effectiveContext) {
    contextScore = 10
  } else if (model.context_source === 'tag-suffix' && model.context_default >= Math.min(effectiveContext, 32768)) {
    contextScore = 5
  }

  const totalScore = taskScore + qualityScore + marginScore + contextScore
  return { taskScore, qualityScore, marginScore, contextScore, totalScore }
}

function buildRationale(model, vram, task, effectiveContext, capIndex) {
  const parts = []
  if (capIndex === 0) {
    parts.push(`Primary ${task} fit`)
  } else if (capIndex > 0) {
    parts.push(`Supports ${task}`)
  } else {
    parts.push(`General fallback for ${task}`)
  }

  if (model.local_alias && model.alias_of) {
    parts.push('local alias tag')
  }

  if (model.context_source === 'tag-suffix' && model.context_default >= effectiveContext) {
    parts.push(`configured up to ${model.context_default} ctx`)
  }

  if (vram.status === 'fits') {
    parts.push(`fits ${vram.vramGb} GB VRAM comfortably (+${vram.marginGb} GB margin)`)
  } else if (vram.status === 'tight') {
    parts.push(`tight fit in ${vram.vramGb} GB VRAM (+${vram.marginGb} GB margin)`)
  } else {
    parts.push(`needs ~${vram.offloadGb} GB CPU offload (${vram.estimatedGpuPct}% on GPU)`)
  }

  return `${parts.join('; ')} at ${effectiveContext} ctx (${vram.kvQuant}).`
}

function findKvQuantHint(model, vramGb, context, currentQuant, overheadGb) {
  const currentIdx = KV_QUANTS.indexOf(currentQuant)
  for (let i = currentIdx + 1; i < KV_QUANTS.length; i += 1) {
    const candidateQuant = KV_QUANTS[i]
    const est = estimateVram({ model, context, kvQuant: candidateQuant, vramGb, overheadGb })
    if (est.fitsInVram) {
      return {
        kvQuant: candidateQuant,
        totalGb: est.totalGb,
        marginGb: est.marginGb,
        status: est.status,
      }
    }
  }
  return null
}

export function recommendModels({
  models,
  vramGb,
  task = 'general',
  context = DEFAULT_RECOMMEND_CONTEXT,
  kvQuant = 'f16',
  overheadGb = null,
  includeOffload = false,
  limit = 10,
  uniqueWeights = false,
}) {
  if (!Array.isArray(models) || !models.length) {
    throw new Error('Models list must be a non-empty array.')
  }
  if (typeof vramGb !== 'number' || !Number.isFinite(vramGb) || vramGb <= 0) {
    throw new Error(`Invalid VRAM "${vramGb}". Expected a positive number in GB.`)
  }
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new Error(`Invalid limit "${limit}". Expected a positive integer.`)
  }

  const normalizedTask = normalizeTask(task)
  const effectiveContext = context === null || context === undefined
    ? DEFAULT_RECOMMEND_CONTEXT
    : parseContextLength(context)
  const normalizedQuant = normalizeKvQuant(kvQuant)

  const evaluated = models.map((model) => {
    const vram = estimateVram({
      model,
      context: effectiveContext,
      kvQuant: normalizedQuant,
      vramGb,
      overheadGb,
    })
    const scores = scoreModel(model, vram, normalizedTask, effectiveContext)
    const capIndex = (Array.isArray(model.capabilities) ? model.capabilities : []).indexOf(normalizedTask)
    const rationale = buildRationale(model, vram, normalizedTask, effectiveContext, capIndex)
    const kvQuantHint = !vram.fitsInVram
      ? findKvQuantHint(model, vramGb, effectiveContext, normalizedQuant, overheadGb)
      : null
    return {
      tag: model.tag,
      family: model.family,
      params: model.params,
      quantization: model.quantization,
      size_gb: model.size_gb,
      capabilities: model.capabilities,
      canonical_group: model.alias_of || model.tag,
      score: scores.totalScore,
      scores,
      vram,
      rationale,
      kvQuantHint,
    }
  })

  evaluated.sort((a, b) => (
    b.score - a.score
    || b.vram.marginGb - a.vram.marginGb
    || a.size_gb - b.size_gb
    || a.tag.localeCompare(b.tag)
  ))

  let pool = evaluated
  if (uniqueWeights) {
    const seenGroups = new Set()
    pool = evaluated.filter((item) => {
      if (seenGroups.has(item.canonical_group)) return false
      seenGroups.add(item.canonical_group)
      return true
    })
  }

  const compatible = pool.filter((item) => item.vram.fitsInVram)
  const offloadCandidates = pool.filter((item) => !item.vram.fitsInVram)
  const selected = (includeOffload ? pool : compatible).slice(0, limit).map((item, idx) => ({
    rank: idx + 1,
    tag: item.tag,
    family: item.family,
    params: item.params,
    quantization: item.quantization,
    size_gb: item.size_gb,
    score: item.score,
    scores: item.scores,
    status: item.vram.status,
    fitsInVram: item.vram.fitsInVram,
    totalGb: item.vram.totalGb,
    marginGb: item.vram.marginGb,
    offloadGb: item.vram.offloadGb,
    estimatedGpuPct: item.vram.estimatedGpuPct,
    rationale: item.rationale,
    kvQuantHint: item.kvQuantHint,
  }))

  const kvQuantHints = offloadCandidates
    .filter((item) => item.kvQuantHint !== null)
    .slice(0, 5)
    .map((item) => ({
      tag: item.tag,
      fromKvQuant: normalizedQuant,
      suggestedKvQuant: item.kvQuantHint.kvQuant,
      totalGb: item.kvQuantHint.totalGb,
      marginGb: round2(item.kvQuantHint.marginGb),
      status: item.kvQuantHint.status,
    }))

  return {
    vramGb,
    task: normalizedTask,
    context: effectiveContext,
    kvQuant: normalizedQuant,
    includeOffload,
    uniqueWeights,
    recommendations: selected,
    compatibleCount: compatible.length,
    offloadCount: offloadCandidates.length,
    kvQuantHints,
  }
}
