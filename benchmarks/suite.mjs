import {readdirSync, readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {dirname, join} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'

const BENCHMARKS_DIR = dirname(fileURLToPath(import.meta.url))
export const ALLOWED_KEYS = new Set(['id', 'prompt', 'expected', 'match'])
export const KEBAB_ID_RE = /^[a-z0-9-]+$/

export function combine(sources) {
  const seen = new Set(), lines = []
  for (const source of sources) {
    for (const line of source.split(/\r?\n/).filter(s => s.trim())) {
      const row = JSON.parse(line)
      if (!['id','prompt','expected'].every(k => typeof row?.[k] === 'string' && row[k].trim())
        || row.id !== row.id.trim() || seen.has(row.id) ||
        (row.match !== undefined && row.match !== 'exact')) throw Error('Invalid or duplicate exact case')
      seen.add(row.id)
      lines.push(JSON.stringify({id:row.id,prompt:row.prompt,expected:row.expected}))
    }
  }
  if (!lines.length) throw Error('Empty suite')
  const data = lines.join('\n') + '\n'
  return {data, count:lines.length, digest:createHash('sha256').update(data).digest('hex')}
}

export function validateSuite(namedSources) {
  const errors = []
  const globalIds = new Set()
  const suites = []

  if (!Array.isArray(namedSources) || !namedSources.length) {
    return {ok: false, totalCases: 0, suites: [], errors: ['No benchmark suites provided.']}
  }

  for (const {name, content} of namedSources) {
    const lines = String(content).split(/\r?\n/).filter(s => s.trim())
    if (!lines.length) {
      errors.push(`${name}: suite must not be empty`)
      suites.push({name, count: 0})
      continue
    }
    let count = 0
    for (const [index, line] of lines.entries()) {
      const loc = `${name}:${index + 1}`
      let row
      try {
        row = JSON.parse(line)
      } catch (err) {
        errors.push(`${loc}: invalid JSON (${err.message})`)
        continue
      }
      if (typeof row !== 'object' || row === null || Array.isArray(row)) {
        errors.push(`${loc}: row must be a JSON object`)
        continue
      }
      for (const key of Object.keys(row)) {
        if (!ALLOWED_KEYS.has(key)) {
          errors.push(`${loc}: unexpected key "${key}"`)
        }
      }
      for (const field of ['id', 'prompt', 'expected']) {
        if (typeof row[field] !== 'string') {
          errors.push(`${loc}: "${field}" must be a string`)
        } else if (!row[field].trim()) {
          errors.push(`${loc}: "${field}" must be non-empty`)
        }
      }
      if (typeof row.id === 'string') {
        if (row.id !== row.id.trim()) {
          errors.push(`${loc}: "id" must not have surrounding whitespace`)
        } else if (!KEBAB_ID_RE.test(row.id)) {
          errors.push(`${loc}: "id" must be kebab-case (/^[a-z0-9-]+$/)`)
        } else if (globalIds.has(row.id)) {
          errors.push(`${loc}: duplicate case id "${row.id}" across suites`)
        } else {
          globalIds.add(row.id)
        }
      }
      if (row.match !== undefined && row.match !== 'exact') {
        errors.push(`${loc}: "match" must be "exact"`)
      }
      count += 1
    }
    suites.push({name, count})
  }

  return {
    ok: errors.length === 0,
    totalCases: suites.reduce((sum, s) => sum + s.count, 0),
    suites,
    errors,
  }
}

export function discoverDefaultSuites(dir = BENCHMARKS_DIR) {
  return readdirSync(dir)
    .filter(f => f.endsWith('.jsonl'))
    .sort()
    .map(f => join(dir, f))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const rawArgs = process.argv.slice(2)
    if (rawArgs[0] === '--validate') {
      const jsonOut = rawArgs.includes('--json')
      const explicitFiles = rawArgs.slice(1).filter(a => a !== '--json')
      const files = explicitFiles.length ? explicitFiles : discoverDefaultSuites()
      const namedSources = files.map(f => ({name: f, content: readFileSync(f, 'utf8')}))
      const report = validateSuite(namedSources)
      if (jsonOut) {
        process.stdout.write(JSON.stringify(report, null, 2) + '\n')
      } else if (report.ok) {
        const summary = report.suites.map(s => `${s.name} (${s.count})`).join(', ')
        process.stdout.write(`OK: validated ${report.totalCases} cases across ${report.suites.length} suites: ${summary}\n`)
      } else {
        console.error(`Validation failed with ${report.errors.length} error(s):`)
        for (const err of report.errors) console.error(`  - ${err}`)
      }
      if (!report.ok) process.exitCode = 1
    } else {
      const result = combine(rawArgs.map(f => readFileSync(f,'utf8')))
      console.error(result.count, 'cases · SHA256', result.digest)
      process.stdout.write(result.data)
    }
  } catch (e) { console.error(e.message); process.exitCode = 1 }
}
