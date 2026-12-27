// Server-side Unihan block reader for static/unihan/<block>.tsv.
// Uses Cloudflare's ASSETS binding in production/wrangler and falls back to SvelteKit's event.fetch
// in local Vite dev. Parsed blocks stay in a small bounded isolate cache; misses, HTML fallbacks
// and read errors are never cached, and concurrent misses for the same block share one read.
import { parseUnihan, unihanBlock, type UnihanRow } from '$lib/character-tables'
import { isIdeograph } from '$lib/ideographs'

export type UnihanAssets = { fetch(input: RequestInfo | URL): Promise<Response> }
export type UnihanContext = { assets?: UnihanAssets; fetch?: typeof fetch; origin?: string }

const BLOCK_CACHE_MAX = 32
const cache = new Map<string, Map<string, UnihanRow>>()
type BlockRead = { rows: Map<string, UnihanRow>; error: boolean }

const EMPTY_BLOCK = new Map<string, UnihanRow>()
const inflight = new Map<string, Promise<BlockRead>>()

function remember(block: string, rows: Map<string, UnihanRow>) {
  cache.delete(block)
  cache.set(block, rows)
  if (cache.size > BLOCK_CACHE_MAX) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
}

function looksLikeUnihanTsv(rows: Map<string, UnihanRow>): boolean {
  if (!rows.size) return false
  const firstKey = rows.keys().next().value
  return typeof firstKey === 'string' && [...firstKey].length === 1 && isIdeograph(firstKey)
}

async function fetchBlock(block: string, context: UnihanContext): Promise<BlockRead> {
  const path = `/unihan/${block}.tsv`
  try {
    let response: Response
    if (context.assets && context.origin) response = await context.assets.fetch(new URL(path, context.origin))
    else if (context.fetch) response = await context.fetch(path)
    else return { rows: EMPTY_BLOCK, error: true }
    if (response.status === 404) {
      await response.body?.cancel().catch(() => {})
      return { rows: EMPTY_BLOCK, error: false }
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {})
      return { rows: EMPTY_BLOCK, error: true }
    }
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
    if (contentType.includes('text/html')) {
      await response.body?.cancel().catch(() => {})
      return { rows: EMPTY_BLOCK, error: true }
    }
    const text = await response.text()
    if (/^\s*</.test(text)) return { rows: EMPTY_BLOCK, error: true }
    const rows = parseUnihan(text)
    if (!looksLikeUnihanTsv(rows)) return { rows: EMPTY_BLOCK, error: true }
    remember(block, rows)
    return { rows, error: false }
  } catch {
    return { rows: EMPTY_BLOCK, error: true }
  }
}

async function readBlock(block: string, context: UnihanContext): Promise<BlockRead> {
  const cached = cache.get(block)
  if (cached) {
    remember(block, cached)
    return { rows: cached, error: false }
  }
  const existing = inflight.get(block)
  if (existing) return existing
  const promise = fetchBlock(block, context).finally(() => inflight.delete(block))
  inflight.set(block, promise)
  return promise
}

/** The rows of the given ideographs, and the blocks that could not be read. */
async function rowsFor(ideographs: readonly string[], context: UnihanContext) {
  const loaded = new Map<string, Map<string, UnihanRow>>()
  const failedBlocks: string[] = []
  await Promise.all([...new Set(ideographs.map(unihanBlock))].map(async block => {
    const { rows, error } = await readBlock(block, context)
    if (error) failedBlocks.push(block)
    else if (rows.size) loaded.set(block, rows)
  }))
  return { rowOf: (char: string) => loaded.get(unihanBlock(char))?.get(char), failedBlocks }
}

const ideographsIn = (chars: readonly string[]) => [...new Set(chars.filter(char => [...char].length === 1 && isIdeograph(char)))]

/**
 * Looks up Unihan `kIRG_*Source` values and reports any block assets that failed to load
 * (network error, non-404 HTTP error, HTML fallback, or missing context).
 */
export async function irgSourcesForChecked(
  chars: readonly string[],
  context: UnihanContext,
): Promise<{ sources: Record<string, string[]>; failedBlocks: string[] }> {
  const ideographs = ideographsIn(chars)
  if (!ideographs.length) return { sources: {}, failedBlocks: [] }
  const { rowOf, failedBlocks } = await rowsFor(ideographs, context)
  const sources: Record<string, string[]> = {}
  for (const char of ideographs) {
    const raw = rowOf(char)?.sources
    if (!raw) continue
    const list = raw.split(' ').filter(Boolean)
    if (list.length) sources[char] = list
  }
  return { sources, failedBlocks }
}

/**
 * Looks up Unihan `kIRG_*Source` values for the given encoded characters. Non-ideographs and
 * characters with no Unihan sources are omitted; unreadable assets fail open with an empty map.
 */
export async function irgSourcesFor(chars: readonly string[], context: UnihanContext): Promise<Record<string, string[]>> {
  return (await irgSourcesForChecked(chars, context)).sources
}

const READING_FIELDS = { cmn: 'kMandarin', yue: 'kCantonese', ja: 'kJapanese', ko: 'kHangul', vi: 'kVietnamese' } as const

export type UnihanUse = {
  definition: string | null
  readings: { value: string; doculect: keyof typeof READING_FIELDS }[]
  /** The Unihan fields these come from. */
  fields: string[]
}

/**
 * The definition and readings Unihan gives each character. A character Unihan says nothing about has an
 * empty use; one whose block could not be read is left out.
 */
export async function unihanUsesFor(chars: readonly string[], context: UnihanContext): Promise<Record<string, UnihanUse>> {
  const ideographs = ideographsIn(chars)
  const { rowOf, failedBlocks } = await rowsFor(ideographs, context)
  const uses: Record<string, UnihanUse> = {}
  for (const char of ideographs) {
    if (failedBlocks.includes(unihanBlock(char))) continue
    const row = rowOf(char)
    const doculects = (Object.keys(READING_FIELDS) as (keyof typeof READING_FIELDS)[]).filter(doculect => row?.[doculect])
    uses[char] = {
      definition: row?.definition || null,
      readings: doculects.map(doculect => ({ value: row![doculect], doculect })),
      fields: [...(row?.definition ? ['kDefinition'] : []), ...doculects.map(doculect => READING_FIELDS[doculect])],
    }
  }
  return uses
}

/** Clears the in-isolate block cache (for tests). */
export function clearUnihanCache() {
  cache.clear()
  inflight.clear()
}
