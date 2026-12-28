// Backfills bibliographic evidence citations from IRG Working Set ORT pages (hc.jsecs.org) onto
// local or remote RCC records with Extension G/H/J Unicode encodings or `irg-ws` serial claims.
//
//   bun scripts/sync-irg-evidence.ts --local --commander <person> --agent <harness> --model <model> [--entry <id>] [--after <id>] [--limit <n>] [--per-entry <n>] [--delay-ms <ms>] [--dry-run]
//   MCP_TOKEN=<token> bun scripts/sync-irg-evidence.ts --remote https://rare.glyphatlas.org --agent <harness> --model <model> [--entry <id>] [--after <id>] [--limit <n>] [--batch <n>] [--per-entry <n>] [--dry-run]
//
// Cites original works with ORT in `vias` and links evidence scans in `note`; never mirrors scans.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getPlatformProxy } from 'wrangler'
import { parseUnihan, unihanBlock, type UnihanRow } from '../src/lib/character-tables'
import { isIdeograph } from '../src/lib/ideographs'
import { IRG_ORT_BATCH_MAX, IRG_ORT_SIGHTINGS_MAX, syncOrtBatch, type OrtBatchResult } from '../src/lib/server/irg-ort-sync'

function usage(message?: string): never {
  if (message) console.error(`Error: ${message}\n`)
  console.error([
    'Usage:',
    '  bun scripts/sync-irg-evidence.ts --local --commander <person> --agent <harness> --model <model> [--entry <id>] [--after <id>] [--limit <n>] [--per-entry <n>] [--delay-ms <ms>] [--dry-run]',
    '  MCP_TOKEN=<token> bun scripts/sync-irg-evidence.ts --remote <origin> --agent <harness> --model <model> [--entry <id>] [--after <id>] [--limit <n>] [--batch <n>] [--per-entry <n>] [--delay-ms <ms>] [--dry-run]',
    '  --dry-run omits --commander, --agent and --model. Remote commands require a moderator token.',
  ].join('\n'))
  process.exit(1)
}

function positiveInt(raw: string | undefined, name: string): number {
  if (!raw || !/^[1-9]\d*$/.test(raw)) usage(`${name} must be a positive integer`)
  const n = Number(raw)
  if (!Number.isSafeInteger(n)) usage(`${name} is out of range`)
  return n
}

function nonNegativeInt(raw: string | undefined, name: string): number {
  if (!raw || !/^\d+$/.test(raw)) usage(`${name} must be a non-negative integer`)
  const n = Number(raw)
  if (!Number.isSafeInteger(n)) usage(`${name} is out of range`)
  return n
}

const args = process.argv.slice(2)
if (!args.length || args.includes('--help') || args.includes('-h')) usage()

let mode: 'local' | 'remote' | null = null
let remoteOrigin = ''
let entryId: number | undefined
let afterId = 0
let totalLimit = 200
let batchSize = 20
let maxPerEntry = IRG_ORT_SIGHTINGS_MAX
const token = process.env.MCP_TOKEN
let commander = ''
let harness = ''
let model = ''
let dryRun = false
let remoteWrites = false
let delayMs = 250

for (let i = 0; i < args.length; i++) {
  const flag = args[i]
  if (flag === '--local') { mode = 'local'; continue }
  if (flag === '--remote') { mode = 'remote'; remoteOrigin = args[++i] ?? ''; continue }
  if (flag === '--commander') { commander = args[++i]?.trim() ?? ''; continue }
  if (flag === '--agent') { harness = args[++i]?.trim() ?? ''; continue }
  if (flag === '--model') { model = args[++i]?.trim() ?? ''; continue }
  if (flag === '--entry') { entryId = positiveInt(args[++i], '--entry'); continue }
  if (flag === '--after') { afterId = nonNegativeInt(args[++i], '--after'); continue }
  if (flag === '--limit') { totalLimit = positiveInt(args[++i], '--limit'); continue }
  if (flag === '--batch') { batchSize = Math.min(IRG_ORT_BATCH_MAX, positiveInt(args[++i], '--batch')); continue }
  if (flag === '--per-entry') { maxPerEntry = positiveInt(args[++i], '--per-entry'); continue }
  if (flag === '--delay-ms') { delayMs = nonNegativeInt(args[++i], '--delay-ms'); continue }
  if (flag === '--dry-run') { dryRun = true; continue }
  usage(`Unknown option: ${flag}`)
}

if (!mode) usage('--local or --remote is required')
if (!dryRun && (!harness || !model)) usage('Writes require --agent and --model')
if (mode === 'local' && !dryRun && !commander) usage('Local writes require --commander')
if (mode === 'remote') {
  if (commander) usage('Remote imports use the person identified by MCP_TOKEN')
  let parsed: URL
  try { parsed = new URL(remoteOrigin) } catch { usage('--remote requires an https origin URL') }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && loopback)) {
    usage('--remote requires https:// (http:// is allowed only for loopback hosts)')
  }
  if (!token) usage('--remote requires a moderator MCP_TOKEN')
  remoteWrites = !dryRun && !loopback
  requirePublishLock()
}

