// Warnings to people whose records lack a source: when one is due, what it names, and who has confirmed it.
import { SOURCELESS, WARN_AT, WARN_DAYS, type WarnedRecord, type Warning } from '$lib/warning'
import type { Person } from './people'

const ACCOUNT = '(SELECT COALESCE(merged_into, id) FROM people WHERE id = ?1)'
const NAMED = 100

type Stored = { id: number; at: string; by: string | null; note: string | null; records: string }
const read = (row: Stored): Warning => ({ id: row.id, at: row.at, note: row.note, records: JSON.parse(row.records) as WarnedRecord[] })
const OPEN = 'confirmed_at IS NULL AND cleared_at IS NULL'

// What still lacks a source of what a warning names. Numbers put back and characters recorded since are settled. A
// number a moderator hid outright is no longer named.
async function standing(db: D1Database, person: string, records: readonly WarnedRecord[]): Promise<WarnedRecord[]> {
  const { results } = await db.prepare(`SELECT e.id, e.ids FROM json_each(?2) j JOIN entries e ON e.id = j.value WHERE ${RETIRED}
    UNION ALL SELECT NULL, ids FROM refusals WHERE person = ${ACCOUNT} AND ids IN (SELECT value FROM json_each(?3))`)
    .bind(person, JSON.stringify(records.flatMap(item => item.id ?? [])), JSON.stringify(records.flatMap(item => item.id ? [] : item.ids ?? ''))).all<{ id: number | null; ids: string | null }>()
  return records.flatMap(item => {
    const row = results.find(row => item.id ? row.id === item.id : row.id === null && row.ids === item.ids)
    return row ? [row.id ? { id: row.id, ids: row.ids } : { ids: row.ids ?? '' }] : []
  })
}
// How many characters these are: two records of one character count once.
const characters = (records: readonly WarnedRecord[]) => new Set(records.map(item => item.ids || (item.id ? `#${item.id}` : ''))).size
// Whether the catalogue holds another record in use with this description.
const RECORDED = (ids: string, id: string) => `EXISTS (SELECT 1 FROM claims c JOIN entries n ON n.id = c.entry_id WHERE c.kind = 'ids' AND c.value = ${ids} AND n.id <> ${id} AND n.hidden_at IS NULL AND n.merged_into IS NULL)`

// A record that somebody else retired for want of a source, and that is still retired and not recorded anew.
const RETIRED = `e.removed_by IS NOT NULL AND e.hidden_at IS NOT NULL AND e.removed_by NOT IN (SELECT id FROM people WHERE id = ${ACCOUNT} OR merged_into = ${ACCOUNT}) AND NOT ${RECORDED('e.ids', 'e.id')}
  AND (SELECT json_extract(snapshot, '$.reason') FROM revisions WHERE entry_id = e.id AND sighting_id IS NULL AND kind = 'hide' ORDER BY id DESC LIMIT 1) IN (${SOURCELESS.map(reason => `'${reason}'`).join(',')})`

// The warnings a person has yet to confirm, the oldest first, each with what still lacks a source, and the ids of those
// the site gave that have settled.
const OPEN_READ = 10
async function openOnes(db: D1Database, person: string) {
  const { results } = await db.prepare(`SELECT id, at, by, note, records FROM warnings WHERE person = ${ACCOUNT} AND ${OPEN} ORDER BY id LIMIT ${OPEN_READ}`).bind(person).all<Stored>()
  const open: Warning[] = [], settled: number[] = []
  for (const row of results) {
    const warning = read(row), left = await standing(db, person, warning.records)
    if (row.by) open.push({ ...warning, records: warning.records.map(item => left.find(other => item.id && other.id === item.id) ?? item) })
    else if (characters(left) < WARN_AT) settled.push(row.id)
    else open.push({ ...warning, records: left })
  }
  return { open, settled }
}

/** The warning a person has yet to confirm. An agent has those of the account it acts for. One the site gave goes by
 * itself once enough of what it names has a source. */
export const openWarning = async (db: D1Database, person: Pick<Person, 'id'> | null | undefined): Promise<Warning | null> =>
  person ? (await openOnes(db, person.id)).open[0] ?? null : null

// Marks the warnings that have settled, so that they are not in the way of a later one.
async function settle(db: D1Database, person: string) {
  const { open, settled } = await openOnes(db, person)
  if (settled.length) await db.prepare('UPDATE warnings SET cleared_at = ?1 WHERE id IN (SELECT value FROM json_each(?2))').bind(new Date().toISOString(), JSON.stringify(settled)).run()
  return open
}

