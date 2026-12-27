// On-demand bibliographic sighting importer from IRG Working Set ORT pages (hc.jsecs.org).
// Imports work citations, page references, and IRG discussion notes with ORT in `vias` and scan
// links in `note`. Never mirrors ORT evidence images into R2 and never re-imports sightings that
// were already cited or removed by a contributor.
import { encodingsOf, type Claim } from '$lib/claims'
import { encodedCharacter } from '$lib/ids'
import { mapOrtSourceToSighting, parseOrtPage, type OrtWorkingSet } from '$lib/irg-ort'
import { irgLinks } from '$lib/irg-ws'
import { boundedBody } from './body-limit'
import { addSighting, getEntry, SIGHTINGS_MAX, SightingLimitError, type Sighting } from './entries'
import { assertAgentActor, cleanAgentName, resolveAgentActor } from './people'
import { irgSourcesForChecked, type UnihanAssets } from './unihan'

export const IRG_ORT_SIGHTINGS_MAX = 5
export const IRG_ORT_BATCH_DEFAULT = 10
export const IRG_ORT_BATCH_MAX = 50
const IRG_ORT_DELAY_DEFAULT_MS = 200
const IRG_ORT_DELAY_MAX_MS = 2_000

const ORT_HOST = 'hc.jsecs.org'
const ORT_PATH = /^\/irg\/(ws2015|ws2017|ws2021|ws2024)\/app\/index\.php$/
const WS_CODE = /^WS(2015|2017|2021|2024)-(\d{5})$/
const MAX_ORT_HTML = 2 * 1024 * 1024
const REQUEST_TIMEOUT_MS = 15_000
const USER_AGENT = 'GlyphAtlasRare/1.0 (+https://rare.glyphatlas.org)'

export type OrtTarget = { ws: OrtWorkingSet; url: string; key: string }
export type OrtFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

export type OrtSyncResult = {
  entryId: number
  targets: number
  added: number
  skipped: number
  refs: string[]
}

export type OrtBatchResult = {
  processed: number
  scanned: number
  added: number
  nextAfter: number | null
  results: OrtSyncResult[]
  errors: { entryId: number; message: string }[]
}

export type OrtBatchEnv = {
  DB: D1Database
  ASSETS?: UnihanAssets
  origin?: string
  unihanSourcesFor?: (chars: readonly string[]) => Promise<Record<string, string[]>> | Record<string, string[]>
  fetcher?: OrtFetch
}

type OrtMode = { dryRun: true } | { dryRun?: false; author: { person: string; harness: string; model: string } }
type OrtWriter = { actor: string; ip: null }

export class OrtAttributionError extends Error {}

/** A personal token can name the commander or an agent already bound to that person. */
async function ortWriter(db: D1Database, options: OrtMode): Promise<OrtWriter | null> {
  if (options.dryRun === true) return null
  const author = options.author
  const agent = cleanAgentName(author?.harness)
  const model = cleanAgentName(author?.model)
  if (agent && agent.length > 40) throw new OrtAttributionError('The importing harness name must be at most 40 characters.')
  if (!author?.person || !agent || !model) {
    throw new OrtAttributionError('IRG imports require a person, harness and model.')
  }
  const owner = await db.prepare(`
    SELECT p.agent, p.name, p.agent_model FROM people p
    JOIN people m ON m.id = COALESCE(p.merged_into, p.id)
    WHERE p.id = ? AND p.banned_at IS NULL AND m.banned_at IS NULL
      AND m.agent = 0 AND m.merged_into IS NULL AND (p.agent = 1 OR p.id = m.id)
  `).bind(author.person).first<{ agent: number; name: string; agent_model: string }>()
  if (!owner || (owner.agent && (owner.name !== agent || owner.agent_model !== model))) {
    throw new OrtAttributionError('The importing agent must belong to the authorizing person and match the declared harness and model.')
  }
  const writer = owner.agent
    ? { actor: author.person, ip: null }
    : await resolveAgentActor(db, { commander: author.person, agent, model })
  if (!owner.agent && await db.prepare('SELECT 1 FROM people WHERE id = ? AND banned_at IS NOT NULL').bind(writer.actor).first()) {
    throw new OrtAttributionError('This importing agent is banned.')
  }
  await assertAgentActor(db, writer.actor)
  return writer
}

