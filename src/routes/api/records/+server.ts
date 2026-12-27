import { json } from '@sveltejs/kit'
import { alsoSearch, searchFound, tilesOf } from '$lib/server/entries'
import { env } from '$lib/server/guard'
import { tagList } from '$lib/server/tags'
import { expandQueryVariants, isVariantExpandableQuery } from '$lib/server/variants'
import { exactTagMatches, extractHashTags } from '$lib/tag-search'
import { positiveId, recordNamed } from '../../_submission.server'
import type { RequestHandler } from './$types'

/** How many records a picker lists for what is typed. */
const PICKED_MAX = 8
const QUERY_MAX = 200

// The records a picker offers for what is typed: the one it names by number, code or address first, then
// the newest the browse search finds, under the other spellings the browser found (`also`) and attested
// 異體字 variants (unless `?exact=1`) too. `exclude` leaves out the record the picker is on.
export const GET: RequestHandler = async (event) => {
  const query = (event.url.searchParams.get('q') ?? '').trim()
  if (!query || query.length > QUERY_MAX) return json([])
  const exclude = positiveId(event.url.searchParams.get('exclude'))
  const exact = event.url.searchParams.get('exact') === '1'
  const db = env(event).DB
  const named = recordNamed(query)
  const tags = await tagList(db)
  const { tags: hashTags, rest: searchQuery } = extractHashTags(query, tags)
  const matchedTags = searchQuery ? exactTagMatches(searchQuery, tags) : []
  const also = alsoSearch(searchQuery, event.url.searchParams.getAll('also'))
  const expanded = !exact && isVariantExpandableQuery(searchQuery)
    ? await expandQueryVariants(searchQuery, { assets: event.platform?.env?.ASSETS, fetch: event.fetch, origin: event.url.origin }, db, 10)
    : { variants: [], derived: [] }
  const attested = await searchFound(db, { query: searchQuery, hashTags, matchedTags, also, variants: expanded.variants }, PICKED_MAX + 2)
  const picked = [...new Set([...(named ? [named] : []), ...(attested ?? [])])].filter(id => id !== exclude)
  if (picked.length < PICKED_MAX && expanded.derived.length) {
    const derivedIds = expanded.derived.map(item => item.ids)
    const fallback = await searchFound(db, { query: searchQuery, hashTags, matchedTags, also, variants: derivedIds }, PICKED_MAX + 2)
    for (const id of fallback ?? []) {
      if (id !== exclude && !picked.includes(id)) picked.push(id)
      if (picked.length >= PICKED_MAX) break
    }
  }
  const tiles = await tilesOf(db, picked)
  return json(picked.flatMap(id => {
    const tile = tiles.get(id)
    return tile ? [{ id, ids: tile.ids, layout: tile.layout, cover_key: tile.cover_key }] : []
  }).slice(0, PICKED_MAX))
}
