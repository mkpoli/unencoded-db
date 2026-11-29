// IRG Working Set 2024 candidate lookup: parses the static WS2024 index (built from hc.jsecs.org/irg/ws2024)
// and matches an IDS being typed against active, pending, unified, and withdrawn WS2024 characters using
// the same three-tier matcher as records and encoded ideographs.
import { ortSerialUrl } from './irg-ws'
import { retrying } from './retrying'
import { forgetExpansions, looseTier, nearer, plain, prepare, prepareLoose, tierOf, type Data, type Hit, type Tier } from './similar'

export type IrgWsSlug = 'ws2017' | 'ws2021' | 'ws2024'
export type IrgWsStatus = 'active' | 'pending' | 'unified' | 'withdrawn'

export type IrgWsEntry = {
  ws: IrgWsSlug
  serial: string
  code: string
  ids: string
  radical: number | null
  strokes: number | null
  sources: string[]
  status: IrgWsStatus
  unifiedTo: string | null
  href: string
}

export type WsHit = Hit & { entry: IrgWsEntry }

export type WsIndex = {
  entries: readonly IrgWsEntry[]
  exact: Map<string, number[]>
  byKey: Map<string, number[]>
}

const ARCHIVE_WS = new Set<IrgWsSlug>(['ws2017', 'ws2021'])
const VALID_STATUS = new Set<IrgWsStatus>(['active', 'pending', 'unified', 'withdrawn'])
const ARCHIVE_STATUS = new Set<IrgWsStatus>(['pending', 'unified', 'withdrawn'])

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const cp = parseInt(hex, 16)
      return Number.isFinite(cp) && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10)
      return Number.isFinite(cp) && cp <= 0x10ffff ? String.fromCodePoint(cp) : ''
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ''))
}

function makeEntry(
  ws: IrgWsSlug,
  serial: string,
  ids: string,
  radical: number | null,
  strokes: number | null,
  sources: string[],
  status: IrgWsStatus,
  unifiedTo: string | null,
): IrgWsEntry {
  return {
    ws,
    serial,
    code: `${ws.toUpperCase()}-${serial}`,
    ids,
    radical,
    strokes,
    sources,
    status,
    unifiedTo,
    href: ortSerialUrl(ws, serial) ?? `https://hc.jsecs.org/irg/${ws}/app/index.php?id=${serial}`,
  }
}