// What has gathered since a time: records of theirs and of their agents that somebody else retired for want of a source
// and that are still retired, and new ones the site refused.
const LAPSES = `WITH mine AS (SELECT id FROM people WHERE id = ${ACCOUNT} UNION SELECT id FROM people WHERE merged_into = ${ACCOUNT})
  SELECT e.id, e.ids, e.hidden_at AS at FROM mine JOIN entries e INDEXED BY entries_retired_by_creator ON e.created_by = mine.id AND e.hidden_at > ?2 WHERE ${RETIRED}
  UNION ALL SELECT NULL, f.ids, f.at FROM refusals f WHERE f.person = ${ACCOUNT} AND f.at > ?2
  ORDER BY 3 DESC LIMIT ${NAMED}`

/** Warns a person once enough characters have gathered in the last days and since they last confirmed a warning. One
 * warning stands open at a time. */
export async function gather(db: D1Database, person: string) {
  if ((await settle(db, person)).length) return
  const now = Date.now()
  const last = await db.prepare(`SELECT MAX(confirmed_at) AS at FROM warnings WHERE person = ${ACCOUNT}`).bind(person).first<{ at: string | null }>()
  const from = new Date(now - WARN_DAYS * 86_400_000).toISOString(), since = last?.at && last.at > from ? last.at : from
  const { results } = await db.prepare(LAPSES).bind(person, since).all<{ id: number | null; ids: string | null }>()
  // A character retired and then refused is one character, named by its number.
  const retired = results.filter(row => row.id !== null), known = new Set(retired.map(row => row.ids))
  const records: WarnedRecord[] = [...retired.map(row => ({ id: row.id! })), ...results.filter(row => row.id === null && !known.has(row.ids)).map(row => ({ ids: row.ids ?? '' }))]
  if (characters(results.map(row => row.id === null ? { ids: row.ids ?? '' } : { id: row.id, ids: row.ids })) < WARN_AT) return
  await db.prepare(`INSERT INTO warnings(person, at, records) SELECT ${ACCOUNT}, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM warnings WHERE person = ${ACCOUNT} AND (${OPEN} OR confirmed_at > ?4))`)
    .bind(person, new Date(now).toISOString(), JSON.stringify(records), since).run()
}

type Described = readonly string[]
const trimmed = (ids: Described) => ids.map(item => item.trim())

/** Keeps that a new record was refused for want of a source. The same character counts once, and old ones are dropped unless a warning still names them. */
export async function recordRefusal(db: D1Database, person: Pick<Person, 'id'>, ids: Described, ip: string | null = null) {
  const now = Date.now()
  await db.batch([
    db.prepare(`DELETE FROM refusals WHERE person = ${ACCOUNT} AND at < ?2 AND NOT EXISTS (SELECT 1 FROM warnings WHERE person = ${ACCOUNT} AND ${OPEN})`).bind(person.id, new Date(now - WARN_DAYS * 86_400_000).toISOString()),
    db.prepare(`INSERT INTO refusals(person, ids, at, ip_hash) VALUES(${ACCOUNT}, ?2, ?3, ?4) ON CONFLICT(person, ids) DO UPDATE SET at = excluded.at, ip_hash = excluded.ip_hash`).bind(person.id, trimmed(ids)[0] ?? '', new Date(now).toISOString(), ip),
  ])
  await gather(db, person.id)
}

/** Drops the refusals of characters the person has now saved with a source, by any of their descriptions. */
export async function forgetRefusals(db: D1Database, person: Pick<Person, 'id'>, saved: readonly Described[]) {
  await db.prepare(`DELETE FROM refusals WHERE person = ${ACCOUNT} AND ids IN (SELECT value FROM json_each(?2))`)
    .bind(person.id, JSON.stringify(saved.flatMap(ids => ids.length ? trimmed(ids) : ['']))).run()
  await settle(db, person.id)
}

/** The warning that keeps a person from adding, or null. `confirmed` is the id of the one they confirm in this request.
 * Characters it names may be added with their source without confirming it: `adding` has the descriptions of each. */
export async function heed(db: D1Database, person: Pick<Person, 'id'> | null | undefined, confirmed: unknown, adding: readonly Described[] = []): Promise<Warning | null> {
  const open = await openWarning(db, person)
  if (!open || !person) return null
  const named = new Set(open.records.map(record => record.ids))
  if (adding.length && adding.every(ids => ids.length ? trimmed(ids).some(item => named.has(item)) : named.has(''))) return null
  if (String(confirmed ?? '') !== String(open.id)) return open
  await db.prepare(`UPDATE warnings SET confirmed_at = ?2 WHERE id = ?3 AND person = ${ACCOUNT} AND confirmed_at IS NULL`).bind(person.id, new Date().toISOString(), open.id).run()
  // Another one may be waiting behind it.
  return openWarning(db, person)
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
    db.prepare(`INSERT INTO refusals(person, ids, at, ip_hash) SELECT ?2, ids, at, ip_hash FROM refusals WHERE person = ?1 AND ${joined} ON CONFLICT(person, ids) DO UPDATE SET at = MAX(at, excluded.at)`).bind(from, into),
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