/** The `bunx` wrapper checks the D1 publish lock for wrangler only; these writes reach D1 through the site. */
function requirePublishLock() {
  if (!remoteWrites) return
  const command = Bun.which('d1-publish')
  if (command && Bun.spawnSync([command, 'check']).exitCode === 0) return
  console.error(command ? 'D1 publishing is locked; nothing more was sent.' : 'd1-publish is required for remote writes.')
  process.exit(77)
}

const unihanDir = join(import.meta.dir, '../static/unihan')
const unihanCache = new Map<string, Map<string, UnihanRow>>()

function localUnihanSources(chars: readonly string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const char of chars) {
    if ([...char].length !== 1 || !isIdeograph(char)) continue
    const block = unihanBlock(char)
    let rows = unihanCache.get(block)
    if (!rows) {
      const path = join(unihanDir, `${block}.tsv`)
      rows = existsSync(path) ? parseUnihan(readFileSync(path, 'utf8')) : new Map()
      unihanCache.set(block, rows)
    }
    const raw = rows.get(char)?.sources
    if (raw) out[char] = raw.split(' ').filter(Boolean)
  }
  return out
}

function logBatch(batch: OrtBatchResult) {
  for (const item of batch.results) {
    if (item.added > 0) console.log(`  entry #${item.entryId}: +${item.added} (${item.refs.join(', ')})`)
  }
  for (const err of batch.errors) {
    console.error(`  entry #${err.entryId}: error: ${err.message}`)
  }
}

let totalScanned = 0
let totalProcessed = 0
let totalAdded = 0
let totalErrors = 0
let cursor = afterId

if (mode === 'local') {
  const proxy = await getPlatformProxy<App.Platform['env']>({
    configPath: join(import.meta.dir, '../wrangler.jsonc'),
    persist: true,
  })
  try {
    const target = entryId !== undefined ? 1 : totalLimit
    while (totalScanned < target) {
      const limit = Math.min(batchSize, target - totalScanned)
      const batch = await syncOrtBatch(
        { DB: proxy.env.DB, unihanSourcesFor: localUnihanSources },
        { entryId, afterId: cursor, limit, maxPerEntry, delayMs, ...(dryRun ? { dryRun: true as const } : { author: { person: commander, harness, model } }) },
      )
      logBatch(batch)
      totalScanned += batch.scanned
      totalProcessed += batch.processed
      totalAdded += batch.added
      totalErrors += batch.errors.length
      if (entryId !== undefined || batch.nextAfter === null) break
      cursor = batch.nextAfter
      if (delayMs > 0) await Bun.sleep(delayMs)
    }
  } finally {
    await proxy.dispose()
  }
} else {
  const endpoint = new URL('/mcp', remoteOrigin).href
  const target = entryId !== undefined ? 1 : totalLimit
  while (totalScanned < target) {
    const limit = Math.min(batchSize, target - totalScanned)
    if (entryId === undefined && remoteWrites) console.error(`Next batch: --after ${cursor}`)
    requirePublishLock()
    let batch: OrtBatchResult
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        redirect: 'error',
        body: JSON.stringify({
          jsonrpc: '2.0', id: cursor, method: 'tools/call',
          params: {
            name: 'import_irg_evidence',
            arguments: {
              entry_id: entryId, after_id: entryId === undefined ? cursor : undefined,
              limit, max_per_entry: maxPerEntry, dry_run: dryRun,
              agent: dryRun ? undefined : { harness, model },
            },
          },
        }),
        signal: AbortSignal.timeout(120_000),
      })
      if (!response.ok) {
        const body = await response.text().catch(() => '')
        throw new Error(`Sync endpoint returned ${response.status}: ${body.slice(0, 500)}`)
      }
      const reply = await response.json() as { error?: { message: string }; result?: { content: { text: string }[]; isError?: boolean } }
      if (!reply.result) throw new Error(reply.error?.message ?? 'Missing import result')
      const text = reply.result.content[0].text
      if (reply.result.isError) throw new Error(text)
      batch = JSON.parse(text) as OrtBatchResult
    } catch (err) {
      if (entryId === undefined) console.error(`Interrupted before batch; resume with: --after ${cursor}`)
      throw err
    }
    logBatch(batch)
    totalScanned += batch.scanned
    totalProcessed += batch.processed
    totalAdded += batch.added
    totalErrors += batch.errors.length
    if (entryId !== undefined || batch.nextAfter === null) break
    cursor = batch.nextAfter
    if (delayMs > 0) await Bun.sleep(delayMs)
  }
}

console.log(`${dryRun ? '[dry-run] ' : ''}${totalProcessed} IRG record(s) checked (${totalScanned} scanned), ${totalAdded} sighting(s) ${dryRun ? 'matched' : 'added'}, ${totalErrors} error(s).`)
if (totalErrors > 0) process.exitCode = 1