/** Parses `chart.php` HTML from `hc.jsecs.org/irg/<ws>/app/` into structured working-set candidate rows. */
export function parseWsChartHtml(html: string, ws: IrgWsSlug = 'ws2024'): IrgWsEntry[] {
  const wsPrefix = ws.toUpperCase()
  const out: IrgWsEntry[] = []
  const rowRe = /<tr\s+class="(sheet-[012])"[^>]*>([\s\S]*?)<\/tr>/gi
  let match: RegExpExecArray | null
  while ((match = rowRe.exec(html)) !== null) {
    const sheet = match[1].toLowerCase()
    const body = match[2]
    const serialMatch = /index\.php\?id=(\d{5})/.exec(body)
    if (!serialMatch) continue
    const serial = serialMatch[1]

    const attrMatch = /class=["']?ws2017_chart_attributes["']?[^>]*>([\s\S]*?)<\/td>/i.exec(body)
    if (!attrMatch) continue
    const attrHtml = attrMatch[1]

    const rsMatch = /<div[^>]*>([\s\S]*?)<\/div>/i.exec(attrHtml)
    const rsText = rsMatch ? stripTags(rsMatch[1]).trim() : ''
    const radNumMatch = /\b(\d{1,3})['\u2032\u2033]*\.-?\d+\.\d+\b/.exec(rsText)
    const radicalNum = radNumMatch ? Number(radNumMatch[1]) : null
    const radical = radicalNum && radicalNum >= 1 && radicalNum <= 214 ? radicalNum : null

    const idsMatch = /white-space:\s*nowrap[^>]*>([\s\S]*?)<\/div>\s*<\/div>/i.exec(attrHtml)
    if (!idsMatch || /<img\b/i.test(idsMatch[1])) continue
    const ids = stripTags(idsMatch[1]).replace(/\s+/gu, '').trim()
    if (!ids) continue

    const strokeCellMatch = /grid-template-columns:\s*1fr\s+1fr[^>]*>[\s\S]*?<div[^>]*>[\s\S]*?<\/div>\s*<div[^>]*>([\s\S]*?)<\/div>/i.exec(attrHtml)
    const strokeText = strokeCellMatch ? stripTags(strokeCellMatch[1]).trim() : ''
    const strokesNum = /^\d+$/.test(strokeText) ? Number(strokeText) : null
    const strokes = strokesNum && strokesNum > 0 && strokesNum < 200 ? strokesNum : null

    const sources: string[] = []
    const srcRe = /<td\s+class=["']?ws2017_chart_source_cell["']?[^>]*>([\s\S]*?)<\/td>/gi
    let srcMatch: RegExpExecArray | null
    while ((srcMatch = srcRe.exec(body)) !== null) {
      const ref = stripTags(srcMatch[1]).replace(/\s+/g, ' ').trim()
      if (ref) {
        for (const token of ref.split(/\s+/)) {
          if (token && !sources.includes(token)) sources.push(token)
        }
      }
    }

    const discMatch = /class=["']?ws2017_chart_table_discussion["']?[^>]*>([\s\S]*?)<\/td>/i.exec(body)
    const discussion = discMatch ? stripTags(discMatch[1]).replace(/\s+/g, ' ').trim() : ''

    let status: IrgWsStatus = 'active'
    let unifiedTo: string | null = null
    if (sheet === 'sheet-2') {
      status = 'pending'
    } else if (sheet === 'sheet-1') {
      const unified = /(?<!\bnot\s+)\bunified\s+to\b/i.test(discussion)
      if (unified) {
        status = 'unified'
        const cp = /(?<!\bnot\s+)\bunified\s+to\b[^.,;\n]*(U\+[0-9A-F]{4,6})/i.exec(discussion)
        const sn = !cp ? /(?<!\bnot\s+)\bunified\s+to\s+(?:(WS(?:2017|2021|2024))-)?(\d{5})\b/i.exec(discussion) : null
        unifiedTo = cp ? cp[1].toUpperCase() : sn ? `${(sn[1] ?? wsPrefix).toUpperCase()}-${sn[2]}` : null
      } else {
        status = 'withdrawn'
      }
    }

    out.push(makeEntry(ws, serial, ids, radical, strokes, sources, status, unifiedTo))
  }
  return out
}

/** Parses `chart.php` HTML from `hc.jsecs.org/irg/ws2024/app/` into structured WS2024 candidate rows. */
export const parseWs2024ChartHtml = (html: string): IrgWsEntry[] => parseWsChartHtml(html, 'ws2024')

const cleanCell = (value: string) => value.replace(/[\t\r\n]+/g, ' ').trim()

/** Serializes WS2024 entries to the compact static TSV read by the browser. */
export function serializeWs2024Tsv(entries: readonly IrgWsEntry[], fetchedDate?: string): string {
  const stamp = fetchedDate ? `, fetched ${fetchedDate}` : ''
  const lines = [
    `# IRG Working Set 2024 (https://hc.jsecs.org/irg/ws2024/app/chart.php${stamp})`,
    '# serial\tids\tradical\tstrokes\tsources\tstatus\tunifiedTo',
  ]
  for (const entry of entries) {
    lines.push([
      cleanCell(entry.serial),
      cleanCell(entry.ids),
      entry.radical ? String(entry.radical) : '',
      entry.strokes ? String(entry.strokes) : '',
      cleanCell(entry.sources.join(' ')),
      entry.status,
      cleanCell(entry.unifiedTo ?? ''),
    ].join('\t'))
  }
  return lines.join('\n') + '\n'
}

/** Parses `static/irg-ws2024.tsv` into WS2024 entries. */
export function parseWs2024Tsv(text: string): IrgWsEntry[] {
  const out: IrgWsEntry[] = []
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('#')) continue
    const [serial, ids, radStr, strStr, srcStr, statusStr, unifiedStr] = line.split('\t')
    if (!serial || !/^\d{5}$/.test(serial) || !ids) continue
    const rad = radStr && /^\d+$/.test(radStr) ? Number(radStr) : null
    const radical = rad && rad >= 1 && rad <= 214 ? rad : null
    const str = strStr && /^\d+$/.test(strStr) ? Number(strStr) : null
    const strokes = str && str > 0 && str < 200 ? str : null
    const sources = srcStr ? srcStr.split(' ').filter(Boolean) : []
    const status: IrgWsStatus = VALID_STATUS.has(statusStr as IrgWsStatus) ? (statusStr as IrgWsStatus) : 'active'
    const unifiedClean = unifiedStr?.trim() ?? ''
    const unifiedTo = /^(?:U\+[0-9A-F]{4,6}|WS(?:2017|2021|2024)-\d{5})$/i.test(unifiedClean) ? unifiedClean.toUpperCase() : null
    out.push(makeEntry('ws2024', serial, ids, radical, strokes, sources, status, unifiedTo))
  }
  return out
}

/** Serializes archived non-encoded working-set entries (`ws2017`, `ws2021`) into an 8-column TSV. */
export function serializeWsArchiveTsv(entries: readonly IrgWsEntry[], fetchedDate?: string): string {
  const stamp = fetchedDate ? `, fetched ${fetchedDate}` : ''
  const lines = [
    `# IRG Working Sets 2017 & 2021 unified/withdrawn/pending archive (https://hc.jsecs.org/irg/${stamp})`,
    '# ws\tserial\tids\tradical\tstrokes\tsources\tstatus\tunifiedTo',
  ]
  for (const entry of entries) {
    lines.push([
      entry.ws,
      cleanCell(entry.serial),
      cleanCell(entry.ids),
      entry.radical ? String(entry.radical) : '',
      entry.strokes ? String(entry.strokes) : '',
      cleanCell(entry.sources.join(' ')),
      entry.status,
      cleanCell(entry.unifiedTo ?? ''),
    ].join('\t'))
  }
  return lines.join('\n') + '\n'
}

/** Parses `static/irg-ws-archive.tsv` into archived `ws2017`/`ws2021` entries. */
export function parseWsArchiveTsv(text: string): IrgWsEntry[] {
  const out: IrgWsEntry[] = []
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('#')) continue
    const [wsStr, serial, ids, radStr, strStr, srcStr, statusStr, unifiedStr] = line.split('\t')
    if (!ARCHIVE_WS.has(wsStr as IrgWsSlug) || !ARCHIVE_STATUS.has(statusStr as IrgWsStatus) || !serial || !/^\d{5}$/.test(serial) || !ids) continue
    const ws = wsStr as IrgWsSlug
    const rad = radStr && /^\d+$/.test(radStr) ? Number(radStr) : null
    const radical = rad && rad >= 1 && rad <= 214 ? rad : null
    const str = strStr && /^\d+$/.test(strStr) ? Number(strStr) : null
    const strokes = str && str > 0 && str < 200 ? str : null
    const sources = srcStr ? srcStr.split(' ').filter(Boolean) : []
    const status = statusStr as IrgWsStatus
    const unifiedClean = unifiedStr?.trim() ?? ''
    const unifiedTo = /^(?:U\+[0-9A-F]{4,6}|WS(?:2017|2021|2024)-\d{5})$/i.test(unifiedClean) ? unifiedClean.toUpperCase() : null
    out.push(makeEntry(ws, serial, ids, radical, strokes, sources, status, unifiedTo))
  }
  return out
}

