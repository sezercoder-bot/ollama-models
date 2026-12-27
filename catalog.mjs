// Structured catalog CLI, VRAM/KV-cache calculator, and hardware-tier recommender.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  CONTEXT_PRESETS,
  KV_QUANTS,
  estimateMatrix,
  estimateVram,
  normalizeKvQuant,
  parseContextLength,
} from './vram.mjs'
import { DEFAULT_RECOMMEND_CONTEXT, VALID_TASKS, recommendModels } from './recommend.mjs'

const MODULE_DIR = dirname(fileURLToPath(import.meta.url))
export const DEFAULT_CATALOG_PATH = join(MODULE_DIR, 'catalog.json')
export const DEFAULT_README_PATH = join(MODULE_DIR, 'README.md')

export function loadCatalog(catalogPath = DEFAULT_CATALOG_PATH) {
  const data = JSON.parse(readFileSync(catalogPath, 'utf8'))
  if (!data || typeof data !== 'object' || !Array.isArray(data.models)) {
    throw new Error(`Invalid catalog JSON in ${catalogPath}: missing "models" array.`)
  }
  return data
}

export function parseReadmeSnapshot(markdown) {
  if (typeof markdown !== 'string') {
    throw new Error('Expected Markdown string.')
  }
  const lines = markdown.split(/\r?\n/)
  const headerIdx = lines.findIndex((line) => /^\|\s*Installed tag\s*\|\s*Size\s*\|$/i.test(line.trim()))
  if (headerIdx === -1) {
    throw new Error('Could not find "| Installed tag | Size |" snapshot table in README.md.')
  }
  const entries = []
  for (let i = headerIdx + 2; i < lines.length; i += 1) {
    const trimmed = lines[i].trim()
    if (!trimmed.startsWith('|')) break
    const match = trimmed.match(/^\|\s*`([^`]+)`\s*\|\s*(\d+(?:\.\d+)?)\s*GB\s*\|$/i)
    if (!match) {
      throw new Error(`Malformed snapshot row at line ${i + 1}: "${trimmed}"`)
    }
    entries.push({ tag: match[1], size_gb: Number(match[2]) })
  }
  if (!entries.length) {
    throw new Error('Snapshot table in README.md contains no model rows.')
  }
  return entries
}

export function verifyCatalogMatchesReadme(catalog, readmeMarkdown) {
  const readmeRows = parseReadmeSnapshot(readmeMarkdown)
  const catalogRows = catalog.models.map((m) => ({ tag: m.tag, size_gb: m.size_gb }))
  const issues = []
  if (readmeRows.length !== catalogRows.length) {
    issues.push(`Row count mismatch: README has ${readmeRows.length}, catalog has ${catalogRows.length}.`)
  }
  const count = Math.min(readmeRows.length, catalogRows.length)
  for (let i = 0; i < count; i += 1) {
    if (readmeRows[i].tag !== catalogRows[i].tag) {
      issues.push(`Row ${i + 1} tag mismatch: README="${readmeRows[i].tag}" vs catalog="${catalogRows[i].tag}".`)
    }
    if (readmeRows[i].size_gb !== catalogRows[i].size_gb) {
      issues.push(`Row ${i + 1} size mismatch for "${readmeRows[i].tag}": README=${readmeRows[i].size_gb} vs catalog=${catalogRows[i].size_gb}.`)
    }
  }
  return { ok: issues.length === 0, count: readmeRows.length, issues }
}

export function filterModels(models, { family = null, quant = null, task = null, maxSize = null } = {}) {
  return models.filter((m) => {
    if (family && m.family.toLowerCase() !== family.toLowerCase()) return false
    if (quant && m.quantization.toLowerCase() !== quant.toLowerCase()) return false
    if (task && !(m.capabilities || []).map((c) => c.toLowerCase()).includes(task.toLowerCase())) return false
    if (maxSize !== null && maxSize !== undefined && m.size_gb > maxSize) return false
    return true
  })
}

export function findModel(models, query) {
  if (!query || !query.trim()) throw new Error('Model tag or substring is required.')
  const exact = models.find((m) => m.tag === query)
  if (exact) return exact
  const q = query.toLowerCase()
  const matches = models.filter((m) => m.tag.toLowerCase().includes(q))
  if (matches.length === 1) return matches[0]
  if (matches.length > 1) {
    throw new Error(`Ambiguous model query "${query}". Matches:\n  - ${matches.map((m) => m.tag).join('\n  - ')}`)
  }
  throw new Error(`No model found matching "${query}".`)
}

function padRight(value, width) {
  const str = String(value)
  return str.length >= width ? str : str + ' '.repeat(width - str.length)
}

function padLeft(value, width) {
  const str = String(value)
  return str.length >= width ? str : ' '.repeat(width - str.length) + str
}

export function formatCatalogTable(models) {
  if (!models.length) return 'No matching models.\n'
  const tagWidth = Math.max(36, ...models.map((m) => m.tag.length))
  const totalWidth = tagWidth + 60
  const lines = [
    `${padRight('Tag', tagWidth)} ${padRight('Fam', 8)} ${padRight('Params', 6)} ${padRight('Quant', 7)} ${padLeft('Size', 7)} ${padLeft('Ctx', 7)}  Tasks`,
    '-'.repeat(totalWidth),
  ]
  for (const m of models) {
    lines.push(
      `${padRight(m.tag, tagWidth)} ${padRight(m.family, 8)} ${padRight(m.params, 6)} ${padRight(m.quantization, 7)} ${padLeft(m.size_gb + 'GB', 7)} ${padLeft(m.context_default, 7)}  ${(m.capabilities || []).join(',')}`,
    )
  }
  return lines.join('\n') + '\n'
}

export function formatVramTable(rows) {
  if (!rows.length) return 'No VRAM estimates.\n'
  const hasVram = rows[0].vramGb !== null
  const header = `${padRight('Model', 44)} ${padLeft('Ctx', 7)} ${padRight('KV', 5)} ${padLeft('Weights', 8)} ${padLeft('KVCache', 8)} ${padLeft('Overhd', 7)} ${padLeft('Total', 8)}`
    + (hasVram ? ` ${padLeft('Margin', 8)}  Status` : '')
  const lines = [header, '-'.repeat(header.length + (hasVram ? 14 : 0))]
  for (const r of rows) {
    const shortTag = r.tag.length > 44 ? r.tag.slice(0, 41) + '...' : r.tag
    let row = `${padRight(shortTag, 44)} ${padLeft(r.context, 7)} ${padRight(r.kvQuant, 5)} ${padLeft(r.weightsGb.toFixed(2) + 'G', 8)} ${padLeft(r.kvCacheGb.toFixed(2) + 'G', 8)} ${padLeft(r.overheadGb.toFixed(2) + 'G', 7)} ${padLeft(r.totalGb.toFixed(2) + 'G', 8)}`
    if (hasVram) {
      const marginStr = `${r.marginGb >= 0 ? '+' : ''}${r.marginGb.toFixed(2)}G`
      const statusStr = r.fitsInVram
        ? r.status
        : `partial-offload (${r.offloadGb.toFixed(2)}G CPU, ${r.estimatedGpuPct}% GPU)`
      row += ` ${padLeft(marginStr, 8)}  ${statusStr}`
    }
    lines.push(row)
  }
  lines.push('')
  lines.push('Note: KV-cache estimates use 2 * layers * kv_heads * head_dim * context * block_bytes / 1024^3 (estimated-by-scale profile unless overridden).')
  return lines.join('\n') + '\n'
}

export function formatRecommendation(result) {
  const lines = [
    `Recommendations for ${result.vramGb} GB VRAM | task=${result.task} | context=${result.context} | kv=${result.kvQuant}`,
    `Compatible: ${result.compatibleCount} | Requires CPU offload: ${result.offloadCount}`,
    '',
  ]
  if (!result.recommendations.length) {
    lines.push('No models fit completely in VRAM under these settings.')
  } else {
    for (const item of result.recommendations) {
      const marginStr = `${item.marginGb >= 0 ? '+' : ''}${item.marginGb.toFixed(2)} GB`
      lines.push(
        `#${item.rank}  [score ${item.score}] ${item.tag}`,
      )
      lines.push(
        `    ${item.params} ${item.quantization} | est ${item.totalGb.toFixed(2)} GB (margin ${marginStr}) | ${item.status} | ${item.rationale}`,
      )
    }
  }
  if (result.kvQuantHints.length) {
    lines.push('')
    lines.push('KV-cache quantization tips for larger models:')
    for (const hint of result.kvQuantHints) {
      lines.push(`  - ${hint.tag}: ${hint.fromKvQuant} -> ${hint.suggestedKvQuant} (${hint.totalGb.toFixed(2)} GB, margin +${hint.marginGb.toFixed(2)} GB)`)
    }
  }
  return lines.join('\n') + '\n'
}

