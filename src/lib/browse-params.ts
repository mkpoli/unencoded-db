import { isLocale } from './i18n'
import { ORDER, PAGE, orderOf, pageSizeOf, seedOf, type Order } from './order'
import { NEEDS, STATUSES } from './scripts'
import { isPlannedBlock, isUnicodeBlock } from './unicode-blocks'
import { cleanExcludeTags, parseYearBound } from './browse-prefs'

export const TAGS_FILTER_MAX = 10

export interface BrowseState {
  query?: string | null
  also?: readonly string[]
  exact?: boolean
  filter?: string | null
  block?: string | null
  collection?: string | null
  contains?: string | readonly string[] | null
  tag?: string | readonly string[] | null
  excludeTags?: readonly string[]
  creator?: string | null
  radical?: string | null
  decade?: string | null
  yearFrom?: number | string | null
  yearTo?: number | string | null
  within?: readonly string[]
  without?: readonly string[]
  order?: Order | string | null
  seed?: number | string | null
  per?: number | string | null
  page?: number | null
  after?: string | null
}

function uniqueNonEmpty(values?: readonly string[]): string[] {
  if (!values?.length) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of values) {
    const value = raw.trim()
    if (!value || seen.has(value)) continue
    seen.add(value)
    result.push(value)
  }
  return result
}

function uniqueFacets(value?: string | readonly string[] | null): string[] {
  if (!value) return []
  const list = typeof value === 'string' ? [value] : value
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of list) {
    const item = raw.normalize('NFC').trim()
    if (!item || seen.has(item)) continue
    seen.add(item)
    result.push(item)
    if (result.length >= TAGS_FILTER_MAX) break
  }
  return result
}

/**
 * Builds canonical browse query parameters, omitting empty values, default sort/page/per,
 * stale `also` without `q`, stale `seed` outside `sort=random`, and `page` when `after` is set.
 */
export function browseSearchParams(state: BrowseState): URLSearchParams {
  const params = new URLSearchParams()
  const query = (state.query ?? '').trim()
  if (query) {
    params.set('q', query)
    for (const spelling of uniqueNonEmpty(state.also)) params.append('also', spelling)
    if (state.exact) params.set('exact', '1')
  }
  const filter = state.filter?.trim() ?? ''
  if (filter) params.set('filter', filter)
  const block = state.block?.trim() ?? ''
  if (block && (isPlannedBlock(block) ? !filter : (STATUSES as readonly string[]).includes(filter) && isUnicodeBlock(block))) params.set('block', block)
  const collection = state.collection?.trim() ?? ''
  let remainingFacets = TAGS_FILTER_MAX
  if (collection) {
    params.set('collection', collection)
    remainingFacets--
  }
  for (const item of uniqueFacets(state.contains)) {
    if (remainingFacets <= 0) break
    params.append('contains', item)
    remainingFacets--
  }
  for (const item of uniqueFacets(state.tag)) {
    if (remainingFacets <= 0) break
    params.append('tag', item)
    remainingFacets--
  }
  for (const excluded of cleanExcludeTags(state.excludeTags)) params.append('not', excluded)
  const creator = state.creator?.trim() ?? ''
  if (creator) params.set('creator', creator)
  const radical = state.radical?.trim() ?? ''
  if (radical) params.set('radical', radical)
  const decade = state.decade?.trim() ?? ''
  if (decade) params.set('decade', decade)
  const yearFrom = parseYearBound(state.yearFrom) ?? null
  const yearTo = parseYearBound(state.yearTo) ?? null
  if (yearFrom === null || yearTo === null || yearFrom <= yearTo) {
    if (yearFrom !== null) params.set('from', String(yearFrom))
    if (yearTo !== null) params.set('to', String(yearTo))
  }
  for (const id of uniqueNonEmpty(state.within)) params.append('in', id)
  for (const id of uniqueNonEmpty(state.without)) params.append('out', id)

  const orderRaw = state.order?.trim() || null
  const order = orderOf(orderRaw)
  if (order && order !== ORDER) params.set('sort', order)
  if (order === 'random') {
    const seed = seedOf(state.seed === null || state.seed === undefined ? null : String(state.seed).trim())
    if (seed !== null) params.set('seed', String(seed))
  }

  const perRaw = state.per === null || state.per === undefined ? null : String(state.per).trim()
  const per = perRaw && Number(perRaw) !== PAGE ? pageSizeOf(perRaw) : null
  if (per !== null && per !== PAGE) params.set('per', String(per))

  const after = state.after?.trim() ?? ''
  if (after) params.set('after', after)
  else if (typeof state.page === 'number' && Number.isInteger(state.page) && state.page > 1) params.set('page', String(state.page))

  return params
}