/** Indexes WS2024 entries by exact IDS and expanded component groups for instant client lookup. */
export function buildWsIndex(entries: readonly IrgWsEntry[], data: Data): WsIndex {
  const exact = new Map<string, number[]>()
  const byKey = new Map<string, number[]>()
  for (let i = 0; i < entries.length; i++) {
    const text = plain(entries[i].ids)
    if (!text) continue
    let list = exact.get(text)
    if (!list) exact.set(text, list = [])
    list.push(i)
    const prepared = prepare(text, data)
    if (!prepared) continue
    for (const key of prepared.counts.keys()) {
      let bucket = byKey.get(key)
      if (!bucket) byKey.set(key, bucket = [])
      bucket.push(i)
    }
  }
  forgetExpansions()
  return { entries, exact, byKey }
}

const WS_TIER_MAX = 4
const TIER_ORDER: readonly Tier[] = ['same', 'probable', 'similar']

function wsPriority(entry: IrgWsEntry): number {
  if (entry.ws === 'ws2024') return entry.status === 'active' || entry.status === 'pending' ? 0 : 1
  if (entry.ws === 'ws2021') return 2
  return 3
}

/** Merges and caps working-set hits per tier, preferring live WS2024 hits ahead of older archive hits on ties. */
export function rankWsHits(hits: readonly WsHit[]): WsHit[] {
  const byKey = new Map<string, WsHit>()
  for (const hit of hits) {
    const key = `${hit.entry.ws}:${hit.entry.serial}`
    const held = byKey.get(key)
    if (!held || nearer(hit, held) !== held) byKey.set(key, hit)
  }
  const all = [...byKey.values()]
  return TIER_ORDER.flatMap(tier =>
    all
      .filter(hit => hit.tier === tier)
      .sort((a, b) => b.score - a.score || wsPriority(a.entry) - wsPriority(b.entry) || a.entry.serial.localeCompare(b.entry.serial))
      .slice(0, WS_TIER_MAX),
  )
}

