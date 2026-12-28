// Warnings to people whose records lack a source: when one is due, what it names, and who has confirmed it.
import { SOURCELESS, WARN_AT, WARN_DAYS, type WarnedRecord, type Warning } from '$lib/warning'
import type { Person } from './people'

const ACCOUNT = '(SELECT COALESCE(merged_into, id) FROM people WHERE id = ?1)'
const NAMED = 100

type Stored = { id: number; at: string; by: string | null; note: string | null; records: string }
const read = (row: Stored): Warning => ({ id: row.id, at: row.at, note: row.note, records: JSON.parse(row.records) as WarnedRecord[] })
const OPEN = 'confirmed_at IS NULL AND cleared_at IS NULL'

// What still lacks a source of what a warning names: numbers put back and characters saved with a source are settled.
async function standing(db: D1Database, person: string, records: readonly WarnedRecord[]) {
  const { results } = await db.prepare(`SELECT id, NULL AS ids FROM entries WHERE id IN (SELECT value FROM json_each(?2)) AND hidden_at IS NOT NULL AND removed_by IS NOT NULL
    UNION ALL SELECT NULL, ids FROM refusals WHERE person = ${ACCOUNT} AND ids IN (SELECT value FROM json_each(?3))`)
    .bind(person, JSON.stringify(records.flatMap(item => item.id ?? [])), JSON.stringify(records.flatMap(item => item.ids ?? []))).all<{ id: number | null; ids: string | null }>()
  return records.filter(item => results.some(row => item.id ? row.id === item.id : row.ids === item.ids))
}

async function openOf(db: D1Database, person: string) {
  const row = await db.prepare(`SELECT id, at, by, note, records FROM warnings WHERE person = ${ACCOUNT} AND ${OPEN} ORDER BY id LIMIT 1`).bind(person).first<Stored>()
  if (!row) return null
  const warning = read(row)
  if (row.by) return { warning, settled: false }
  const records = await standing(db, person, warning.records)
  return { warning: { ...warning, records }, settled: records.length < WARN_AT }
}

/** The warning a person has yet to confirm. An agent has those of the account it acts for. One the site gave goes by
 * itself once enough of what it names has a source. */
export async function openWarning(db: D1Database, person: Pick<Person, 'id'> | null | undefined): Promise<Warning | null> {
  const open = person ? await openOf(db, person.id) : null
  return open && !open.settled ? open.warning : null
}

// Marks a warning that has settled, so that it is not in the way of a later one.
async function settle(db: D1Database, person: string) {
  const open = await openOf(db, person)
  if (open?.settled) await db.prepare('UPDATE warnings SET cleared_at = ? WHERE id = ?').bind(new Date().toISOString(), open.warning.id).run()
}

// What has gathered in the last days and since the last warning the person confirmed: records of theirs and of their
// agents that somebody else retired for want of a source and that are still retired, and new ones the site refused.
const LAPSES = `WITH since AS (SELECT MAX(?2, COALESCE((SELECT at FROM warnings WHERE person = ${ACCOUNT} AND confirmed_at IS NOT NULL ORDER BY id DESC LIMIT 1), '')) AS at),
  mine AS (SELECT id FROM people WHERE id = ${ACCOUNT} UNION SELECT id FROM people WHERE merged_into = ${ACCOUNT})
  SELECT e.id, NULL AS ids, r.at FROM mine JOIN entries e INDEXED BY entries_retired_by_creator ON e.created_by = mine.id
    JOIN revisions r ON r.id = (SELECT id FROM revisions WHERE entry_id = e.id AND sighting_id IS NULL AND kind = 'hide' ORDER BY id DESC LIMIT 1)
    WHERE e.removed_by IS NOT NULL AND e.hidden_at IS NOT NULL AND e.removed_by NOT IN (SELECT id FROM mine)
      AND r.at > (SELECT at FROM since) AND json_extract(r.snapshot, '$.reason') IN (${SOURCELESS.map(reason => `'${reason}'`).join(',')})
  UNION ALL SELECT NULL, f.ids, f.at FROM refusals f WHERE f.person = ${ACCOUNT} AND f.at > (SELECT at FROM since)
  ORDER BY 3 DESC LIMIT ${NAMED}`

/** Warns a person once enough has gathered. One warning stands open at a time. */
export async function gather(db: D1Database, person: string) {
  await settle(db, person)
  const now = Date.now()
  const { results } = await db.prepare(LAPSES).bind(person, new Date(now - WARN_DAYS * 86_400_000).toISOString()).all<{ id: number | null; ids: string | null; at: string }>()
  if (results.length < WARN_AT) return
  const records: WarnedRecord[] = results.map(row => row.id ? { id: row.id } : { ids: row.ids ?? '' })
  await db.prepare(`INSERT INTO warnings(person, at, records) SELECT ${ACCOUNT}, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM warnings WHERE person = ${ACCOUNT} AND ${OPEN})`)
    .bind(person, new Date(now).toISOString(), JSON.stringify(records)).run()
}

