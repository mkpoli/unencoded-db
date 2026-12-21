// Extracts cited book titles (`《X》` / `『X』`; single quotes `「…」` are intentionally excluded because
// they mark ordinary speech and inline glosses in Chinese and Japanese) from sighting quotation passages,
// pairing each with its surrounding clause and any unique matching sibling sighting on the same record.
import { CITES_MAX } from './scripts'

export type CiteSuggestionSibling = {
  id: number
  title: string | null
  place: string
  report_date: string | null
  original_date: string | null
}

export type CiteSuggestion = {
  key: string
  title: string
  quote: string
  sibling: CiteSuggestionSibling | null
}

export type ExtractSuggestionsOptions = {
  selfTitle?: string | null
  existingTitles?: ReadonlySet<string>
  existingSightings?: ReadonlySet<number>
  siblings?: readonly CiteSuggestionSibling[]
  limit?: number
}

const BOOK_TITLE_RE = /《([^《》\r\n]{1,120})》|『([^『』\r\n]{1,120})』/gu
const CLAUSE_BREAK_RE = /[。．！？；\r\n]/u
const CLAUSE_MAX = 240

function normalizeTitle(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/^[《『「]+|[》』」]+$/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .toLowerCase()
}

function cleanTitle(raw: string): string {
  return raw.normalize('NFC').replace(/\s+/gu, ' ').trim()
}

function extractClause(text: string, start: number, end: number): string {
  let left = start
  while (left > 0) {
    const ch = text[left - 1]
    if (CLAUSE_BREAK_RE.test(ch)) break
    if ((ch === '.' || ch === '!' || ch === '?') && /\s/.test(text[left] ?? '')) break
    left--
  }
  let right = end
  while (right < text.length) {
    const ch = text[right]
    if (CLAUSE_BREAK_RE.test(ch)) {
      if (ch !== '\r' && ch !== '\n') right++
      break
    }
    if ((ch === '.' || ch === '!' || ch === '?') && (right + 1 >= text.length || /\s/.test(text[right + 1]))) {
      right++
      break
    }
    right++
  }
  let clause = text.slice(left, right).replace(/\s+/gu, ' ').trim()
  const chars = [...clause]
  if (chars.length > CLAUSE_MAX) {
    // Center a bounded window around the matched book title without crossing the detected clause bounds.
    const rawSnippet = text.slice(Math.max(left, start - 60), Math.min(right, end + 120)).replace(/\s+/gu, ' ').trim()
    clause = [...rawSnippet].slice(0, CLAUSE_MAX).join('').trim()
  }
  return clause
}

function matchSibling(
  normalized: string,
  siblings: readonly CiteSuggestionSibling[],
): CiteSuggestionSibling | null {
  if (!siblings.length) return null
  const exact = siblings.filter(sibling => sibling.title && normalizeTitle(sibling.title) === normalized)
  if (exact.length === 1) return exact[0]
  if (exact.length > 1) return null
  if ([...normalized].length < 2) return null
  const prefix = siblings.filter(sibling => sibling.title && normalizeTitle(sibling.title).startsWith(normalized))
  return prefix.length === 1 ? prefix[0] : null
}

/**
 * Finds distinct book titles named inside `《…》` or `『…』` across `passages` that are neither the
 * sighting's own work nor already listed in `cites`, returning each title with its surrounding clause
 * and a uniquely matched sibling witness if present.
 */
export function extractQuoteBookSuggestions(
  passages: readonly string[],
  options: ExtractSuggestionsOptions = {},
): CiteSuggestion[] {
  const limit = Math.max(0, Math.min(options.limit ?? CITES_MAX, CITES_MAX))
  if (limit === 0) return []
  const selfNorm = options.selfTitle ? normalizeTitle(options.selfTitle) : ''
  const existingTitles = new Set<string>()
  for (const title of options.existingTitles ?? []) {
    const norm = normalizeTitle(title)
    if (norm) existingTitles.add(norm)
  }
  const existingSightings = options.existingSightings ?? new Set<number>()
  const siblings = options.siblings ?? []
  const seen = new Set<string>()
  const suggestions: CiteSuggestion[] = []

  for (const passage of passages) {
    if (!passage) continue
    BOOK_TITLE_RE.lastIndex = 0
    for (const match of passage.matchAll(BOOK_TITLE_RE)) {
      const rawTitle = match[1] ?? match[2] ?? ''
      const title = cleanTitle(rawTitle)
      if (!title || !/[\p{L}\p{N}]/u.test(title)) continue
      const norm = normalizeTitle(title)
      if (!norm || seen.has(norm) || existingTitles.has(norm)) continue
      if (selfNorm && (
        norm === selfNorm
        || (selfNorm.startsWith(norm) && [...norm].length >= 2)
        || (norm.startsWith(selfNorm) && [...selfNorm].length >= 2)
      )) continue
      const sibling = matchSibling(norm, siblings)
      if (sibling && (existingSightings.has(sibling.id) || (sibling.title && existingTitles.has(normalizeTitle(sibling.title))))) continue
      seen.add(norm)
      const start = match.index ?? 0
      const quote = extractClause(passage, start, start + match[0].length)
      suggestions.push({ key: norm, title, quote, sibling })
      if (suggestions.length >= limit) return suggestions
    }
  }
  return suggestions
}