/** Validates and extracts the working-set slug from an hc.jsecs.org ORT URL, or null. */
export function parseOrtUrl(rawUrl: string): { ws: OrtWorkingSet; url: string; queryKey: string } | null {
  let parsed: URL
  try { parsed = new URL(rawUrl) } catch { return null }
  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== ORT_HOST) return null
  const match = ORT_PATH.exec(parsed.pathname)
  if (!match) return null
  const ws = match[1] as OrtWorkingSet
  const id = parsed.searchParams.get('id')
  const find = parsed.searchParams.get('find')
  if (id && /^\d{1,5}$/.test(id) && Number(id) >= 1) {
    const padded = id.padStart(5, '0')
    return { ws, url: `https://${ORT_HOST}/irg/${ws}/app/index.php?id=${padded}`, queryKey: `${ws}:id:${padded}` }
  }
  if (find && /^[A-Za-z0-9_.-]{2,40}$/.test(find)) {
    return { ws, url: `https://${ORT_HOST}/irg/${ws}/app/index.php?find=${encodeURIComponent(find)}`, queryKey: `${ws}:find:${find}` }
  }
  return null
}

/**
 * Resolves the ORT pages relevant to a record from its `irg-ws` serial claims and its encoded
 * Unicode claims (via Unihan `kIRG_*Source` values).
 */
export function ortTargetsForClaims(claims: readonly Claim[], unihanSources: Record<string, readonly string[]> = {}): OrtTarget[] {
  const seen = new Set<string>()
  const targets: OrtTarget[] = []
  const push = (rawUrl: string) => {
    const parsed = parseOrtUrl(rawUrl)
    if (!parsed || seen.has(parsed.queryKey)) return
    seen.add(parsed.queryKey)
    targets.push({ ws: parsed.ws, url: parsed.url, key: parsed.queryKey })
  }

  for (const encoding of encodingsOf(claims)) {
    if (encoding.charset === 'irg-ws') {
      const m = WS_CODE.exec(encoding.code.trim())
      if (m && Number(m[2]) >= 1) {
        push(`https://${ORT_HOST}/irg/ws${m[1]}/app/index.php?id=${m[2]}`)
      }
    } else if (encoding.charset === 'unicode') {
      const char = encodedCharacter(encoding.code)
      if (!char) continue
      for (const link of irgLinks(char, unihanSources[char])) {
        if (link.name.startsWith('IRG WS')) push(link.href)
      }
    }
  }
  return targets
}

/**
 * Collects per-(working set, source ref) keys and manual ORT page keys already present in an entry's
 * sightings (including hidden/removed sightings so removed evidence is never re-imported).
 */
export function existingOrtKeys(sightings: readonly Pick<Sighting, 'url' | 'note' | 'vias'>[]): {
  refs: Set<string>
  manualPages: Set<string>
} {
  const refs = new Set<string>()
  const manualPages = new Set<string>()
  for (const sighting of sightings) {
    let hasStructuredRef = false
    if (sighting.note) {
      // Matches both scoped (`IRG source: ws2021 GZ-0381601`) and legacy (`IRG source: GZ-0381601`) notes.
      const scoped = /^IRG source:\s*(ws(?:2015|2017|2021|2024))\s+(\S+)/im.exec(sighting.note)
      if (scoped) {
        refs.add(`${scoped[1].toLowerCase()}:ref:${scoped[2].toUpperCase()}`)
        hasStructuredRef = true
      } else {
        const bare = /^IRG source:\s*(\S+)/im.exec(sighting.note)
        if (bare) {
          refs.add(`*:ref:${bare[1].toUpperCase()}`)
          hasStructuredRef = true
        }
      }
    }
    // Only treat a sighting's ORT URL as a whole-page manual citation when it did not come from a
    // per-source automated import, so a partially capped multi-source page can still import its
    // remaining sources on a later run.
    if (!hasStructuredRef) {
      const inspectUrl = (raw: string | null | undefined) => {
        if (!raw) return
        const parsed = parseOrtUrl(raw)
        if (parsed) manualPages.add(parsed.queryKey)
      }
      inspectUrl(sighting.url)
      for (const via of sighting.vias) inspectUrl(via.url)
    }
  }
  return { refs, manualPages }
}