/** Keeps that a new record was refused for want of a source. The same character counts once. */
export async function recordRefusal(db: D1Database, person: Pick<Person, 'id'>, ids: string | null | undefined) {
  await db.prepare(`INSERT INTO refusals(person, ids, at) VALUES(${ACCOUNT}, ?2, ?3) ON CONFLICT(person, ids) DO UPDATE SET at = excluded.at`)
    .bind(person.id, ids?.trim() ?? '', new Date().toISOString()).run()
  await gather(db, person.id)
}

/** Drops the refusals of characters the person has now saved with a source. */
export async function forgetRefusals(db: D1Database, person: Pick<Person, 'id'>, ids: readonly (string | null | undefined)[]) {
  const gone = await db.prepare(`DELETE FROM refusals WHERE person = ${ACCOUNT} AND ids IN (SELECT value FROM json_each(?2)) RETURNING ids`)
    .bind(person.id, JSON.stringify(ids.map(item => item?.trim() ?? ''))).all()
  if (gone.results.length) await settle(db, person.id)
}

/** The warning that keeps a person from adding, or null. `confirmed` is the id of the one they confirm in this request.
 * Characters it names, `ids`, may be added with their source without confirming it. */
export async function heed(db: D1Database, person: Pick<Person, 'id'> | null | undefined, confirmed: unknown, ids: readonly (string | null | undefined)[] = []): Promise<Warning | null> {
  const open = await openWarning(db, person)
  if (!open || !person) return null
  if (ids.length && ids.every(item => open.records.some(record => record.ids !== undefined && record.ids === (item?.trim() ?? '')))) return null
  if (String(confirmed ?? '') !== String(open.id)) return open
  await db.prepare(`UPDATE warnings SET confirmed_at = ?2 WHERE id = ?3 AND person = ${ACCOUNT} AND confirmed_at IS NULL`).bind(person.id, new Date().toISOString(), open.id).run()
  return null
}

/** A moderator warns a person by hand, naming records. */
export const warn = (db: D1Database, person: string, by: Person, note: string | null, records: readonly number[]) =>
  db.prepare('INSERT INTO warnings(person, at, by, note, records) SELECT id, ?2, ?3, ?4, ?5 FROM people WHERE id = ?1 AND merged_into IS NULL')
    .bind(person, new Date().toISOString(), by.id, note, JSON.stringify(records.map(id => ({ id })))).run()

/** What a person who joins another brings along. */
export function joinWarnings(db: D1Database, from: string, into: string) {
  const joined = 'EXISTS (SELECT 1 FROM people WHERE id = ?1 AND merged_into = ?2)'
  return [
    db.prepare(`UPDATE warnings SET person = ?2 WHERE person = ?1 AND ${joined}`).bind(from, into),
    db.prepare(`INSERT OR IGNORE INTO refusals(person, ids, at) SELECT ?2, ids, at FROM refusals WHERE person = ?1 AND ${joined}`).bind(from, into),
    db.prepare(`DELETE FROM refusals WHERE person = ?1 AND ${joined}`).bind(from, into),
  ]
}

export const WARNINGS_PAGE = 50
export type GivenWarning = Warning & { person: string; name: string; by_name: string | null; confirmed_at: string | null; cleared_at: string | null }

/** Warnings from the newest down, of everybody or of one person: for moderators. */
export async function warningsPage(db: D1Database, { person = null, before = null }: { person?: string | null; before?: number | null } = {}) {
  const { results } = await db.prepare(`SELECT w.id, w.at, w.note, w.by, w.records, w.confirmed_at, w.cleared_at, w.person, p.name, b.name AS by_name
    FROM warnings w JOIN people p ON p.id = w.person LEFT JOIN people b ON b.id = w.by
    WHERE w.id < ?1 ${person ? 'AND w.person = ?2' : ''} ORDER BY w.id DESC LIMIT ${WARNINGS_PAGE + 1}`)
    .bind(before ?? Number.MAX_SAFE_INTEGER, ...(person ? [person] : [])).all<Stored & Omit<GivenWarning, keyof Warning>>()
  return {
    warnings: results.slice(0, WARNINGS_PAGE).map((row): GivenWarning => ({ ...read(row), person: row.person, name: row.name, by_name: row.by_name, confirmed_at: row.confirmed_at, cleared_at: row.cleared_at })),
    next: results.length > WARNINGS_PAGE ? results[WARNINGS_PAGE - 1].id : null,
  }
}
