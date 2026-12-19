// Fetches the unified, withdrawn, and pending sheets (sheet-1 / sheet-2) from IRG Working Sets 2017
// and 2021 on hc.jsecs.org and writes static/irg-ws-archive.tsv for client-side warning on /new.
// Active (sheet-0) characters in WS2017/WS2021 are already encoded in Extensions H and J.
//
//   bun scripts/build-irg-ws-archive.ts
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseWsChartHtml, serializeWsArchiveTsv, type IrgWsEntry, type IrgWsSlug } from '../src/lib/irg-ws-candidates'

const USER_AGENT = 'GlyphAtlasRare/1.0 (+https://rare.glyphatlas.org)'
const RANGE_STEP = 50
const MAX_RANGES = 30
const DELAY_MS = 250
const ARCHIVE_SETS: readonly Exclude<IrgWsSlug, 'ws2024'>[] = ['ws2021', 'ws2017']

async function fetchRange(ws: Exclude<IrgWsSlug, 'ws2024'>, range: number): Promise<string> {
  const base = `https://hc.jsecs.org/irg/${ws}/app/chart.php`
  const url = range === 0 ? base : `${base}?range=${range}`
  const response = await fetch(url, {
    headers: { accept: 'text/html', 'user-agent': USER_AGENT },
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`)
  return response.text()
}

const collected: IrgWsEntry[] = []

for (const ws of ARCHIVE_SETS) {
  const bySerial = new Map<string, IrgWsEntry>()
  let range = 0
  let finished = false
  for (let step = 0; step < MAX_RANGES; step++) {
    const html = await fetchRange(ws, range)
    const rows = parseWsChartHtml(html, ws)
    const archived = rows.filter(row => row.status !== 'active')
    if (archived.length) console.log(`${ws} range=${range}: ${archived.length}/${rows.length} archived`)
    if (!rows.length) { finished = true; break }
    for (const row of archived) {
      if (!bySerial.has(row.serial)) bySerial.set(row.serial, row)
    }
    const nextRange = range + RANGE_STEP
    if (!new RegExp(`[?&]range=${nextRange}\\b`).test(html)) { finished = true; break }
    range = nextRange
    await Bun.sleep(DELAY_MS)
  }
  if (!finished) throw new Error(`${ws}: hit MAX_RANGES (${MAX_RANGES}) before reaching the end of chart.php`)
  const sorted = [...bySerial.values()].sort((a, b) => a.serial.localeCompare(b.serial))
  collected.push(...sorted)
}

if (collected.length < 1000) throw new Error(`Expected >= 1000 archived WS2017/WS2021 entries, got ${collected.length}`)

const outPath = join(import.meta.dir, '../static/irg-ws-archive.tsv')
const tsv = serializeWsArchiveTsv(collected, new Date().toISOString().slice(0, 10))
writeFileSync(outPath, tsv)

const counts: Record<string, number> = {}
for (const item of collected) {
  const key = `${item.ws}:${item.status}`
  counts[key] = (counts[key] ?? 0) + 1
}
console.log(`Wrote ${collected.length} archived entries (${(Buffer.byteLength(tsv) / 1024).toFixed(1)} KiB) to static/irg-ws-archive.tsv`, counts)