function parseListOption(raw, parser) {
  return String(raw).split(',').map((item) => item.trim()).filter(Boolean).map(parser)
}

function printHelp() {
  process.stdout.write(`Usage: node catalog.mjs <command> [options]

Commands:
  list                               List models from catalog.json
    [--family F] [--quant Q] [--task T] [--max-size GB] [--json]

  show <tag-or-substring>            Show detailed metadata for one model
    [--json]

  vram <tag-or-substring|--all>      Estimate weights + KV cache + runtime overhead
    [--context 4k,8k,32k,131k]       Context length(s), comma-separated (default: 4k,8k,16k,32k,64k,131072)
    [--kv-quant f16,q8_0,q4_0]       KV cache quant mode(s), comma-separated (default: f16,q8_0,q4_0)
    [--vram <GB>]                    Target GPU VRAM to flag fits-in-VRAM vs partial offload
    [--overhead <GB>]                Override runtime scratch overhead in GB
    [--layers N --kv-heads N --head-dim N]  Override KV profile architecture params
    [--json]

  recommend                          Rank models for a VRAM budget and task
    --vram <GB>                      Available GPU VRAM in GB (required)
    --task <${VALID_TASKS.join('|')}>
    [--context <N>]                  Effective context length (default: ${DEFAULT_RECOMMEND_CONTEXT})
    [--kv-quant <f16|q8_0|q4_0>]     KV cache quantization (default: f16)
    [--overhead <GB>]                Override runtime scratch overhead in GB
    [--include-offload]              Include partial CPU offload models
    [--unique]                       Deduplicate local aliases sharing upstream weights
    [--limit <N>]                    Max results (default: 10)
    [--json]

  verify-readme                      Verify catalog.json matches README.md snapshot table
    [--readme <file>] [--catalog <file>]

Global options:
  --catalog <file>                   Path to catalog.json (default: catalog.json)
  -h, --help                         Show this help text
`)
}

