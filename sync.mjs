// Offline-first Ollama inventory parser, diff tool, and catalog/Markdown exporter.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'

const MODULE_DIR = dirname(fileURLToPath(import.meta.url))
const DEFAULT_CATALOG_PATH = join(MODULE_DIR, 'catalog.json')

const SIZE_MULTIPLIERS = Object.freeze({
  b: 1,
  kb: 1e3,
  mb: 1e6,
  gb: 1e9,
  tb: 1e12,
  kib: 1024,
  mib: 1024 ** 2,
  gib: 1024 ** 3,
  tib: 1024 ** 4,
})

function round2(value) {
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? 0 : rounded
}

export function formatOllamaSize(sizeGb) {
  if (typeof sizeGb !== 'number' || !Number.isFinite(sizeGb) || sizeGb < 0) {
    throw new Error(`Invalid size_gb: ${sizeGb}`)
  }
  if (sizeGb >= 10) {
    const rounded = Math.round(sizeGb * 10) / 10
    return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)} GB`
  }
  return `${(Math.round(sizeGb * 10) / 10).toFixed(1)} GB`
}

export function parseSizeToGb(raw) {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) throw new Error(`Invalid numeric size: ${raw}`)
    return round2(raw / 1e9)
  }
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error(`Invalid size string: "${raw}"`)
  }
  const match = raw.trim().match(/^(\d+(?:\.\d+)?)\s*(B|KB|MB|GB|TB|KiB|MiB|GiB|TiB)$/i)
  if (!match) {
    throw new Error(`Unrecognized size format: "${raw}"`)
  }
  const amount = Number(match[1])
  const unit = match[2].toLowerCase()
  const bytes = amount * SIZE_MULTIPLIERS[unit]
  return round2(bytes / 1e9)
}

export function parseOllamaList(text) {
  if (typeof text !== 'string') {
    throw new Error('Expected string input for ollama list text.')
  }
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const models = []
  const seen = new Set()

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (/^NAME\s+(?:ID\s+)?SIZE\b/i.test(line)) continue

    // Standard `ollama list`: NAME  ID  SIZE  MODIFIED
    const fullMatch = line.match(/^(\S+)\s+([0-9a-f]{6,64}|-)\s+(\d+(?:\.\d+)?\s*(?:B|KB|MB|GB|TB|KiB|MiB|GiB|TiB))(?:\s+(.*))?$/i)
    let entry = null
    if (fullMatch) {
      entry = {
        tag: fullMatch[1],
        id: fullMatch[2] === '-' ? null : fullMatch[2],
        size_gb: parseSizeToGb(fullMatch[3]),
        size_raw: fullMatch[3].trim(),
        modified: fullMatch[4] ? fullMatch[4].trim() : null,
        details: null,
      }
    } else {
      // Fallback 2-column format: TAG  SIZE
      const shortMatch = line.match(/^(\S+)\s+(\d+(?:\.\d+)?\s*(?:B|KB|MB|GB|TB|KiB|MiB|GiB|TiB))$/i)
      if (!shortMatch) {
        throw new Error(`Unable to parse ollama list line ${i + 1}: "${line}"`)
      }
      entry = {
        tag: shortMatch[1],
        id: null,
        size_gb: parseSizeToGb(shortMatch[2]),
        size_raw: shortMatch[2].trim(),
        modified: null,
        details: null,
      }
    }

    if (seen.has(entry.tag)) {
      throw new Error(`Duplicate model tag in ollama list input: "${entry.tag}"`)
    }
    seen.add(entry.tag)
    models.push(entry)
  }

  return models
}

export function parseApiTags(input) {
  const payload = typeof input === 'string' ? JSON.parse(input) : input
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.models)) {
    throw new Error('Invalid /api/tags JSON: expected an object with a "models" array.')
  }
  const seen = new Set()
  return payload.models.map((item, idx) => {
    const tag = typeof item?.name === 'string' && item.name.trim()
      ? item.name.trim()
      : typeof item?.model === 'string' && item.model.trim()
        ? item.model.trim()
        : null
    if (!tag) {
      throw new Error(`Invalid /api/tags entry at index ${idx}: missing "name" or "model".`)
    }
    if (seen.has(tag)) {
      throw new Error(`Duplicate model tag in /api/tags JSON: "${tag}"`)
    }
    seen.add(tag)
    if (typeof item.size !== 'number' || !Number.isFinite(item.size) || item.size < 0) {
      throw new Error(`Invalid /api/tags entry "${tag}": "size" must be a non-negative byte count.`)
    }
    return {
      tag,
      id: typeof item.digest === 'string' ? item.digest.slice(0, 12) : null,
      size_gb: parseSizeToGb(item.size),
      size_raw: `${item.size} B`,
      modified: typeof item.modified_at === 'string' ? item.modified_at : null,
      details: item.details && typeof item.details === 'object' ? item.details : null,
    }
  })
}

export function parseSnapshot(text, format = 'auto') {
  if (typeof text !== 'string') {
    throw new Error('Snapshot input must be a string.')
  }
  const fmt = String(format).trim().toLowerCase()
  const trimmed = text.trim()
  if (fmt === 'json' || (fmt === 'auto' && trimmed.startsWith('{'))) {
    return { format: 'json', models: parseApiTags(trimmed) }
  }
  if (fmt === 'text' || fmt === 'auto') {
    return { format: 'text', models: parseOllamaList(trimmed) }
  }
  throw new Error(`Invalid input format "${format}". Allowed: auto, text, json.`)
}

export function inferKvProfile(paramsB) {
  if (paramsB >= 24) return { layers: 64, kv_heads: 8, head_dim: 128, source: 'estimated-by-scale' }
  if (paramsB >= 12) return { layers: 40, kv_heads: 8, head_dim: 128, source: 'estimated-by-scale' }
  if (paramsB >= 8) return { layers: 32, kv_heads: 8, head_dim: 128, source: 'estimated-by-scale' }
  if (paramsB >= 6) return { layers: 28, kv_heads: 4, head_dim: 128, source: 'estimated-by-scale' }
  return { layers: 32, kv_heads: 4, head_dim: 128, source: 'estimated-by-scale' }
}

export function inferModelMetadata(entry) {
  const tag = entry.tag
  const details = entry.details || {}
  const lower = tag.toLowerCase()

  const paramMatch = String(details.parameter_size || '').match(/(\d+(?:\.\d+)?)\s*B/i)
    || tag.match(/(?:^|[-_:/])(e?\d+(?:\.\d+)?b)(?:[-_:/]|$)/i)
  const rawParams = paramMatch ? paramMatch[1].toUpperCase() : null
  const params = rawParams ? (rawParams.endsWith('B') ? rawParams : `${rawParams}B`) : 'unknown'
  const numericParamMatch = params.match(/(\d+(?:\.\d+)?)/)
  const paramsB = numericParamMatch ? Number(numericParamMatch[1]) : Math.max(1, Math.round(entry.size_gb / 0.7))

  const quantMatch = String(details.quantization_level || '').trim()
    || tag.match(/[:_-]((?:IQ|Q)\d(?:_[A-Z0-9]+)*|F16|FP16|BF16)/i)?.[1]
    || ''
  const quantization = quantMatch ? quantMatch.toUpperCase().replace(/-/g, '_') : 'unknown'

  let family = typeof details.family === 'string' && details.family.trim()
    ? details.family.trim().toLowerCase()
    : 'unknown'
  if (family === 'unknown') {
    const familyMatch = lower.match(/(qwen\d+(?:\.\d+)?|gemma\d*|llama\d+(?:\.\d+)?|mistral|phi\d*|deepseek|bimo|fable)/)
    if (familyMatch) family = familyMatch[1]
  }

  const ctxMatch = tag.match(/[-_](16384|32768|65536|131072|262144|524288|1048576)(?:[:]|$)/)
  const contextDefault = ctxMatch ? Number(ctxMatch[1]) : 4096
  const contextSource = ctxMatch ? 'tag-suffix' : 'ollama-default'

  const capabilities = ['general']
  if (/code|coder|kodcu/.test(lower)) capabilities.unshift('coding')
  if (entry.size_gb <= 5.0) capabilities.unshift('fast')

  return {
    tag,
    params,
    params_b: paramsB,
    quantization,
    quantization_inferred: quantization === 'unknown',
    family,
    size_gb: entry.size_gb,
    context_default: contextDefault,
    context_source: contextSource,
    capabilities: [...new Set(capabilities)],
    alias_of: null,
    local_alias: !tag.startsWith('hf.co/'),
    kv_profile: inferKvProfile(paramsB),
    notes: 'Auto-inferred by sync.mjs from offline snapshot; review capabilities and kv_profile manually.',
  }
}

export function diffInventories(baselineModels, incomingModels, { toleranceGb = 0.05 } = {}) {
  if (!Array.isArray(baselineModels) || !Array.isArray(incomingModels)) {
    throw new Error('baselineModels and incomingModels must be arrays.')
  }
  if (typeof toleranceGb !== 'number' || !Number.isFinite(toleranceGb) || toleranceGb < 0) {
    throw new Error(`Invalid toleranceGb: ${toleranceGb}`)
  }

  const baseMap = new Map(baselineModels.map((m) => [m.tag, m]))
  const nextMap = new Map(incomingModels.map((m) => [m.tag, m]))

  const added = []
  const removed = []
  const changed = []
  const unchanged = []

  for (const [tag, next] of nextMap.entries()) {
    const prev = baseMap.get(tag)
    if (!prev) {
      added.push({ tag, size_gb: next.size_gb, modified: next.modified ?? null, details: next.details ?? null })
      continue
    }
    const deltaGb = round2(next.size_gb - prev.size_gb)
    if (Math.abs(deltaGb) > toleranceGb) {
      changed.push({
        tag,
        old_size_gb: prev.size_gb,
        new_size_gb: next.size_gb,
        delta_gb: deltaGb,
      })
    } else {
      unchanged.push({ tag, size_gb: prev.size_gb })
    }
  }

  for (const [tag, prev] of baseMap.entries()) {
    if (!nextMap.has(tag)) {
      removed.push({ tag, size_gb: prev.size_gb })
    }
  }

  const byTag = (a, b) => a.tag.localeCompare(b.tag)
  added.sort(byTag)
  removed.sort(byTag)
  changed.sort(byTag)
  unchanged.sort(byTag)

  return {
    hasDiff: added.length > 0 || removed.length > 0 || changed.length > 0,
    toleranceGb,
    counts: {
      baseline: baselineModels.length,
      incoming: incomingModels.length,
      added: added.length,
      removed: removed.length,
      changed: changed.length,
      unchanged: unchanged.length,
    },
    added,
    removed,
    changed,
    unchanged,
  }
}

export function buildUpdatedCatalog(baseCatalog, incomingModels, { snapshotDate = null } = {}) {
  const baseMap = new Map((baseCatalog.models || []).map((m) => [m.tag, m]))
  const updatedModels = incomingModels.map((entry) => {
    const existing = baseMap.get(entry.tag)
    if (existing) {
      return {
        ...existing,
        size_gb: entry.size_gb,
      }
    }
    return inferModelMetadata(entry)
  })
  return {
    ...baseCatalog,
    snapshot_date: snapshotDate || baseCatalog.snapshot_date,
    models: updatedModels,
  }
}

export function renderMarkdownTable(models) {
  const lines = [
    '| Installed tag | Size |',
    '| --- | ---: |',
  ]
  for (const model of models) {
    lines.push(`| \`${model.tag}\` | ${formatOllamaSize(model.size_gb)} |`)
  }
  return lines.join('\n') + '\n'
}

