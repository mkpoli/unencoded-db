// Audits unencoded RCC records against static/irg-ws2024.tsv without writing to any database.
//
//   bun scripts/audit-irg-ws2024.ts [--remote https://rare.glyphatlas.org | --file export.json] [--format md|tsv|json] [--out report.md]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { auditAgainstWs2024, formatAuditMarkdown, formatAuditTsv, type AuditRecordInput } from '../src/lib/irg-ws-audit'
import { parseWs2024Tsv } from '../src/lib/irg-ws-candidates'

function usage(message?: string): never {
  if (message) console.error(`Error: ${message}\n`)
  console.error('Usage: bun scripts/audit-irg-ws2024.ts [--remote <origin> | --file <export.json>] [--format md|tsv|json] [--out <path>]')
  process.exit(1)
}

const args = process.argv.slice(2)
let remoteArg: string | null = null
let filePath: string | null = null
let format: 'md' | 'tsv' | 'json' = 'md'
let outPath: string | null = null

const needValue = (flag: string, value: string | undefined): string => {
  if (!value || value.startsWith('--')) usage(`${flag} requires a value`)
  return value
}

for (let i = 0; i < args.length; i++) {
  const flag = args[i]
  if (flag === '--help' || flag === '-h') usage()
  if (flag === '--remote') { remoteArg = needValue(flag, args[++i]); continue }
  if (flag === '--file') { filePath = needValue(flag, args[++i]); continue }
  if (flag === '--format') {
    const val = needValue(flag, args[++i])
    if (val !== 'md' && val !== 'tsv' && val !== 'json') usage('--format must be md, tsv, or json')
    format = val
    continue
  }
  if (flag === '--out') { outPath = needValue(flag, args[++i]); continue }
  usage(`Unknown option: ${flag}`)
}

if (remoteArg && filePath) usage('--remote and --file cannot be combined')

let origin = 'https://rare.glyphatlas.org'
if (!filePath) {
  let parsed: URL
  try { parsed = new URL(remoteArg ?? origin) } catch { usage('--remote requires a valid URL') }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && loopback)) {
    usage('--remote requires https:// (http:// allowed only on loopback)')
  }
  origin = parsed.origin
}

const wsEntries = parseWs2024Tsv(readFileSync(join(import.meta.dir, '../static/irg-ws2024.tsv'), 'utf8'))

let payload: unknown
if (filePath) {
  payload = JSON.parse(readFileSync(filePath, 'utf8'))
} else {
  const endpoint = new URL('/api/export?format=index', origin).href
  const response = await fetch(endpoint, {
    headers: { accept: 'application/json', 'user-agent': 'GlyphAtlasRare/1.0 (+https://rare.glyphatlas.org)' },
    signal: AbortSignal.timeout(60_000),
  })
  if (!response.ok) throw new Error(`${endpoint} returned HTTP ${response.status}`)
  payload = await response.json()
}

const records: AuditRecordInput[] | null = Array.isArray(payload)
  ? payload
  : Array.isArray((payload as { entries?: unknown[] })?.entries)
    ? (payload as { entries: AuditRecordInput[] }).entries
    : null
if (!records) throw new Error('Expected export JSON to be an array or an object with an entries array')

const report = auditAgainstWs2024(records, wsEntries)
const output = format === 'json'
  ? JSON.stringify(report, null, 2) + '\n'
  : format === 'tsv'
    ? formatAuditTsv(report, origin)
    : formatAuditMarkdown(report, origin)

if (outPath) {
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, output)
  console.log(
    `Wrote ${format} report to ${outPath}: ${report.matchedRecords} unencoded record(s) matched WS2024 `
    + `(unified: ${report.byStatus.unified.length}, active: ${report.byStatus.active.length}, `
    + `pending: ${report.byStatus.pending.length}, withdrawn: ${report.byStatus.withdrawn.length}).`,
  )
} else {
  process.stdout.write(output)
}
