import { taxonomy } from '$lib/server/tags'
import { error, redirect } from '@sveltejs/kit'
import { alsoSearch, blockTag, counts, creatorCounts, creatorTag, cursorOf, decadeTag, excludeFacetTags, list, listTag, markTags, pageCount, pageCursor, pageOf, radicalTag, requiredFacetTags, searchProblem, searchTotal, yearRangeOf } from '$lib/server/entries'
import { env } from '$lib/server/guard'
import { tileGlyphs } from '$lib/server/glyphs'
import { tileCuts } from '$lib/server/tile-cuts'
import { expandQueryVariants, isVariantExpandableQuery, VARIANT_SEARCH_MAX } from '$lib/server/variants'
import { parseRecordCode, recordCode } from '$lib/code'
import { orderOf, pageSizeOf, seedOf } from '$lib/order'
import { BROWSE_PREFS_COOKIE, cleanExcludeTags, parseBrowsePrefs, parseYearBound } from '$lib/browse-prefs'
import { exactTagMatches, extractHashTags } from '$lib/tag-search'
import type { PageServerLoad } from './$types'

const FILTER_PARAMS = ['q', 'filter', 'block', 'collection', 'contains', 'tag', 'genre', 'script', 'creator', 'radical', 'decade', 'in', 'out', 'not', 'from', 'to', 'after', 'page'] as const

