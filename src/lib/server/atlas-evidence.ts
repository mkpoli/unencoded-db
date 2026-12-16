// Read-only source lookup for the new record form.
import { dateText } from '$lib/dates'
import { cleanSourceUrl } from '$lib/source-url'
import { CONTEXTS, SIGHTING_TYPES, storeChosen, STYLES, VIAS_MAX, type Context } from '$lib/scripts'
import type { SightingFields, Via } from './entries'

export const DEFAULT_ATLAS_ORIGIN = 'https://glyphatlas.org'

const LIST_LIMIT = 100
const MAX_LIST_PAGES = 5
const REQUEST_TIMEOUT_MS = 15_000
const REDIRECTS_MAX = 2

export type AtlasDateAxis = {
  text?: string | null
  label?: string | null
  start?: number | null
  end?: number | null
}

export type AtlasDating = {
  witness?: AtlasDateAxis | null
  composed?: AtlasDateAxis | null
}

export type AtlasSourceObject = {
  title?: string | null
  document_id?: string | null
  author?: string | null
  holder?: string | null
  publisher?: string | null
  shelfmark?: string | null
  page?: number | string | null
  record_url?: string | null
}

export type AtlasListingItem = {
  id: string
  origin?: string | null
  state?: string | null
  withheld?: boolean | null
  document?: string | null
  source?: string | AtlasSourceObject | null
  year?: number | null
  style?: string | null
  label?: string | null
  written_character?: string | null
  dating?: AtlasDating | null
  image?: string | null
}

export type AtlasCropDetail = AtlasListingItem & {
  production?: string | null
  author?: string | null
  publisher?: string | null
  holder?: string | null
  shelfmark?: string | null
  page_number?: number | null
  licence?: string | null
  attribution?: string | null
  rights_url?: string | null
  record_url?: string | null
  honkoku_url?: string | null
  context_image?: string | null
  context?: boolean | null
  proxyable?: boolean | null
}

/** Raised when Glyph Atlas is unreachable, rate-limiting or temporarily unavailable. */
export class AtlasTransientError extends Error {
  readonly status?: number
  constructor(message: string, status?: number) {
    super(message)
    this.name = 'AtlasTransientError'
    this.status = status
  }
}

export type AtlasClient = {
  origin: string
  listCheckedCrops(codePoint: string, options?: { maxPages?: number }): Promise<AtlasListingItem[]>
  getCrop(cropId: string): Promise<AtlasCropDetail | null>
}

