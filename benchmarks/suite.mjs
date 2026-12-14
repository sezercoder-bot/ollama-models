import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'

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
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const files = process.argv.slice(2)
    const result = combine(files.map(f => readFileSync(f,'utf8')))
    console.error(result.count, 'cases · SHA256', result.digest)
    process.stdout.write(result.data)
  } catch (e) { console.error(e.message); process.exitCode = 1 }
}
