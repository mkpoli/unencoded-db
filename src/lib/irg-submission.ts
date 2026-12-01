// Builds an IRG Principles & Procedures (v18) submission attribute row from an unencoded record's
// claims, radical/stroke metadata, and sightings, and formats it as a spreadsheet-safe TSV or JSON.
import { claimsOf, documentsOf, encodingsOf, primaryIdsOf, valuesOf, type Claim } from './claims'
import { recordCode } from './code'
import { fileRecord, KANGXI, radicalBase, radicalStrokes } from './radicals'
import { CHECKS, readiness, type Check, type EntryFacts, type SightingFacts } from './readiness'

export type IrgSubmissionEntry = EntryFacts & {
  id: number
  description?: string | null
}

export type IrgSubmissionSighting = SightingFacts & {
  place: string
  url: string | null
  original_date: string | null
  note: string | null
}

export type IrgEvidenceItem = {
  place: string
  title: string | null
  author: string | null
  publisher: string | null
  reportDate: string | null
  originalDate: string | null
  page: string | null
  url: string | null
  citation: string
}

export type IrgSubmissionRow = {
  recordCode: string
  recordUrl: string | null
  ids: string
  allIds: string[]
  kangxiRadicalNumber: number | null
  kangxiRadical: string | null
  residualStrokes: number | null
  totalStrokes: number | null
  readings: string[]
  meanings: string[]
  related: string[]
  documents: string[]
  encodings: string[]
  evidence: IrgEvidenceItem[]
  readiness: { passed: number; total: number; checks: Record<Check, boolean> }
}

export const IRG_SUBMISSION_COLUMNS = [
  'Record',
  'IDS',
  'Kangxi Radical',
  'Residual Strokes',
  'Total Strokes',
  'Readings',
  'Meanings',
  'Related',
  'Encodings',
  'Documents',
  'Evidence',
  'Readiness',
  'Record URL',
] as const