/** Looks up WS2024 entries matching an IDS or loose component sequence across same/probable/similar tiers. */
export function lookupWs(index: WsIndex, ids: string, data: Data): WsHit[] {
  const { entries, exact, byKey } = index
  const query = prepare(ids, data)
  const loose = query ? null : prepareLoose(ids, data)
  const read = query ?? loose
  if (!read) return []

  const found = new Map<string, WsHit>()
  const consider = (idx: number, prepared = prepare(plain(entries[idx].ids), data)) => {
    const entry = entries[idx]
    const hit = query ? tierOf(query, prepared ?? plain(entry.ids), data) : prepared && looseTier(loose!, prepared, data)
    if (!hit) return
    const key = `${entry.ws}:${entry.serial}`
    const held = found.get(key)
    if (!held || nearer(hit, held) !== held) found.set(key, { ...hit, entry })
  }

  if (query) {
    for (const idx of exact.get(plain(ids)) ?? []) consider(idx)
  }

  const allKeys = [...read.counts.keys()]
  if (loose && allKeys.some(key => !byKey.get(key)?.length)) {
    forgetExpansions()
    return []
  }
  const presentKeys = allKeys
    .filter(key => (byKey.get(key)?.length ?? 0) > 0)
    .sort((a, b) => (byKey.get(a)?.length ?? 0) - (byKey.get(b)?.length ?? 0))
  const scanKeys = query && presentKeys.length >= 3 ? presentKeys.slice(0, 2) : presentKeys.slice(0, 1)
  const seen = new Set<number>()
  for (const scanKey of scanKeys) {
    for (const idx of byKey.get(scanKey) ?? []) {
      if (seen.has(idx)) continue
      seen.add(idx)
      const own = prepare(plain(entries[idx].ids), data)
      if (!own || (allKeys.length >= 2 && allKeys.filter(key => own.counts.has(key)).length < 2)) continue
      consider(idx, own)
    }
  }
  forgetExpansions()

  return rankWsHits([...found.values()])
}

/** Lazy-loaded WS2024 table read once in the browser; retries on the next query if a fetch failed. */
export const ws2024Table = retrying<IrgWsEntry[]>(() =>
  fetch('/irg-ws2024.tsv').then(response => {
    if (!response.ok) throw new Error(`WS2024 index HTTP ${response.status}`)
    return response.text()
  }).then(parseWs2024Tsv),
)

/** Lazy-loaded WS2017/WS2021 unified/withdrawn/pending archive read once in the browser. */
export const wsArchiveTable = retrying<IrgWsEntry[]>(() =>
  fetch('/irg-ws-archive.tsv').then(response => {
    if (!response.ok) throw new Error(`WS archive index HTTP ${response.status}`)
    return response.text()
  }).then(parseWsArchiveTsv),
)
