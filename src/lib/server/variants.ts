// Server-side CJK variant expansion backed by sharded `han-variants` blocks (`/variants/<block>.tsv`)
// and bounded `relation` claims in D1. Uses Cloudflare's ASSETS binding in production/wrangler and
// falls back to SvelteKit's event.fetch in local Vite dev.
import { createVariantStore, parseVariantBlock, type VariantLink } from 'han-variants'
import { cleanIds, codePoints, encodedCharacter } from '$lib/ids'
import { isIdeograph } from '$lib/ideographs'

export type VariantAssets = { fetch(input: RequestInfo | URL): Promise<Response> }
export type VariantContext = { assets?: VariantAssets; fetch?: typeof fetch; origin?: string }

/** Maximum expanded variant forms merged into a single-character search (bounded for D1 bind limits). */
export const VARIANT_SEARCH_MAX = 18
const DB_RELATION_LIMIT = 24
const WRITTEN_CLAIM_RELATIONS = new Set(['variant', 'unifiable', 'erroneous'])

const BLOCK_CACHE_MAX = 64
const cache = new Map<string, string | null>()
const inflight = new Map<string, Promise<string | null>>()

function remember(block: string, text: string | null) {
  cache.delete(block)
  cache.set(block, text)
  if (cache.size > BLOCK_CACHE_MAX) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
}

async function fetchBlockText(block: string, context: VariantContext): Promise<string | null> {
  const path = `/variants/${block}.tsv`
  try {
    let response: Response
    if (context.assets && context.origin) response = await context.assets.fetch(new URL(path, context.origin))
    else if (context.fetch) response = await context.fetch(path)
    else return null
    if (response.status === 404) {
      await response.body?.cancel().catch(() => {})
      remember(block, null)
      return null
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {})
      return null
    }
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
    if (contentType.includes('text/html')) {
      await response.body?.cancel().catch(() => {})
      return null
    }
    const text = await response.text()
    if (/^\s*</.test(text)) return null
    // Verify it parses cleanly before caching.
    parseVariantBlock(text)
    remember(block, text)
    return text
  } catch {
    return null
  }
}

async function readBlockText(block: string, context: VariantContext): Promise<string | null> {
  if (cache.has(block)) {
    const cached = cache.get(block)!
    remember(block, cached)
    return cached
  }
  const existing = inflight.get(block)
  if (existing) return existing
  const promise = fetchBlockText(block, context).finally(() => inflight.delete(block))
  inflight.set(block, promise)
  return promise
}

// Indexed lookup via `claims_by_value (kind, value)` for records stating a variant relation to `char`.
export const incomingRelationVariantsStatement = (db: D1Database, char: string) => {
  const code = codePoints(char)
  return db.prepare(`SELECT e.ids, c.value AS encoding
    FROM claims k
    CROSS JOIN entries e ON e.id = k.entry_id
    LEFT JOIN claims c ON c.entry_id = e.id AND c.kind = 'encoding' AND json_extract(c.data, '$.charset') = 'unicode'
    WHERE k.kind = 'relation' AND k.value IN (?, ?, ?)
      AND json_extract(k.data, '$.relationship') IN ('variant', 'unifiable', 'erroneous')
      AND e.merged_into IS NULL AND e.hidden_at IS NULL
    LIMIT ${DB_RELATION_LIMIT}`).bind(char, code, code.toLowerCase())
}

// Indexed lookup via `claims_by_value (kind, value)` for a record encoded as `char` and its own outgoing variant relations.
export const outgoingRelationVariantsStatement = (db: D1Database, char: string) => {
  const code = codePoints(char)
  return db.prepare(`SELECT r.value, json_extract(r.data, '$.relationship') AS relationship
    FROM claims k
    CROSS JOIN entries e ON e.id = k.entry_id
    JOIN claims r ON r.entry_id = e.id AND r.kind = 'relation'
    WHERE k.kind = 'encoding' AND k.value IN (?, ?)
      AND json_extract(k.data, '$.charset') = 'unicode'
      AND json_extract(r.data, '$.relationship') IN ('variant', 'unifiable', 'erroneous')
      AND e.merged_into IS NULL AND e.hidden_at IS NULL
    LIMIT ${DB_RELATION_LIMIT}`).bind(code, code.toLowerCase())
}

async function dbRelationVariants(db: D1Database, char: string): Promise<string[]> {
  try {
    const [incoming, outgoing] = await db.batch<{ ids?: string | null; encoding?: string | null; value?: string; relationship?: string }>([
      incomingRelationVariantsStatement(db, char),
      outgoingRelationVariantsStatement(db, char),
    ])
    const found: string[] = []
    const seen = new Set<string>([char])
    const add = (raw: string | null | undefined) => {
      if (!raw) return
      const cleaned = cleanIds(raw.trim())
      if (!cleaned || seen.has(cleaned) || /^R\+\d+$/i.test(cleaned)) return
      seen.add(cleaned)
      found.push(cleaned)
    }
    for (const row of incoming.results) {
      if (row.encoding) add(encodedCharacter(row.encoding))
      if (row.ids) add(row.ids)
    }
    for (const row of outgoing.results) {
      if (!row.relationship || !WRITTEN_CLAIM_RELATIONS.has(row.relationship) || !row.value) continue
      const ch = encodedCharacter(row.value)
      add(ch || row.value)
    }
    return found
  } catch {
    return []
  }
}

/**
 * Expands a single-character search query into its widened variant forms from `han-variants`
 * (2-hop over widened edges) plus bounded D1 `relation` claims, excluding the character itself.
 */
export async function expandQueryVariants(
  char: string,
  context: VariantContext,
  db?: D1Database,
  limit = VARIANT_SEARCH_MAX,
): Promise<{ variants: string[]; direct: VariantLink[] }> {
  const trimmed = char.trim()
  if ([...trimmed].length !== 1 || !isIdeograph(trimmed)) return { variants: [], direct: [] }
  const store = createVariantStore(block => readBlockText(block, context))
  const [expanded, lookup, fromDb] = await Promise.all([
    store.expand(trimmed, { limit, hops: 2 }),
    store.lookup(trimmed),
    db ? dbRelationVariants(db, trimmed) : Promise.resolve([]),
  ])
  const seen = new Set<string>([trimmed])
  const variants: string[] = []
  // Prioritize live D1 relation claims (guaranteed to exist in this DB) before static han-variants expansion.
  for (const item of [...fromDb, ...expanded]) {
    if (seen.has(item)) continue
    seen.add(item)
    variants.push(item)
    if (variants.length >= limit) break
  }
  return { variants, direct: lookup.links }
}

/** Clears the in-isolate block cache (for tests). */
export function clearVariantsCache() {
  cache.clear()
  inflight.clear()
}
