import { type DateReading, MAX_READING_LENGTH, westernDate, yearOfDay } from '../dates'
import { convertDate } from './hutime'

// Scoped date-repair CTE: only entries with a visible sighting referencing a repaired transcription
// (as its own original_date or its source's report_date).
const AFFECTED_ENTRIES = `WITH repaired(transcription) AS (SELECT value FROM json_each(?)),
affected(entry_id) AS MATERIALIZED (
  SELECT DISTINCT s.entry_id FROM sightings s
  WHERE s.hidden_at IS NULL AND s.original_date IN (SELECT transcription FROM repaired)
  UNION
  SELECT DISTINCT s.entry_id FROM sightings s
  JOIN sources c ON c.id = s.source_id
  WHERE s.hidden_at IS NULL AND c.report_date IN (SELECT transcription FROM repaired)
)`

const DECADE_EXPR = (col: string) => `'y:' || (CASE WHEN ${col} > 0 THEN ${col} / 10 * 10 ELSE -8 - (1 - ${col}) / 10 * 10 END)`

function scopedDateReindex(db: D1Database, repaired: readonly string[]) {
  const payload = JSON.stringify(repaired)
  const decade = DECADE_EXPR('year')
  const tDecade = DECADE_EXPR('t.year')
  return [
    db.prepare(`WITH repaired(transcription) AS (SELECT value FROM json_each(?)),
years AS MATERIALIZED (
  SELECT c.id, CAST(substr(json_extract(d.reading, '$.start'), 1, length(json_extract(d.reading, '$.start')) - 6) AS INTEGER) AS year
  FROM sources c
  JOIN repaired r ON r.transcription = c.report_date
  LEFT JOIN date_readings d ON d.transcription = c.report_date
)
UPDATE sources SET year = years.year FROM years WHERE sources.id = years.id AND sources.year IS NOT years.year`).bind(payload),

    db.prepare(`${AFFECTED_ENTRIES},
candidates AS (
  SELECT s.entry_id, s.id, s.closeness, c.year, json_extract(d.reading, '$.end') AS until, 'report' AS kind
  FROM sightings s
  JOIN affected a ON a.entry_id = s.entry_id
  JOIN sources c ON c.id = s.source_id
  JOIN date_readings d ON d.transcription = c.report_date
  WHERE s.hidden_at IS NULL AND d.reading IS NOT NULL
  UNION ALL
  SELECT s.entry_id, s.id, s.closeness, CAST(substr(json_extract(d.reading, '$.start'), 1, length(json_extract(d.reading, '$.start')) - 6) AS INTEGER), json_extract(d.reading, '$.end'), 'original'
  FROM sightings s
  JOIN affected a ON a.entry_id = s.entry_id
  JOIN date_readings d ON d.transcription = s.original_date
  WHERE s.hidden_at IS NULL AND d.reading IS NOT NULL AND (s.closeness IS NULL OR s.closeness = 'primary')
), ranked AS (
  SELECT *, row_number() OVER (PARTITION BY entry_id ORDER BY witnessed AND closeness IS NOT NULL AND closeness != 'primary', year, bound, CASE closeness WHEN 'primary' THEN 0 WHEN 'secondary_cited' THEN 2 WHEN 'secondary_uncited' THEN 3 WHEN 'memory' THEN 4 ELSE 1 END, id, kind) AS position
  FROM (SELECT *, min(CAST(substr(until, 1, length(until) - 6) AS INTEGER) * 10000 + CAST(substr(until, -5, 2) || substr(until, -2) AS INTEGER)) OVER (PARTITION BY id) AS bound,
    max(closeness IS 'primary') OVER (PARTITION BY entry_id) AS witnessed FROM candidates)
), earliest AS MATERIALIZED (
  SELECT e.id, CAST(r.year AS TEXT) AS year, r.kind, r.id AS sighting
  FROM affected a JOIN entries e ON e.id = a.entry_id LEFT JOIN ranked r ON r.entry_id = e.id AND r.position = 1
)
UPDATE entries SET (first_year, first_year_kind, first_sighting) = (x.year, x.kind, x.sighting)
FROM earliest x WHERE entries.id = x.id AND (first_year, first_year_kind, first_sighting) IS NOT (x.year, x.kind, x.sighting)`).bind(payload),

    db.prepare(`${AFFECTED_ENTRIES}
UPDATE entry_tags SET year = CAST(e.first_year AS INTEGER)
FROM affected a JOIN entries e ON e.id = a.entry_id
WHERE entry_tags.entry_id = e.id AND tag NOT GLOB '[wp]:*' AND year IS NOT CAST(e.first_year AS INTEGER)`).bind(payload),

    db.prepare(`${AFFECTED_ENTRIES},
stale AS (
  SELECT tag, count(*) AS dn FROM entry_tags
  WHERE entry_id IN (SELECT entry_id FROM affected) AND tag GLOB 'y:*'
    AND (year IS NULL OR tag != ${decade})
  GROUP BY tag
)
UPDATE tag_counts SET n = n - (SELECT dn FROM stale WHERE stale.tag = tag_counts.tag)
WHERE tag IN (SELECT tag FROM stale)`).bind(payload),

    db.prepare(`${AFFECTED_ENTRIES}
DELETE FROM entry_tags
WHERE entry_id IN (SELECT entry_id FROM affected) AND tag GLOB 'y:*'
  AND (year IS NULL OR tag != ${decade})`).bind(payload),

    db.prepare(`DELETE FROM tag_counts WHERE tag GLOB 'y:*' AND n <= 0`),

    db.prepare(`${AFFECTED_ENTRIES},
added AS (
  SELECT ${tDecade} AS tag, count(*) AS dn
  FROM entry_tags t
  WHERE t.entry_id IN (SELECT entry_id FROM affected) AND t.tag = 'all' AND t.year IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM entry_tags cur WHERE cur.entry_id = t.entry_id AND cur.tag = ${tDecade})
  GROUP BY 1
)
INSERT INTO tag_counts(tag, n) SELECT tag, dn FROM added WHERE true
ON CONFLICT(tag) DO UPDATE SET n = n + excluded.n`).bind(payload),

    db.prepare(`${AFFECTED_ENTRIES}
INSERT OR IGNORE INTO entry_tags(tag, entry_id, sightings, year)
SELECT ${decade}, entry_id, sightings, year
FROM entry_tags
WHERE entry_id IN (SELECT entry_id FROM affected) AND tag = 'all' AND year IS NOT NULL`).bind(payload),

    db.prepare('UPDATE date_index_state SET generation = generation + 1'),
  ]
}