/** Format a character or IDS sequence as Glyph Atlas's hyphen-separated `U+XXXX` code point slug. */
export function toCodePointSlug(text: string): string {
  return [...text].map(char => 'U+' + char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')).join('-')
}

function normalizeOrigin(raw: string | undefined): string {
  const value = (raw ?? DEFAULT_ATLAS_ORIGIN).trim().replace(/\/+$/, '')
  const url = new URL(value)
  if (!/^https?:$/.test(url.protocol)) throw new Error(`Invalid Glyph Atlas origin: ${raw}`)
  return url.origin
}

/** Encode a crop id the same way Glyph Atlas's `citation.ts` (`idPath`) writes it in URLs. */
export const cropPathSegment = (id: string) => encodeURIComponent(id).replace(/%3A/gi, ':').replace(/%40/gi, '@')

export const cropPageUrl = (origin: string, cropId: string) => `${normalizeOrigin(origin)}/crop/${cropPathSegment(cropId)}`

export function createAtlasClient(options: {
  origin?: string
  service?: Fetcher
  pass?: string
  fetch?: typeof fetch
} = {}): AtlasClient {
  const origin = normalizeOrigin(options.origin)
  const fetchFn = options.fetch ?? globalThis.fetch
  const headersFor = (accept: string): HeadersInit => ({
    accept,
    ...(options.pass ? { 'x-rate-limit-pass': options.pass } : {}),
  })

  async function request(url: URL, accept: string): Promise<Response> {
    const init: RequestInit = { headers: headersFor(accept), redirect: 'manual', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
    if (options.service) {
      try {
        return await options.service.fetch(new Request(url.href, init))
      } catch (cause) {
        // Local `wrangler dev` rejects when a declared service binding is not running alongside.
        if (cause instanceof Error && /local dev|not running/i.test(cause.message)) return await fetchFn(url, init)
        throw new AtlasTransientError(`Glyph Atlas service request failed: ${cause instanceof Error ? cause.message : String(cause)}`)
      }
    }
    try {
      return await fetchFn(url, init)
    } catch (cause) {
      throw new AtlasTransientError(`Glyph Atlas request failed: ${cause instanceof Error ? cause.message : String(cause)}`)
    }
  }

  async function requestJson(path: string): Promise<{ status: number; data: unknown } | null> {
    let url = new URL(path, origin)
    for (let hop = 0; ; hop++) {
      const response = await request(url, 'application/json')
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location')
        void response.body?.cancel().catch(() => {})
        if (!location || hop >= REDIRECTS_MAX) throw new AtlasTransientError(`Glyph Atlas redirect failed (${response.status})`, response.status)
        const next = new URL(location, url)
        if (next.origin !== origin) throw new AtlasTransientError('Glyph Atlas redirected off-origin', response.status)
        url = next
        continue
      }
      if (response.status === 404) {
        void response.body?.cancel().catch(() => {})
        return null
      }
      if (response.status === 429 || response.status >= 500) {
        void response.body?.cancel().catch(() => {})
        throw new AtlasTransientError(`Glyph Atlas returned ${response.status} for ${url.pathname}`, response.status)
      }
      if (!response.ok) {
        void response.body?.cancel().catch(() => {})
        return null
      }
      try {
        return { status: response.status, data: await response.json() }
      } catch {
        throw new AtlasTransientError(`Invalid JSON from Glyph Atlas at ${url.pathname}`, response.status)
      }
    }
  }

  async function listEndpoint(basePath: string, maxPages: number): Promise<AtlasListingItem[]> {
    const collected: AtlasListingItem[] = []
    let cursor: string | null = null
    for (let page = 0; page < maxPages; page++) {
      const path = cursor ? `${basePath}&after=${encodeURIComponent(cursor)}` : basePath
      const res = await requestJson(path)
      if (!res?.data || typeof res.data !== 'object') break
      const payload = res.data as { items?: unknown; next?: unknown }
      if (!Array.isArray(payload.items) || !payload.items.length) break
      for (const item of payload.items as AtlasListingItem[]) {
        if (item && typeof item.id === 'string' && item.id.length > 0 && item.state === 'checked' && !item.withheld) {
          collected.push(item)
        }
      }
      const next = typeof payload.next === 'string' && payload.next ? payload.next : null
      if (!next || next === cursor) break
      cursor = next
    }
    return collected
  }

  return {
    origin,
    async listCheckedCrops(codePoint: string, opts?: { maxPages?: number }): Promise<AtlasListingItem[]> {
      const encoded = encodeURIComponent(codePoint)
      const maxPages = Math.max(1, Math.min(opts?.maxPages ?? MAX_LIST_PAGES, 10))
      const [occ, cand] = await Promise.all([
        listEndpoint(`/layers/occurrences?code_point=${encoded}&state=checked&order=year&limit=${LIST_LIMIT}&scope=character`, maxPages),
        listEndpoint(`/layers/candidates?code_point=${encoded}&order=year&limit=${LIST_LIMIT}&scope=character`, maxPages),
      ])
      return [...occ, ...cand]
    },
    async getCrop(cropId: string): Promise<AtlasCropDetail | null> {
      const found = await requestJson(`/atlas/characters/${cropPathSegment(cropId)}`)
      if (!found?.data || typeof found.data !== 'object') return null
      return found.data as AtlasCropDetail
    },
  }
}

const clean = (raw: unknown, max: number): string | null => {
  if (typeof raw !== 'string') return null
  const value = raw.normalize('NFC').replace(/\s+/gu, ' ').trim()
  return value ? value.slice(0, max) : null
}

function itemYear(item: Pick<AtlasListingItem, 'year' | 'dating'>): number | null {
  if (typeof item.year === 'number' && Number.isFinite(item.year)) return item.year
  const axis = item.dating?.witness ?? item.dating?.composed
  const candidate = axis?.start ?? axis?.end
  return typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : null
}

/** Prefer the earliest reviewed crop, breaking ties in favour of local sources. */
export function selectPrefillCrop(items: readonly AtlasListingItem[]): AtlasListingItem | undefined {
  const byId = new Map<string, AtlasListingItem>()
  for (const item of items) {
    if (!item.id || item.state !== 'checked' || item.withheld) continue
    const prior = byId.get(item.id)
    // Prefer local collected metadata if the same crop id appears twice.
    if (!prior || (prior.origin !== 'local' && item.origin === 'local')) byId.set(item.id, item)
  }
  const sorted = [...byId.values()].sort((a, b) => {
    const ya = itemYear(a), yb = itemYear(b)
    const aDated = ya !== null, bDated = yb !== null
    if (aDated !== bDated) return aDated ? -1 : 1
    if (aDated && bDated && ya !== yb) return ya - yb
    const aLocal = a.origin === 'local' ? 0 : 1
    const bLocal = b.origin === 'local' ? 0 : 1
    if (aLocal !== bLocal) return aLocal - bLocal
    return a.id.localeCompare(b.id)
  })
  return sorted[0]
}

/** Whether a crop's image licence allows copying into RCC's CC BY-SA 4.0 media bucket. */
export function isOpenImageLicence(licence: string | null | undefined): boolean {
  if (!licence) return false
  const value = licence.trim().toLowerCase()
  if (!value || value === 'unknown' || value === 'restricted' || value === 'none stated') return false
  if (/(?:^|[-/\s])(nc|nd)(?:[-/\s]|$)/.test(value)) return false
  // Note: RS-NOC-CR ("No Copyright - Contractual Restrictions") is intentionally excluded.
  if (/^(?:cc0(?:-1\.0)?|pd|pdm(?:-1\.0)?|kogl-1|mit|apache-2\.0|unicode-3\.0|bespoke-free)$/.test(value)) return true
  if (/^cc-by(?:-(?:sa-)?\d+(?:\.\d+)?(?:-[a-z]{2})?)?$/.test(value)) return true
  if (/creativecommons\.org\/publicdomain\/(?:mark|zero)\//.test(value)) return true
  if (/creativecommons\.org\/licenses\/by(?:-sa)?\//.test(value)) return true
  return false
}

export function mapStyle(style: string | null | undefined): (typeof STYLES)[number] | null {
  switch (style?.trim().toLowerCase()) {
    case 'regular':
    case 'ming':
    case 'gothic': return 'regular'
    case 'running':
    case 'cursive': return 'semi_cursive'
    case 'seal': return 'seal'
    case 'clerical': return 'clerical'
    case 'mixed': return 'other'
    default: return null
  }
}

export function mapContexts(crop: Pick<AtlasCropDetail, 'production'>): string | null {
  const production = crop.production?.toLowerCase() ?? ''
  const chosen = new Set<Context>(production.includes('manuscript') || production.includes('hand') ? ['handwriting'] : ['running_text'])
  return storeChosen(CONTEXTS, chosen)
}

function cleanHttpUrl(raw: unknown): string | null {
  const value = clean(raw, 1000)
  return value && /^https?:\/\//i.test(value) ? cleanSourceUrl(value) : null
}

function datingText(crop: Pick<AtlasCropDetail, 'dating' | 'year'>): string | null {
  const witness = crop.dating?.witness
  const composed = crop.dating?.composed
  const raw = witness?.text ?? witness?.label ?? composed?.text ?? composed?.label ?? (typeof crop.year === 'number' && Number.isFinite(crop.year) ? String(crop.year) : null)
  return dateText(raw)
}

/** Map a Glyph Atlas crop detail record into RCC's `SightingFields` with original book citation and Glyph Atlas `via`. */
export function mapCropToSighting(crop: AtlasCropDetail, atlasOrigin = DEFAULT_ATLAS_ORIGIN): SightingFields {
  const sourceObj: AtlasSourceObject = crop.source && typeof crop.source === 'object' ? crop.source : {}
  const title = clean(typeof crop.source === 'string' ? crop.source : sourceObj.title, 300)
  const author = clean(crop.author ?? sourceObj.author, 300)
  const holder = clean(crop.holder ?? sourceObj.holder, 300)
  const publisher = clean(crop.publisher ?? sourceObj.publisher ?? holder, 300)
  const shelfmark = clean(crop.shelfmark ?? sourceObj.shelfmark, 200)
  const pageNum = typeof crop.page_number === 'number' && Number.isInteger(crop.page_number) && crop.page_number > 0
    ? String(crop.page_number)
    : clean(sourceObj.page != null ? String(sourceObj.page) : null, 80)
  const recordUrl = cleanHttpUrl(crop.record_url ?? sourceObj.record_url)
  const honkokuUrl = cleanHttpUrl(crop.honkoku_url)
  const directUrl = recordUrl ?? honkokuUrl
  const originalDate = datingText(crop)

  const placeParts = [title, pageNum ? `p. ${pageNum}` : null, holder].filter((part): part is string => Boolean(part))
  const place = (placeParts.join(', ') || 'Glyph Atlas').slice(0, 500)

  const vias: Via[] = []
  if (honkokuUrl && recordUrl && honkokuUrl !== recordUrl) {
    let container: string | null = null
    try {
      const host = new URL(honkokuUrl).hostname.toLowerCase()
      if (host === 'honkoku.org' || host.endsWith('.honkoku.org')) container = 'みんなで翻刻'
    } catch { /* ignore */ }
    vias.push({
      url: honkokuUrl,
      title,
      author: null,
      publisher: null,
      report_date: null,
      container,
      source_kind: null,
      publication_kind: null,
      volume: null,
      number: null,
      quote: null,
    })
  }

  const label = clean(crop.written_character ?? crop.label, 80)
  vias.push({
    url: cleanSourceUrl(cropPageUrl(atlasOrigin, crop.id)),
    title: label ? `${label} — Glyph Atlas` : `Glyph Atlas (${crop.id})`,
    author: null,
    publisher: 'Glyph Atlas',
    report_date: null,
    container: 'Glyph Atlas',
    source_kind: null,
    publication_kind: 'website',
    volume: null,
    number: null,
    quote: null,
  })

  const noteLines = [
    shelfmark && `Shelfmark: ${shelfmark}`,
    clean(crop.attribution, 300) && `Image: ${clean(crop.attribution, 300)}`,
    clean(crop.licence, 120) && crop.licence?.trim().toLowerCase() !== 'unknown' && `Licence: ${clean(crop.licence, 120)}`,
  ].filter((line): line is string => Boolean(line))

  return {
    place,
    url: directUrl,
    title,
    author,
    publisher,
    report_date: null,
    container: null,
    source_kind: null,
    publication_kind: null,
    volume: null,
    number: null,
    vias: vias.slice(0, VIAS_MAX),
    original_date: originalDate,
    page: pageNum,
    contexts: mapContexts(crop),
    style: mapStyle(crop.style),
    types: storeChosen(SIGHTING_TYPES, new Set(['attestation'])),
    note: noteLines.length ? noteLines.join('\n').slice(0, 5000) : null,
    quotes: null,
    // A crop's document can be a dictionary or another compilation, so closeness is left for a person to say.
    closeness: null,
  }
}