function formatCitation(s: IrgSubmissionSighting): string {
  const parts: string[] = []
  if (s.author) parts.push(s.author)
  if (s.title) parts.push(s.title)
  else if (s.place) parts.push(s.place)
  const pubDate = [s.publisher, s.original_date || s.report_date].filter(Boolean).join(', ')
  if (pubDate) parts.push(pubDate)
  if (s.page) parts.push(`p. ${s.page}`)
  if (s.url && /^https?:\/\//i.test(s.url)) parts.push(s.url)
  return parts.join('; ')
}

function resolveKangxiRadical(
  ids: string | null,
  stated: string | null,
): { number: number | null; glyph: string | null; exactBaseForm: boolean } {
  const cleanStated = stated?.trim() || null
  if (cleanStated) {
    const base = radicalBase(cleanStated)
    if (base) {
      const idx = KANGXI.indexOf(base)
      if (idx >= 0) return { number: idx + 1, glyph: base, exactBaseForm: cleanStated === base }
    }
  }
  const filed = fileRecord(ids, cleanStated)
  const head = filed?.path[0] ?? null
  if (head) {
    const idx = KANGXI.indexOf(head)
    if (idx >= 0) return { number: idx + 1, glyph: head, exactBaseForm: false }
  }
  return { number: null, glyph: cleanStated, exactBaseForm: false }
}

/** Builds a structured IRG submission row from a record, its claims, and its visible sightings. */
export function buildIrgSubmission(
  entry: IrgSubmissionEntry,
  claims: readonly Claim[],
  sightings: readonly IrgSubmissionSighting[],
  options: { recordUrl?: string | null } = {},
): IrgSubmissionRow {
  const claimIds = valuesOf(claims, 'ids')
  const ids = primaryIdsOf(claims) ?? entry.ids ?? ''
  const allIds = claimIds.length ? claimIds : ids ? [ids] : []
  const radical = resolveKangxiRadical(ids || null, entry.radical)
  const totalStrokes = entry.strokes != null && Number.isInteger(entry.strokes) && entry.strokes >= 0 ? entry.strokes : null
  // Residual strokes depend on the written radical's stroke count, which differs from the base form on
  // reduced variants (e.g. 氵 3 vs 水 4, 艹 3/4 vs 艸 6). Compute only when the unmodified Kangxi base is stated.
  const radStrokes = radical.exactBaseForm && radical.glyph ? radicalStrokes(radical.glyph) : null
  const residualStrokes = totalStrokes != null && radStrokes != null && totalStrokes >= radStrokes
    ? totalStrokes - radStrokes
    : null

  const readings = claimsOf(claims, 'reading').map(claim => {
    const doculect = typeof claim.data?.doculect === 'string' && claim.data.doculect.trim() ? claim.data.doculect.trim() : null
    return doculect ? `${doculect}: ${claim.value}` : claim.value
  })
  const meanings = valuesOf(claims, 'meaning')
  const related = claimsOf(claims, 'relation').map(claim => {
    const rel = typeof claim.data?.relationship === 'string' ? claim.data.relationship : 'related'
    return `${rel}: ${claim.value}`
  })
  const documents = documentsOf(claims).map(doc => (doc.page ? `${doc.doc} (p. ${doc.page})` : doc.doc))
  const encodings = encodingsOf(claims).map(enc => `${enc.charset}: ${enc.code}`)

  const evidence: IrgEvidenceItem[] = sightings.map(s => ({
    place: s.place,
    title: s.title,
    author: s.author,
    publisher: s.publisher,
    reportDate: s.report_date,
    originalDate: s.original_date,
    page: s.page,
    url: s.url,
    citation: formatCitation(s),
  }))

  const checks = readiness({ ids: ids || null, radical: entry.radical, strokes: totalStrokes }, [...sightings])
  const passed = CHECKS.filter(check => checks[check]).length

  return {
    recordCode: recordCode(entry.id),
    recordUrl: options.recordUrl ?? null,
    ids,
    allIds,
    kangxiRadicalNumber: radical.number,
    kangxiRadical: radical.glyph,
    residualStrokes,
    totalStrokes,
    readings,
    meanings,
    related,
    documents,
    encodings,
    evidence,
    readiness: { passed, total: CHECKS.length, checks },
  }
}

/** Neutralizes control characters and spreadsheet formula prefixes for safe TSV pasting. */
export function sanitizeTsvCell(value: string): string {
  const flat = value.replace(/[\t\r\n]+/g, ' ').trim()
  return /^[=+\-@]/.test(flat) ? `'${flat}` : flat
}

function quoteTsvField(value: string): string {
  return value.startsWith('"') ? `"${value.replace(/"/g, '""')}"` : value
}

/** Formats an IRG submission row as TSV (with or without the column header row). */
export function formatIrgSubmissionTsv(row: IrgSubmissionRow, options: { includeHeader?: boolean } = {}): string {
  const includeHeader = options.includeHeader ?? true
  const radicalCell = row.kangxiRadicalNumber != null && row.kangxiRadical
    ? `${row.kangxiRadicalNumber} ${row.kangxiRadical}`
    : (row.kangxiRadical ?? '')
  const cells = [
    row.recordCode,
    row.ids,
    radicalCell,
    row.residualStrokes != null ? String(row.residualStrokes) : '',
    row.totalStrokes != null ? String(row.totalStrokes) : '',
    row.readings.join('; '),
    row.meanings.join('; '),
    row.related.join('; '),
    row.encodings.join('; '),
    row.documents.join('; '),
    row.evidence.map(e => e.citation).filter(Boolean).join(' | '),
    `${row.readiness.passed}/${row.readiness.total}`,
    row.recordUrl ?? '',
  ].map(sanitizeTsvCell)
  const dataLine = cells.map(quoteTsvField).join('\t')
  return includeHeader ? `${IRG_SUBMISSION_COLUMNS.join('\t')}\n${dataLine}\n` : dataLine
}

/** Formats an IRG submission row as pretty-printed JSON. */
export function formatIrgSubmissionJson(row: IrgSubmissionRow): string {
  return JSON.stringify(row, null, 2) + '\n'
}
