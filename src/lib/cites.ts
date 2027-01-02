import { westernDate, yearOfDay, type DateReading } from './dates'
import { datesOriginal, secondhand, type CiteKind, type Closeness } from './scripts'

export type DateWarning =
  | { side: 'via'; index: number; viaYear: number; workYear: number }
  | { side: 'cite'; index: number; citeYear: number; workYear: number }

type DateLookup = ReadonlyMap<string, DateReading | null>

export function parseYear(text: string | null | undefined, book?: DateLookup): number | null {
  if (!text) return null
  const reading = book?.has(text) ? book.get(text) : westernDate(text)
  return reading ? yearOfDay(reading.start) : null
}

/** Parses a sighting reference from `#12`, `12`, or a URL ending in `#sighting-12`. */
export function parseSightingRef(raw: unknown): number | null {
  const trimmed = String(raw ?? '').trim()
  const hashMatch = /#sighting-([1-9]\d{0,15})$/.exec(trimmed)
  const value = hashMatch ? hashMatch[1] : trimmed.replace(/^#/, '')
  if (!/^[1-9]\d{0,15}$/.test(value)) return null
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

/**
 * Checks whether any discovery relay (`via`) predates the sighting's work or any cited older work
 * (`cite`) postdates it. Returns advisory warnings; callers never refuse a write for date order.
 */
export function dateOrderWarnings(
  work: { report_date?: string | null; original_date?: string | null; closeness?: string | null },
  vias: readonly { report_date?: string | null }[],
  cites: readonly { report_date?: string | null; target_report_date?: string | null; target_original_date?: string | null }[],
  book?: DateLookup,
): DateWarning[] {
  const reportYear = parseYear(work.report_date, book)
  const originalYear = datesOriginal(work.closeness) ? parseYear(work.original_date, book) : null
  const workYears = [reportYear, originalYear].filter((year): year is number => year !== null)
  if (!workYears.length) return []
  const earliestWork = Math.min(...workYears)
  const latestWork = Math.max(...workYears)
  const warnings: DateWarning[] = []
  for (const [index, via] of vias.entries()) {
    const viaYear = parseYear(via.report_date, book)
    if (viaYear !== null && viaYear < earliestWork) warnings.push({ side: 'via', index, viaYear, workYear: earliestWork })
  }
  for (const [index, cite] of cites.entries()) {
    const targetYears = [parseYear(cite.target_original_date, book), parseYear(cite.target_report_date, book), parseYear(cite.report_date, book)].filter((year): year is number => year !== null)
    const citeYear = targetYears.length ? Math.min(...targetYears) : null
    if (citeYear !== null && citeYear > latestWork) warnings.push({ side: 'cite', index, citeYear, workYear: latestWork })
  }
  return warnings
}

/** A work a second-hand source quotes and nobody has looked into yet. `edition` is the year its publisher
 * printed it, which says nothing of when the work or the form is from. */
export type QuotedWork = { source_id: number | null; kind: CiteKind; title: string | null; date: string; edition: number | null }

/**
 * The oldest work quoted by the second-hand source that gives a record its year. Only a work dated
 * before that year is given. It never dates the record.
 */
export function quotedWork(
  closeness: Closeness | null,
  year: number,
  cites: readonly { status: string; kind: CiteKind; source_id: number | null; title: string | null; publisher: string | null; report_date: string | null }[],
  book?: DateLookup,
): QuotedWork | null {
  if (!secondhand(closeness)) return null
  let oldest: { year: number; work: QuotedWork } | null = null
  for (const cite of cites) {
    const quoted = cite.status === 'unseen' ? parseYear(cite.report_date, book) : null
    if (quoted === null || quoted >= year || (oldest && oldest.year <= quoted)) continue
    oldest = { year: quoted, work: { source_id: cite.source_id, kind: cite.kind, title: cite.title, date: cite.report_date!, edition: cite.publisher ? quoted : null } }
  }
  return oldest?.work ?? null
}