/** Formats a canonical browse URL from a locale root path and browse state. */
export function browseHref(base: string, state: BrowseState): string {
  const params = browseSearchParams(state)
  return params.size ? `${base}?${params}` : base
}

/**
 * Canonicalizes a browse query string or URLSearchParams, stripping empty/default/unknown params
 * and normalizing legacy `genre` and `script` to `tag`.
 */
export function cleanBrowseSearch(search: string | URLSearchParams): string {
  const input = typeof search === 'string' ? new URLSearchParams(search) : search
  const pageRaw = input.get('page')?.trim() ?? ''
  const page = /^[1-9]\d*$/.test(pageRaw) ? Number(pageRaw) : null
  const legacyScript = input.get('script')?.trim() ?? ''
  const rawTags = input.has('tag')
    ? input.getAll('tag')
    : input.has('genre')
      ? input.getAll('genre')
      : legacyScript && legacyScript !== 'other'
        ? [legacyScript]
        : []
  const params = browseSearchParams({
    query: input.get('q'),
    also: input.getAll('also'),
    exact: input.get('exact') === '1',
    filter: input.get('filter'),
    block: input.get('block'),
    collection: input.get('collection'),
    contains: input.getAll('contains'),
    tag: rawTags,
    excludeTags: input.getAll('not'),
    creator: input.get('creator')?.normalize('NFC') ?? null,
    radical: input.get('radical')?.normalize('NFC') ?? null,
    decade: input.get('decade'),
    yearFrom: input.get('from'),
    yearTo: input.get('to'),
    within: input.getAll('in'),
    without: input.getAll('out'),
    order: input.get('sort'),
    seed: input.get('seed'),
    per: input.get('per'),
    page,
    after: input.get('after'),
  })
  return params.size ? `?${params}` : ''
}

/**
 * Extracts a canonical browse query string from a same-origin referrer URL pointing to a locale browse root.
 * Returns null if the referrer is absent, cross-origin, or not a browse page.
 */
export function browseSearchFromReferrer(referrer: string, origin: string): string | null {
  if (!referrer) return null
  try {
    const url = new URL(referrer)
    if (url.origin !== origin) return null
    const segments = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean)
    if (segments.length !== 1 || !isLocale(segments[0])) return null
    return cleanBrowseSearch(url.searchParams)
  } catch {
    return null
  }
}

/**
 * Resolves the `filter` param when submitting the browse filter bar:
 * selecting a need applies it; clearing the needs dropdown preserves an active status filter.
 */
export function mergeFilter(need: string, activeFilter: string | null): string | null {
  const chosen = need.trim()
  if (chosen) return chosen
  if (activeFilter && !(NEEDS as readonly string[]).includes(activeFilter)) return activeFilter
  return null
}

/** Toggles a registry work chip on or off, clearing the opposite chip for the same work. */
export function toggleMark(
  within: readonly string[],
  without: readonly string[],
  id: string,
  side: 'in' | 'out',
): { within: string[]; without: string[] } {
  const active = side === 'in' ? within.includes(id) : without.includes(id)
  const next = {
    within: within.filter(item => item !== id),
    without: without.filter(item => item !== id),
  }
  if (!active) {
    if (side === 'in') next.within.push(id)
    else next.without.push(id)
  }
  return next
}