function parseFlags(argv) {
  const positionals = []
  const flags = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '-h' || arg === '--help') {
      flags.help = true
    } else if (arg.startsWith('--')) {
      const key = arg.slice(2)
      const booleanFlags = new Set(['json', 'all', 'include-offload', 'unique', 'help'])
      if (booleanFlags.has(key)) {
        flags[key] = true
      } else {
        if (i + 1 >= argv.length) throw new Error(`Missing value for --${key}`)
        i += 1
        flags[key] = argv[i]
      }
    } else {
      positionals.push(arg)
    }
  }
  return { positionals, flags }
}

function parsePositiveNumber(value, name) {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error(`Invalid --${name} "${value}". Expected a positive number.`)
  }
  return num
}

function parseNonNegativeNumber(value, name) {
  const num = Number(value)
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(`Invalid --${name} "${value}". Expected a non-negative number.`)
  }
  return num
}

function runCli(argv) {
  const [command, ...rest] = argv
  if (!command || command === '-h' || command === '--help') {
    printHelp()
    return
  }

  const { positionals, flags } = parseFlags(rest)
  if (flags.help) {
    printHelp()
    return
  }

  const catalogPath = flags.catalog || DEFAULT_CATALOG_PATH
  const catalog = loadCatalog(catalogPath)

  if (command === 'list') {
    const maxSize = flags['max-size'] !== undefined ? parsePositiveNumber(flags['max-size'], 'max-size') : null
    const filtered = filterModels(catalog.models, {
      family: flags.family || null,
      quant: flags.quant || null,
      task: flags.task || null,
      maxSize,
    })
    if (flags.json) {
      process.stdout.write(JSON.stringify(filtered, null, 2) + '\n')
    } else {
      process.stdout.write(formatCatalogTable(filtered))
    }
    return
  }

  if (command === 'show') {
    const model = findModel(catalog.models, positionals[0])
    if (flags.json) {
      process.stdout.write(JSON.stringify(model, null, 2) + '\n')
    } else {
      const lines = [
        `Tag:           ${model.tag}`,
        `Family:        ${model.family}`,
        `Params:        ${model.params} (${model.params_b}B class)`,
        `Quantization:  ${model.quantization}${model.quantization_inferred ? ' (inferred)' : ''}`,
        `Size:          ${model.size_gb} GB`,
        `Default ctx:   ${model.context_default} (${model.context_source})`,
        `Capabilities:  ${model.capabilities.join(', ')}`,
        `Local alias:   ${model.local_alias ? 'yes' : 'no'}${model.alias_of ? ` -> ${model.alias_of}` : ''}`,
        `KV profile:    layers=${model.kv_profile.layers}, kv_heads=${model.kv_profile.kv_heads}, head_dim=${model.kv_profile.head_dim} (${model.kv_profile.source})`,
        `Notes:         ${model.notes}`,
      ]
      process.stdout.write(lines.join('\n') + '\n')
    }
    return
  }

  if (command === 'vram') {
    const contexts = flags.context
      ? parseListOption(flags.context, parseContextLength)
      : (flags.all ? [8192] : CONTEXT_PRESETS.filter((c) => c <= 131072))
    const kvQuants = flags['kv-quant']
      ? parseListOption(flags['kv-quant'], normalizeKvQuant)
      : (flags.all ? ['f16'] : KV_QUANTS)
    const vramGb = flags.vram !== undefined ? parsePositiveNumber(flags.vram, 'vram') : null
    const overheadGb = flags.overhead !== undefined ? parseNonNegativeNumber(flags.overhead, 'overhead') : null

    const hasOverride = flags.layers !== undefined || flags['kv-heads'] !== undefined || flags['head-dim'] !== undefined
    let kvProfile = null
    if (hasOverride) {
      if (flags.layers === undefined || flags['kv-heads'] === undefined || flags['head-dim'] === undefined) {
        throw new Error('Specify all three of --layers, --kv-heads, and --head-dim when overriding KV profile.')
      }
      kvProfile = {
        layers: Number(flags.layers),
        kv_heads: Number(flags['kv-heads']),
        head_dim: Number(flags['head-dim']),
        source: 'cli-override',
      }
    }

    let rows
    if (flags.all || positionals[0] === '--all') {
      rows = []
      for (const model of catalog.models) {
        for (const ctx of contexts) {
          for (const quant of kvQuants) {
            rows.push(estimateVram({ model, context: ctx, kvQuant: quant, vramGb, overheadGb, kvProfile }))
          }
        }
      }
    } else {
      const model = findModel(catalog.models, positionals[0])
      rows = estimateMatrix({ model, contexts, kvQuants, vramGb, overheadGb, kvProfile })
    }

    if (flags.json) {
      process.stdout.write(JSON.stringify(rows, null, 2) + '\n')
    } else {
      process.stdout.write(formatVramTable(rows))
    }
    return
  }

  if (command === 'recommend') {
    if (flags.vram === undefined) throw new Error('--vram <GB> is required for recommend.')
    const vramGb = parsePositiveNumber(flags.vram, 'vram')
    const task = flags.task || 'general'
    const context = flags.context !== undefined ? parseContextLength(flags.context) : DEFAULT_RECOMMEND_CONTEXT
    const kvQuant = flags['kv-quant'] ? normalizeKvQuant(flags['kv-quant']) : 'f16'
    const overheadGb = flags.overhead !== undefined ? parseNonNegativeNumber(flags.overhead, 'overhead') : null
    const limit = flags.limit !== undefined ? Number(flags.limit) : 10
    const result = recommendModels({
      models: catalog.models,
      vramGb,
      task,
      context,
      kvQuant,
      overheadGb,
      includeOffload: Boolean(flags['include-offload']),
      uniqueWeights: Boolean(flags.unique),
      limit,
    })
    if (flags.json) {
      process.stdout.write(JSON.stringify(result, null, 2) + '\n')
    } else {
      process.stdout.write(formatRecommendation(result))
    }
    return
  }

  if (command === 'verify-readme') {
    const readmePath = flags.readme || DEFAULT_README_PATH
    const markdown = readFileSync(readmePath, 'utf8')
    const verification = verifyCatalogMatchesReadme(catalog, markdown)
    if (flags.json) {
      process.stdout.write(JSON.stringify(verification, null, 2) + '\n')
    } else if (verification.ok) {
      process.stdout.write(`OK: catalog.json matches README.md snapshot (${verification.count} models).\n`)
    } else {
      process.stderr.write(`MISMATCH:\n- ${verification.issues.join('\n- ')}\n`)
    }
    if (!verification.ok) process.exitCode = 1
    return
  }

  throw new Error(`Unknown command "${command}". Run with --help for usage.`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    runCli(process.argv.slice(2))
  } catch (err) {
    console.error(`Error: ${err.message}`)
    process.exitCode = 1
  }
}
