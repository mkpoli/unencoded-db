// Fetches the IRG Working Set 2024 chart pages from hc.jsecs.org/irg/ws2024/app/chart.php and writes
// static/irg-ws2024.tsv for client-side duplicate/status checking on /new and record edit forms.
//
//   bun scripts/build-irg-ws2024.ts
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseWs2024ChartHtml, serializeWs2024Tsv, type IrgWsEntry } from '../src/lib/irg-ws-candidates'

const BASE_URL = 'https://hc.jsecs.org/irg/ws2024/app/chart.php'
const USER_AGENT = 'GlyphAtlasRare/1.0 (+https://rare.glyphatlas.org)'
const RANGE_STEP = 50
const MAX_RANGES = 30
const DELAY_MS = 300

async function fetchRange(range: number): Promise<string> {
  const url = range === 0 ? BASE_URL : `${BASE_URL}?range=${range}`
  const response = await fetch(url, {
    headers: { accept: 'text/html', 'user-agent': USER_AGENT },
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`)
  return response.text()
}

const bySerial = new Map<string, IrgWsEntry>()
let range = 0
let finished = false
for (let step = 0; step < MAX_RANGES; step++) {
  const html = await fetchRange(range)
  const rows = parseWs2024ChartHtml(html)
  console.log(`range=${range}: ${rows.length} rows`)
  if (!rows.length) { finished = true; break }
  for (const row of rows) {
    if (!bySerial.has(row.serial)) bySerial.set(row.serial, row)
  }
  const nextRange = range + RANGE_STEP
  if (!new RegExp(`[?&]range=${nextRange}\\b`).test(html)) { finished = true; break }
  range = nextRange
  await Bun.sleep(DELAY_MS)
}
if (!finished) throw new Error(`Hit MAX_RANGES (${MAX_RANGES}) before reaching the end of chart.php`)

const sorted = [...bySerial.values()].sort((a, b) => a.serial.localeCompare(b.serial))
if (sorted.length < 4000) throw new Error(`Expected >= 4000 WS2024 entries, got ${sorted.length}`)

const outPath = join(import.meta.dir, '../static/irg-ws2024.tsv')
const tsv = serializeWs2024Tsv(sorted, new Date().toISOString().slice(0, 10))
writeFileSync(outPath, tsv)

const counts: Record<string, number> = {}
for (const item of sorted) counts[item.status] = (counts[item.status] ?? 0) + 1
console.log(`Wrote ${sorted.length} WS2024 entries (${(Buffer.byteLength(tsv) / 1024).toFixed(1)} KiB) to static/irg-ws2024.tsv`, counts)

// Refresh the active-serial snapshot too; add `--migration <name>` to that script to relist stored records.
await import('./build-ws2024-active')