export const load: PageServerLoad = async (event) => {
  const { searchParams } = event.url
  const db = env(event).DB
  // When opening the bare browse root with no filter params, apply the reader's remembered exclusions/year range if set.
  if (!FILTER_PARAMS.some(key => searchParams.has(key))) {
    const saved = parseBrowsePrefs(event.cookies?.get?.(BROWSE_PREFS_COOKIE))
    if (saved.excludeTags.length || saved.yearFrom !== null || saved.yearTo !== null) {
      const next = new URL(event.url)
      for (const item of saved.excludeTags) next.searchParams.append('not', item)
      if (saved.yearFrom !== null) next.searchParams.set('from', String(saved.yearFrom))
      if (saved.yearTo !== null) next.searchParams.set('to', String(saved.yearTo))
      redirect(302, `${next.pathname}${next.search}`)
    }
  }
  // Legacy ?script= links resolve to their script tag (or drop ?script=other) via permanent redirect.
  const rawScript = searchParams.get('script')?.normalize('NFC').trim() || null
  if (rawScript) {
    const next = new URL(event.url)
    next.searchParams.delete('script')
    if (rawScript === 'other') redirect(301, `${next.pathname}${next.search}`)
    const { tags } = await taxonomy(db)
    const matched = tags.find(item => item.name === rawScript || item.label === rawScript || item.aliases.includes(rawScript))
    if (!matched) error(404)
    if (!next.searchParams.get('tag') && !next.searchParams.get('genre') && !next.searchParams.get('collection')) {
      next.searchParams.set('tag', matched.name)
    }
    redirect(301, `${next.pathname}${next.search}`)
  }
  const filter = searchParams.get('filter') || null
  const block = searchParams.get('block') || null
  // Collections, component sub-scripts, and tags narrow the list: ?collection=, ?contains= (repeatable), ?tag= (repeatable, or legacy ?genre=).
  const collection = searchParams.get('collection')?.normalize('NFC').trim() || null
  const submittedTags = (searchParams.has('tag') ? searchParams.getAll('tag') : searchParams.getAll('genre')).map(v => v.normalize('NFC').trim()).filter(Boolean)
  const rawContains = [...new Set([...searchParams.getAll('contains').map(v => v.normalize('NFC').trim()).filter(Boolean), ...submittedTags.filter(v => v.startsWith('cs:')).map(v => v.slice(3)).filter(Boolean)])]
  const rawTags = [...new Set(submittedTags.filter(v => !v.startsWith('cs:')))]
  const rawFacets = [
    ...(collection ? [`c:${collection}`] : []),
    ...rawContains.map(v => `cs:${v}`),
    ...rawTags.map(v => `t:${v}`),
  ]
  // A maker keeps the list to the records that name them as the one who made the character: ?creator=陸貫一.
  const requestedCreator = searchParams.get('creator')?.normalize('NFC').trim() || null
  // A radical keeps the list to the records filed under its path: ?radical=儿兄克.
  const radical = searchParams.get('radical') || null
  // A decade keeps the list to the records first seen in it: ?decade=1930.
  const decade = searchParams.get('decade') || null
  // Excluded tags leave matching records out of the list: ?not=擬造字, repeatable.
  const rawExcluded = searchParams.getAll('not').map(v => v.normalize('NFC').trim()).filter(Boolean)
  // Year bounds narrow dated records to an inclusive range: ?from=1600&to=1949.
  const rawFrom = parseYearBound(searchParams.get('from')), rawTo = parseYearBound(searchParams.get('to'))
  // A marked work keeps the list to the records in it or to the ones not in it: ?in=, ?out=, each as often as needed.
  const within = [...new Set(searchParams.getAll('in'))], without = [...new Set(searchParams.getAll('out'))]
  const query = (searchParams.get('q') ?? '').trim()
  // Single-character queries widen to attested 異體字 variants by default; ?exact=1 restricts to the typed character alone.
  const exact = searchParams.get('exact') === '1'
  // ?sort= names an order other than most evidence first; ?after= is the place a further page starts from.
  const order = orderOf(searchParams.get('sort'))
  const placed = searchParams.get('after')
  // ?page= opens a list at a numbered page, in place of ?after=.
  // ?per= names a page size other than the usual one.
  const per = pageSizeOf(searchParams.get('per'))
  const number = searchParams.get('page') ? pageOf(searchParams.get('page')) : 1
  if (!order || !cursorOf(order, placed) || number === null || per === null || (number > 1 && placed !== null)) error(404)
  // A shuffled list is dealt a random start once, and the address keeps it for its further pages.
  const seed = order === 'random' ? seedOf(searchParams.get('seed')) : null
  if (order === 'random' && seed === null) {
    if (searchParams.has('seed') || placed !== null) error(404)
    const dealt = new URL(event.url)
    dealt.searchParams.set('seed', String(crypto.getRandomValues(new Uint32Array(1))[0]))
    redirect(302, `${dealt.pathname}${dealt.search}`)
  }
  if (!listTag(filter) || blockTag(filter, block) === undefined || !requiredFacetTags(rawFacets) || !excludeFacetTags(rawExcluded) || rawFrom === undefined || rawTo === undefined || !yearRangeOf(rawFrom, rawTo) || creatorTag(requestedCreator) === undefined || radicalTag(radical) === undefined || decadeTag(decade) === undefined || !markTags(within, without)) error(404)
  const searchError = searchProblem(query)
  // A record's code typed whole, R+0022 or 天天玄玄, opens the record it names.
  const coded = placed === null && number === 1 ? parseRecordCode(query) : null
  // A retired number opens too, and says so. What a moderator hid does not.
  const creator = creatorTag(requestedCreator)?.slice(2) ?? null
  const [{ tags, groups }, creators, totals, named] = await Promise.all([
    taxonomy(db),
    creatorCounts(db),
    counts(db),
    coded ? db.prepare('SELECT e.id FROM entries e LEFT JOIN entries m ON m.id = e.merged_into WHERE e.id = ? AND (e.hidden_at IS NULL OR e.removed_by IS NOT NULL) AND (m.id IS NULL OR m.hidden_at IS NULL OR m.removed_by IS NOT NULL)').bind(coded).first<{ id: number }>() : null,
  ])
  const resolveTag = (value: string) => tags.find(item => item.name === value || item.label === value || item.aliases.includes(value))?.name ?? value
  const contains = [...new Set(rawContains.map(resolveTag))]
  const selectedTags = [...new Set(rawTags.map(resolveTag))]
  // Redirect ?tag=<script> to ?contains=<script> when a script only appears as embedded component sub-scripts.
  const movedToContains = selectedTags.filter(name => (tags.find(item => item.name === name)?.n ?? 0) === 0 && (totals[`cs:${name}`] ?? 0) > 0)
  if (movedToContains.length) {
    const next = new URL(event.url)
    next.searchParams.delete('tag')
    next.searchParams.delete('genre')
    next.searchParams.delete('contains')
    for (const item of [...new Set([...contains, ...movedToContains])]) next.searchParams.append('contains', item)
    for (const item of selectedTags.filter(name => !movedToContains.includes(name))) next.searchParams.append('tag', item)
    redirect(302, `${next.pathname}${next.search}`)
  }
  const excludeTags = cleanExcludeTags(rawExcluded.map(resolveTag))
  const yearFrom = rawFrom, yearTo = rawTo
  const facets = [
    ...(collection ? [`c:${collection}`] : []),
    ...contains.map(v => `cs:${v}`),
    ...selectedTags.map(v => `t:${v}`),
  ]
  if (named) redirect(303, `/${event.params.locale}/${recordCode(named.id)}`)
  // `#tag` tokens filter by tag directly; plain queries matching a tag's name/label/alias also find records under that tag.
  const { tags: hashTags, rest: searchQuery } = searchError ? { tags: [] as string[], rest: query } : extractHashTags(query, tags)
  const effectiveSearchError = searchError ?? (searchQuery ? searchProblem(searchQuery) : null)
  const matchedTags = !effectiveSearchError && searchQuery ? exactTagMatches(searchQuery, tags) : []
  // A whole description, or a query of parts alone, is also searched under the other spellings the browser found for it: ?also=, at most a few.
  const also = effectiveSearchError ? [] : alsoSearch(searchQuery, searchParams.getAll('also'))
  const variantLimit = Math.max(0, VARIANT_SEARCH_MAX - also.length)
  const expanded = !effectiveSearchError && !exact && variantLimit > 0 && isVariantExpandableQuery(searchQuery)
    ? await expandQueryVariants(searchQuery, { assets: event.platform?.env?.ASSETS, fetch: event.fetch, origin: event.url.origin }, db, variantLimit)
    : { variants: [], variantItems: [], derived: [], direct: [] }
  const variants = expanded.variants
  const variantItems = expanded.variantItems
  const derived = expanded.derived
  const searchVariants = [...variants, ...derived.map(item => item.ids)]
  const unplaced = { filter, block, facets, hashTags, matchedTags, excludeTags, creator, radical, decade, yearFrom, yearTo, within, without, query: searchQuery, also, variants: searchVariants, order, seed, limit: per }
  // The pages are counted where the list is opened, not on the reads that add to it.
  // On page 1 (or cursor reads), there is no page cursor to look up first, so list/count/total run in one wave.
  let start: string | null | undefined = null
  let counted: { records: number; pages: number; floor: boolean } | null = null
  let page: Awaited<ReturnType<typeof list>> = null
  let total: Awaited<ReturnType<typeof searchTotal>> = null
  if (effectiveSearchError) {
    // Nothing to query when the search itself is invalid.
  } else if (number > 1 && placed === null) {
    ;[start, counted] = await Promise.all([pageCursor(db, unplaced, number), pageCount(db, unplaced)])
    const pages = counted?.pages ?? null
    if (start === undefined) {
      // A page past the last opens the last.
      if (!pages || number <= pages) error(404)
      const last = new URL(event.url)
      if (pages > 1) last.searchParams.set('page', String(pages)); else last.searchParams.delete('page')
      redirect(302, `${last.pathname}${last.search}`)
    }
    const listing = { ...unplaced, after: start }
    ;[page, total] = await Promise.all([list(db, listing), start !== null ? null : searchTotal(db, listing)])
  } else {
    const listing = { ...unplaced, after: placed }
    ;[counted, page, total] = await Promise.all([
      placed !== null ? null : pageCount(db, unplaced),
      list(db, listing),
      placed !== null ? null : searchTotal(db, listing),
    ])
  }
  const pages = counted?.pages ?? null
  const after = start ?? placed
  if (!page && !effectiveSearchError) error(404)
  const [glyphs, cuts] = await Promise.all([
    tileGlyphs(event.platform, event.url.origin, page?.tiles ?? [], event.locals.glyphStyle),
    tileCuts(db, page?.tiles ?? []),
  ])
  return { ...(page ?? { tiles: [], next: null, partial: false, read: 0 }), counts: totals, tags, groups, total, pages, per, records: counted?.records ?? null, recordsFloor: counted?.floor ?? false, number, glyphs, cuts, filter, block, collection, contains, selectedTags, excludeTags, creator, creators, radical: radical?.normalize('NFC') ?? null, decade, yearFrom, yearTo, within, without, query, also, variants, variantItems, derived, exact, searchError: effectiveSearchError, order, seed, continued: after !== null && query.length > 0 }
}
