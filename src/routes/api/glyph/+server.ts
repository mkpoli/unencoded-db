import { json, type RequestEvent } from '@sveltejs/kit'
import { isDescription } from 'ids-input'
import { claimsOf, layoutOf } from '$lib/claims'
import { composerDrawing, glyphStyleOf } from '$lib/composer'
import { cleanIds } from '$lib/ids'
import { cleanMatrices, layoutForStyle, layoutText } from '$lib/layout'
import { env } from '$lib/server/guard'
import { drawGlyph, UndrawableError } from '$lib/server/glyphs'
import { entrySnapshot } from '$lib/server/revisions'
import { inWorkingSet } from '$lib/server/working-sets'
import type { RequestHandler } from './$types'

// How long a description the composer cannot draw is remembered, here and in the browser. It is short,
// since a later build may draw it at the same address.
const UNDRAWABLE = 'public, max-age=600'

type EdgeCache = { put(req: Request, res: Response): Promise<void> }
const edgeCache = (): EdgeCache | null => (globalThis as unknown as { caches?: { default?: EdgeCache } }).caches?.default ?? null

// The adapter keeps only answers under 400 at the edge, where it looks before this route runs, so
// this answer is put there by hand. Nothing is kept in the bucket: asking again after it lapses
// composes again.
async function undrawable(event: RequestEvent) {
  const response = json({ undrawable: true }, { status: 404, headers: { 'cache-control': UNDRAWABLE } })
  const cache = edgeCache()
  if (cache) {
    const store = cache.put(new Request(event.url.href), response.clone()).catch(() => {})
    if (event.platform?.ctx) event.platform.ctx.waitUntil(store)
    else await store
  }
  return response
}

// A record's description drawn on demand, with the record's layout when it has one: the page shows
// what is already cached, and asks here for the rest. Only the descriptions a visible record states
// draw, each with its own layout, and those of the IRG working sets, without one, so the route cannot
// be used as a general compositor. A description
// the composer cannot draw answers 404 with `undrawable`, for a short while; storage that failed
// answers 503, which is never remembered, so the next request draws.
export const GET: RequestHandler = async (event) => {
  const raw = event.url.searchParams.get('ids') ?? '', given = event.url.searchParams.get('layout') ?? ''
  const rawParts = event.url.searchParams.get('parts')
  if (rawParts !== null && rawParts !== '1') return new Response(null, { status: 404 })
  const parts = rawParts === '1'
  const rawRev = event.url.searchParams.get('rev')
  const rev = rawRev === null ? null : /^[1-9]\d{0,15}$/.test(rawRev) ? Number(rawRev) : NaN
  if (Number.isNaN(rev)) return new Response(null, { status: 404 })
  const asked = event.url.searchParams.get('style'), style = glyphStyleOf(asked)
  if (asked !== null && asked !== style) return new Response(null, { status: 404 })
  const ids = cleanIds(raw)
  if (raw.length > 200 || given.length > 8000 || (!ids || ([...ids].length > 1 && !isDescription(ids)))) return new Response(null, { status: 404 })
  const layout = layoutText(cleanMatrices(given, ids)) || null
  if (given && !layout) return new Response(null, { status: 404 })
  // The address names the export and the composer, and the answer is cached for a year: a drawing
  // made by another of either must not answer for this one.
  if (event.url.searchParams.get('v') !== composerDrawing(style, Boolean(layout) || parts, parts)) return new Response(null, { status: 404 })
  const bindings = env(event)
  // Match the layout of this face on a visible claim. An empty face map can explicitly
  // override a legacy shared layout, so test for its presence before looking at the shared map.
  const facePath = `$.layout.faces."${style}"`
  const visible = await bindings.DB.prepare(`
    SELECT 1 FROM claims k CROSS JOIN entries e ON e.id = k.entry_id
    WHERE k.kind = 'ids' AND k.value = ? AND e.hidden_at IS NULL AND e.merged_into IS NULL
      AND CASE
        WHEN json_type(k.data, ?) = 'object' THEN NULLIF(json_extract(k.data, ?), '{}')
        WHEN json_type(k.data, '$.layout.faces') = 'object' THEN json_extract(k.data, '$.layout.shared')
        ELSE json_extract(k.data, '$.layout')
      END IS ?
    LIMIT 1
  `).bind(ids, facePath, facePath, layout).first()
  let authorized = Boolean(visible)
  if (!authorized && rev !== null) {
    const past = await bindings.DB.prepare(`
      SELECT r.snapshot FROM revisions r JOIN entries e ON e.id = r.entry_id
      WHERE r.id = ? AND r.sighting_id IS NULL AND r.redacted_at IS NULL
        AND (e.hidden_at IS NULL OR e.removed_by IS NOT NULL AND e.check_id IS NULL) AND e.merged_into IS NULL
      LIMIT 1
    `).bind(rev).first<{ snapshot: string }>()
    const snapshot = past && entrySnapshot(past.snapshot)
    if (snapshot) {
      authorized = claimsOf(snapshot.claims, 'ids').some(
        claim => claim.value === ids && (layoutText(layoutForStyle(layoutOf(claim), style)) || null) === layout,
      )
    }
  }
  let listed = false
  if (!authorized && !layout && !parts) {
    try {
      listed = await inWorkingSet(ids, bindings.ASSETS, event.url.origin)
    } catch {
      return new Response(null, { status: 503, headers: { 'cache-control': 'no-store' } })
    }
  }
  if (!authorized && !listed) return new Response(null, { status: 404 })
  let path
  const ctx = event.platform?.ctx
  const later = ctx ? (work: Promise<unknown>) => ctx.waitUntil(work) : undefined
  try {
    path = await drawGlyph(bindings.MEDIA, { ids, layout, parts }, { assets: bindings.ASSETS, origin: event.url.origin, style, later })
  } catch (error) {
    if (error instanceof UndrawableError) return undrawable(event)
    return new Response(null, { status: 503, headers: { 'cache-control': 'no-store' } })
  }
  if (!path) return undrawable(event)
  // Revision-only drawings bypass the edge cache so redacting a revision takes effect immediately.
  const cacheControl = visible || listed ? 'public, max-age=31536000, immutable' : 'no-store'
  return json({ d: path }, { headers: { 'cache-control': cacheControl } })
}
