// Reader-remembered browse filters: tags left out of the list and a year range, stored in a cookie
// so returning to the browse root restores the reader's view without hiding anything from a new visitor.
export const BROWSE_PREFS_COOKIE = 'ug.browse'
export const EXCLUDE_TAGS_MAX = 10
export const YEAR_BOUND_MIN = -9999
export const YEAR_BOUND_MAX = 9999

export type BrowsePrefs = {
  excludeTags: string[]
  yearFrom: number | null
  yearTo: number | null
}

/** Parses an optional year bound: null when blank, an integer in [-9999, 9999] when valid, undefined otherwise. */
export function parseYearBound(raw: string | number | null | undefined): number | null | undefined {
  if (raw === null || raw === undefined) return null
  const text = String(raw).trim()
  if (!text) return null
  if (!/^-?\d{1,4}$/.test(text)) return undefined
  const value = Number(text)
  if (!Number.isInteger(value) || value < YEAR_BOUND_MIN || value > YEAR_BOUND_MAX) return undefined
  return value
}

export function cleanExcludeTags(values?: readonly string[]): string[] {
  if (!values?.length) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of values) {
    const value = raw.normalize('NFC').trim()
    if (!value || seen.has(value)) continue
    seen.add(value)
    result.push(value)
    if (result.length >= EXCLUDE_TAGS_MAX) break
  }
  return result
}

export function formatBrowsePrefs(prefs: { excludeTags?: readonly string[]; yearFrom?: number | null; yearTo?: number | null }): string {
  const params = new URLSearchParams()
  for (const tag of cleanExcludeTags(prefs.excludeTags)) params.append('not', tag)
  const from = parseYearBound(prefs.yearFrom) ?? null
  const to = parseYearBound(prefs.yearTo) ?? null
  if (from !== null && to !== null && from > to) return params.toString()
  if (from !== null) params.set('from', String(from))
  if (to !== null) params.set('to', String(to))
  return params.toString()
}

export function parseBrowsePrefs(raw: string | null | undefined): BrowsePrefs {
  if (!raw) return { excludeTags: [], yearFrom: null, yearTo: null }
  const params = new URLSearchParams(raw)
  const excludeTags = cleanExcludeTags(params.getAll('not'))
  let yearFrom = parseYearBound(params.get('from')) ?? null
  let yearTo = parseYearBound(params.get('to')) ?? null
  if (yearFrom !== null && yearTo !== null && yearFrom > yearTo) {
    yearFrom = null
    yearTo = null
  }
  return { excludeTags, yearFrom, yearTo }
}