export type DateBook = Map<string, DateReading | null>
type Dated = {
  report_date: string | null
  original_date: string | null
  vias: readonly { report_date: string | null }[]
  cites?: readonly { report_date: string | null; target?: { report_date: string | null; original_date: string | null } | null }[]
  cited_by?: readonly { report_date: string | null; original_date: string | null }[]
}
export const sightingDates = (rows: readonly Dated[]) => rows.flatMap(row => [
  row.original_date,
  row.report_date,
  ...row.vias.map(via => via.report_date),
  ...(row.cites ?? []).flatMap(cite => [cite.report_date, cite.target?.report_date ?? null, cite.target?.original_date ?? null]),
  ...(row.cited_by ?? []).flatMap(cite => [cite.report_date, cite.original_date]),
])

async function storedDates(db: D1Database, dates: string[]): Promise<DateBook> {
  const keys = dates.filter(date => date.length <= MAX_READING_LENGTH)
  if (!keys.length) return new Map()
  const { results } = await db.prepare('SELECT transcription, reading FROM date_readings WHERE transcription IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(keys)).all<{ transcription: string; reading: string | null }>()
  return new Map(results.map(row => [row.transcription, row.reading === null ? null : JSON.parse(row.reading)]))
}

const distinct = (values: readonly (string | null)[]) => [...new Set(values.filter((value): value is string => !!value))]

export async function readDates(db: D1Database, values: readonly (string | null)[]): Promise<DateBook> {
  const dates = distinct(values)
  const book = await storedDates(db, dates)
  for (const date of dates) if (!book.has(date)) book.set(date, westernDate(date))
  return book
}

// Keep cache writes in the same transaction as the sighting. When a retry succeeds, older
// occurrences of the same transcription need their source, chronology and decade indexes updated.
export async function prepareDates(db: D1Database, values: readonly (string | null)[], request: typeof fetch = fetch) {
  const dates = distinct(values)
  const book = await storedDates(db, dates)
  const pending = dates.filter(date => date.length <= MAX_READING_LENGTH && !book.get(date))
  const rows: [string, DateReading | null][] = []
  // All drafts of one submission share the same network wait budget.
  const deadline = AbortSignal.timeout(8000)
  const repaired: string[] = []
  for (let i = 0; i < pending.length; i += 3) {
    const batch = pending.slice(i, i + 3)
    const converted = await Promise.all(batch.map(date => convertDate(date, request, deadline)))
    for (const [j, date] of batch.entries()) {
      const reading = converted[j]
      if (book.has(date) && reading) repaired.push(date)
      if (!book.has(date) || reading) rows.push([date, reading])
      book.set(date, reading)
    }
  }
  const save = rows.length ? [db.prepare(`INSERT INTO date_readings SELECT value ->> 0, value ->> 1 FROM json_each(?) WHERE true
    ON CONFLICT(transcription) DO UPDATE SET reading = excluded.reading WHERE date_readings.reading IS NULL AND excluded.reading IS NOT NULL`)
    .bind(JSON.stringify(rows))] : []
  const reindex = repaired.length ? scopedDateReindex(db, repaired) : []
  return { book, save, reindex }
}

export function datedYear(value: string | null, book: DateBook) {
  if (!value) return null
  const reading = book.has(value) ? book.get(value) : westernDate(value)
  if (!reading) return null
  const n = yearOfDay(reading.start)
  return { text: String(n), n, end: reading.end }
}