export function renderDiffText(diff) {
  const lines = [
    `Inventory diff (tolerance ${diff.toleranceGb} GB): +${diff.counts.added} added, -${diff.counts.removed} removed, ~${diff.counts.changed} changed, =${diff.counts.unchanged} unchanged`,
  ]
  for (const item of diff.added) {
    lines.push(`  + ${item.tag} (${formatOllamaSize(item.size_gb)})`)
  }
  for (const item of diff.removed) {
    lines.push(`  - ${item.tag} (${formatOllamaSize(item.size_gb)})`)
  }
  for (const item of diff.changed) {
    const sign = item.delta_gb > 0 ? '+' : ''
    lines.push(`  ~ ${item.tag} (${formatOllamaSize(item.old_size_gb)} -> ${formatOllamaSize(item.new_size_gb)}, ${sign}${item.delta_gb} GB)`)
  }
  if (!diff.hasDiff) {
    lines.push('  No changes detected.')
  }
  return lines.join('\n') + '\n'
}

function printHelp() {
  process.stdout.write(`Usage: node sync.mjs [options] [input-file|-]

Compare an offline Ollama inventory snapshot (\`ollama list\` text or \`/api/tags\` JSON)
against catalog.json and optionally export an updated Markdown table or catalog JSON.

Options:
  --input <file>           Snapshot file path (use - for stdin)
  --stdin                  Read snapshot from stdin
  --catalog <file>         Baseline catalog JSON (default: catalog.json)
  --format <mode>          Input format: auto | text | json (default: auto)
  --format-out <mode>      Output mode: diff | json | markdown | catalog (default: diff)
  --output <file>          Write output to file instead of stdout
  --tolerance <GB>         Size diff tolerance in GB (default: 0.05)
  --date <YYYY-MM-DD>      Snapshot date override when using --format-out catalog
  --fail-on-diff           Exit with code 2 if any change is detected
  --json                   Shorthand for --format-out json
  -h, --help               Show this help text
`)
}