async function fetchOrtHtml(url: string, fetcher: OrtFetch): Promise<string | null> {
  const parsed = parseOrtUrl(url)
  if (!parsed) return null
  let response: Response
  try {
    response = await fetcher(parsed.url, {
      headers: { accept: 'text/html', 'user-agent': USER_AGENT },
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch {
    return null
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {})
    return null
  }
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
  if (contentType && !contentType.includes('text/html')) {
    await response.body.cancel().catch(() => {})
    return null
  }
  const length = Number(response.headers.get('content-length'))
  if (Number.isFinite(length) && length > MAX_ORT_HTML) {
    await response.body.cancel().catch(() => {})
    return null
  }
  try {
    const body = await boundedBody(response.body, MAX_ORT_HTML)
    return body ? await body.text() : null
  } catch {
    return null
  }
}

type OrtEntryOptions = {
  unihanSources?: Record<string, readonly string[]>
  fetcher?: OrtFetch
  maxPerEntry?: number
}

/** Previously attached citations stay excluded even after their sightings have been removed. */
export async function syncOrtEntry(db: D1Database, entryId: number, options: OrtEntryOptions & OrtMode) {
  return importOrtEntry(db, entryId, options, await ortWriter(db, options))
}

async function importOrtEntry(db: D1Database, entryId: number, options: OrtEntryOptions, writer: OrtWriter | null): Promise<OrtSyncResult> {
  const found = await getEntry(db, entryId)
  if (!found || found.entry.hidden_at || found.entry.merged_into) {
    return { entryId, targets: 0, added: 0, skipped: 0, refs: [] }
  }
  const targets = ortTargetsForClaims(found.claims, options.unihanSources)
  if (!targets.length) return { entryId, targets: 0, added: 0, skipped: 0, refs: [] }

  const existing = existingOrtKeys(found.sightings)
  const cap = Math.min(options.maxPerEntry ?? IRG_ORT_SIGHTINGS_MAX, Math.max(0, SIGHTINGS_MAX - found.sightings.length))
  if (cap <= 0) return { entryId, targets: targets.length, added: 0, skipped: targets.length, refs: [] }

  const fetcher: OrtFetch = options.fetcher ?? fetch
  let added = 0
  let skipped = 0
  const refs: string[] = []

  for (const target of targets) {
    if (added >= cap) break
    if (existing.manualPages.has(target.key)) { skipped++; continue }
    const html = await fetchOrtHtml(target.url, fetcher)
    if (!html) { skipped++; continue }
    const record = parseOrtPage(html, target.ws, target.url)
    if (!record) { skipped++; continue }

    const serialKey = record.serial ? `${record.ws}:id:${record.serial}` : null
    if (serialKey && existing.manualPages.has(serialKey)) { skipped++; continue }

    for (const source of record.sources) {
      if (added >= cap) break
      const upperRef = source.sourceRef.toUpperCase()
      const scopedRefKey = `${record.ws}:ref:${upperRef}`
      if (existing.refs.has(scopedRefKey) || existing.refs.has(`*:ref:${upperRef}`)) {
        skipped++
        continue
      }

      if (writer) {
        const fields = mapOrtSourceToSighting(record, source)
        try {
          await addSighting(db, entryId, fields, [], writer)
        } catch (err) {
          if (err instanceof SightingLimitError) {
            return { entryId, targets: targets.length, added, skipped, refs }
          }
          throw err
        }
      }
      existing.refs.add(scopedRefKey)
      added++
      refs.push(source.sourceRef)
    }
  }

  return { entryId, targets: targets.length, added, skipped, refs }
}

function parseEncodingClaim(value: string, rawData: string | null): Claim | null {
  if (!rawData) return null
  try {
    const data = JSON.parse(rawData)
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null
    return { key: '00000000', kind: 'encoding', value, data: data as Record<string, unknown>, sightings: [], under: [] }
  } catch {
    return null
  }
}

/**
 * Runs a bounded cursor batch of IRG ORT citation syncs over live records carrying `encoding` claims.
 * Uses `ASSETS` (or an injected reader) to resolve Unihan IRG sources and skips `getEntry()` when a
 * record has no IRG Working Set targets.
 */
export async function syncOrtBatch(
  env: OrtBatchEnv,
  options: {
    entryId?: number
    afterId?: number
    limit?: number
    maxPerEntry?: number
    delayMs?: number
  } & OrtMode,
): Promise<OrtBatchResult> {
  const writer = await ortWriter(env.DB, options)
  const limit = Math.max(1, Math.min(options.limit ?? IRG_ORT_BATCH_DEFAULT, IRG_ORT_BATCH_MAX))
  const afterId = Math.max(0, options.afterId ?? 0)
  const delayMs = Math.max(
    0,
    Math.min(
      options.delayMs ?? (env.fetcher ? 0 : IRG_ORT_DELAY_DEFAULT_MS),
      IRG_ORT_DELAY_MAX_MS,
    ),
  )
  const rows = options.entryId !== undefined
    ? [{ id: options.entryId }]
    : (await env.DB.prepare(
      `SELECT e.id FROM entries e
       WHERE e.hidden_at IS NULL AND e.merged_into IS NULL AND e.id > ?
         AND EXISTS (SELECT 1 FROM claims c WHERE c.entry_id = e.id AND c.kind = 'encoding')
       ORDER BY e.id ASC LIMIT ?`,
    ).bind(afterId, limit).all<{ id: number }>()).results

  const claimsByEntry = new Map<number, Claim[]>()
  if (rows.length) {
    const placeholders = rows.map(() => '?').join(', ')
    const claimRows = (await env.DB.prepare(
      `SELECT entry_id, value, data FROM claims WHERE kind = 'encoding' AND entry_id IN (${placeholders})`,
    ).bind(...rows.map(r => r.id)).all<{ entry_id: number; value: string; data: string | null }>()).results
    for (const row of claimRows) {
      const claim = parseEncodingClaim(row.value, row.data)
      if (!claim) continue
      let list = claimsByEntry.get(row.entry_id)
      if (!list) claimsByEntry.set(row.entry_id, list = [])
      list.push(claim)
    }
  }

  const readUnihan = env.unihanSourcesFor
    ? async (chars: readonly string[]) => ({ sources: await env.unihanSourcesFor!(chars), failedBlocks: [] as string[] })
    : (chars: readonly string[]) => irgSourcesForChecked(chars, { assets: env.ASSETS, origin: env.origin })

  const results: OrtSyncResult[] = []
  const errors: { entryId: number; message: string }[] = []
  let processed = 0
  let added = 0

  for (const row of rows) {
    try {
      const claims = claimsByEntry.get(row.id) ?? []
      const unicodeChars = claims
        .filter(c => c.data?.charset === 'unicode')
        .map(c => encodedCharacter(c.value))
        .filter(Boolean)
      const { sources: unihanSources, failedBlocks } = unicodeChars.length
        ? await readUnihan(unicodeChars)
        : { sources: {}, failedBlocks: [] }
      if (failedBlocks.length) {
        errors.push({ entryId: row.id, message: `Unihan asset read failed for block(s): ${failedBlocks.join(', ')}` })
      }
      if (!ortTargetsForClaims(claims, unihanSources).length) continue
      if (processed > 0 && delayMs > 0) await new Promise(resolve => setTimeout(resolve, delayMs))
      const result = await importOrtEntry(env.DB, row.id, {
        unihanSources,
        fetcher: env.fetcher,
        maxPerEntry: options.maxPerEntry,
      }, writer)
      processed++
      added += result.added
      results.push(result)
    } catch (err) {
      errors.push({ entryId: row.id, message: err instanceof Error ? err.message : String(err) })
    }
  }

  const nextAfter = options.entryId === undefined && rows.length === limit ? rows.at(-1)!.id : null
  return { processed, scanned: rows.length, added, nextAfter, results, errors }
}