function parseArgs(argv) {
  const opts = {
    input: null,
    stdin: false,
    catalog: DEFAULT_CATALOG_PATH,
    format: 'auto',
    formatOut: 'diff',
    output: null,
    tolerance: 0.05,
    date: null,
    failOnDiff: false,
    help: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${arg}`)
      i += 1
      return argv[i]
    }
    if (arg === '-h' || arg === '--help') opts.help = true
    else if (arg === '--input') opts.input = next()
    else if (arg === '--stdin') opts.stdin = true
    else if (arg === '--catalog') opts.catalog = next()
    else if (arg === '--format') opts.format = next()
    else if (arg === '--format-out') opts.formatOut = next().toLowerCase()
    else if (arg === '--output') opts.output = next()
    else if (arg === '--tolerance') opts.tolerance = Number(next())
    else if (arg === '--date') opts.date = next()
    else if (arg === '--fail-on-diff') opts.failOnDiff = true
    else if (arg === '--json') opts.formatOut = 'json'
    else if (arg === '-') opts.stdin = true
    else if (!arg.startsWith('-') && !opts.input) opts.input = arg
    else throw new Error(`Unknown option: ${arg}`)
  }
  return opts
}

function runCli(argv) {
  const opts = parseArgs(argv)
  if (opts.help) {
    printHelp()
    return
  }

  let rawInput = ''
  if (opts.stdin || opts.input === '-') {
    rawInput = readFileSync(0, 'utf8')
  } else if (opts.input) {
    rawInput = readFileSync(opts.input, 'utf8')
  } else {
    throw new Error('Provide an input fixture file (--input <file>) or --stdin.')
  }

  const baseCatalog = JSON.parse(readFileSync(opts.catalog, 'utf8'))
  const parsed = parseSnapshot(rawInput, opts.format)
  const diff = diffInventories(baseCatalog.models || [], parsed.models, { toleranceGb: opts.tolerance })

  let rendered = ''
  if (opts.formatOut === 'diff') {
    rendered = renderDiffText(diff)
  } else if (opts.formatOut === 'json') {
    rendered = JSON.stringify({ inputFormat: parsed.format, ...diff }, null, 2) + '\n'
  } else if (opts.formatOut === 'markdown') {
    rendered = renderMarkdownTable(parsed.models)
  } else if (opts.formatOut === 'catalog') {
    const updated = buildUpdatedCatalog(baseCatalog, parsed.models, { snapshotDate: opts.date })
    rendered = JSON.stringify(updated, null, 2) + '\n'
  } else {
    throw new Error(`Invalid --format-out "${opts.formatOut}". Allowed: diff, json, markdown, catalog.`)
  }

  if (opts.output) {
    writeFileSync(opts.output, rendered, 'utf8')
    process.stderr.write(`Wrote ${opts.formatOut} output to ${opts.output}\n`)
  } else {
    process.stdout.write(rendered)
  }

  if (opts.failOnDiff && diff.hasDiff) {
    process.exitCode = 2
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    runCli(process.argv.slice(2))
  } catch (err) {
    console.error(`Error: ${err.message}`)
    process.exitCode = 1
  }
}
