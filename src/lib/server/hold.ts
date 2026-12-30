// Holds: a person whose adding and editing is paused for some days, or stopped until it is lifted.
import { PAUSE_DAYS, type GivenHold, type Hold, type HoldKind } from '$lib/hold'
import type { Person } from './people'

const ACCOUNT = '(SELECT COALESCE(merged_into, id) FROM people WHERE id = ?1)'
const STANDS = '(h.ended_at IS NULL AND (h.until IS NULL OR h.until > ?2))'
type Stored = { id: number; kind: HoldKind; at: string; until: string | null; note: string; records: string; sourced: string }
// Of the records a hold names, those in use to which the person, or an agent of theirs, added a source since.
const SOURCED = `(SELECT json_group_array(e.id) FROM json_each(h.records) j JOIN entries e ON e.id = j.value WHERE e.hidden_at IS NULL AND e.merged_into IS NULL
  AND EXISTS (SELECT 1 FROM sightings s JOIN people a ON a.id = s.created_by WHERE s.entry_id = e.id AND s.hidden_at IS NULL AND s.created_at > h.at AND COALESCE(a.merged_into, a.id) = h.person)) AS sourced`
const read = (row: Stored): Hold => ({ id: row.id, kind: row.kind, at: row.at, until: row.until, note: row.note, records: JSON.parse(row.records) as number[], sourced: JSON.parse(row.sourced) as number[] })
const now = () => new Date().toISOString()

/** What keeps a person from adding and editing now. An agent is held with the account it acts for. A stop goes before a pause. */
export async function holdOf(db: D1Database, person: Pick<Person, 'id'> | null | undefined): Promise<Hold | null> {
  if (!person) return null
  const row = await db.prepare(`SELECT h.id, h.kind, h.at, h.until, h.note, h.records, ${SOURCED} FROM holds h WHERE h.person = ${ACCOUNT} AND ${STANDS} ORDER BY h.until IS NOT NULL, h.until DESC LIMIT 1`)
    .bind(person.id, now()).first<Stored>()
  return row && read(row)
}

/** Whether a held person may still add evidence to a record: during a pause, to each it names. */
export const maySource = (hold: Hold, record: number) => hold.kind === 'pause' && hold.records.includes(record)

/** Whether somebody without an account is held at this address, so that a new visitor there signs in before they add or
 * edit. Those who were here before the hold go on as they are. */
export async function addressHeld(db: D1Database, ipHash: string | null, person: Pick<Person, 'id' | 'atlas'> | null) {
  if (!ipHash || person?.atlas) return false
  return Boolean(await db.prepare(`SELECT 1 FROM (SELECT h.at FROM holds h WHERE h.ip_hash = ?1 AND ${STANDS} UNION ALL SELECT at FROM checks WHERE ip_hash = ?1 AND ended_at IS NULL) h WHERE NOT EXISTS (SELECT 1 FROM people WHERE id = ?3 AND created_at < h.at) LIMIT 1`).bind(ipHash, now(), person?.id ?? null).first())
}

export type HoldRefusal = 'missing' | 'moderator' | 'warning' | 'held'
/** Holds a person. A pause follows a warning, lasts 7 days the first time and 30 after that. */
export async function hold(db: D1Database, id: string, by: Person, kind: HoldKind, note: string, records: readonly number[]): Promise<HoldRefusal | 'done'> {
  const person = await db.prepare(`SELECT p.role, p.atlas_sub, (SELECT COUNT(*) FROM holds WHERE person = p.id AND kind = 'pause' AND ended_at IS NULL) AS pauses, EXISTS (SELECT 1 FROM warnings WHERE person = p.id) AS warned,
    COALESCE((SELECT r.ip_hash FROM revisions r WHERE r.actor = p.id ORDER BY r.id DESC LIMIT 1), (SELECT f.ip_hash FROM refusals f WHERE f.person = p.id ORDER BY f.at DESC LIMIT 1)) AS ip_hash FROM people p WHERE p.id = ? AND p.merged_into IS NULL`)
    .bind(id).first<{ role: string; atlas_sub: string | null; pauses: number; warned: number; ip_hash: string | null }>()
  if (!person) return 'missing'
  if (person.role === 'moderator') return 'moderator'
  if (kind === 'pause' && !person.warned) return 'warning'
  const at = new Date(), days = PAUSE_DAYS[Math.min(person.pauses, PAUSE_DAYS.length - 1)]
  const made = await db.prepare(`INSERT INTO holds(person, kind, at, by, note, records, until, ip_hash) SELECT ?1, ?3, ?2, ?4, ?5, ?6, ?7, ?8
    WHERE NOT EXISTS (SELECT 1 FROM holds h WHERE h.person = ?1 AND ${STANDS} AND (h.kind = 'stop' OR ?3 = 'pause')) AND EXISTS (SELECT 1 FROM people WHERE id = ?1 AND merged_into IS NULL) RETURNING id`)
    .bind(id, at.toISOString(), kind, by.id, note, JSON.stringify(records), kind === 'pause' ? new Date(at.getTime() + days * 86_400_000).toISOString() : null, person.atlas_sub ? null : person.ip_hash).first()
  if (made) return 'done'
  return await db.prepare('SELECT 1 FROM people WHERE id = ? AND merged_into IS NULL').bind(id).first() ? 'held' : 'missing'
}

/** Ends a hold before its time. `stops` says whether whoever asks may lift a stop. */
export async function endHold(db: D1Database, id: number, person: string, by: Person, stops: boolean) {
  return Boolean(await db.prepare(`UPDATE holds SET ended_at = ?1, ended_by = ?2 WHERE id = ?3 AND person = ?4 AND ended_at IS NULL ${stops ? '' : "AND kind = 'pause'"} RETURNING id`)
    .bind(now(), by.id, id, person).first())
}

/** What a person who joins another brings along: being held does not end by signing in. */
export const joinHolds = (db: D1Database, from: string, into: string) => {
  const joined = 'EXISTS (SELECT 1 FROM people WHERE id = ?1 AND merged_into = ?2)'
  return [
    db.prepare(`UPDATE holds SET person = ?2 WHERE person = ?1 AND ${joined}`).bind(from, into),
    // When both accounts hold an active check, end the source's check before moving it so one person never holds two active checks.
    db.prepare(`UPDATE checks SET ended_at = ?3 WHERE person = ?1 AND ended_at IS NULL AND ${joined} AND EXISTS (SELECT 1 FROM checks WHERE person = ?2 AND ended_at IS NULL)`).bind(from, into, now()),
    db.prepare(`UPDATE checks SET person = ?2 WHERE person = ?1 AND ${joined}`).bind(from, into),
  ]
}

export const HOLDS_PAGE = 50
/** Holds from the newest down, of everybody or of one person: for moderators. */
export async function holdsPage(db: D1Database, { person = null, before = null }: { person?: string | null; before?: number | null } = {}) {
  const { results } = await db.prepare(`SELECT h.id, h.kind, h.at, h.until, h.note, h.records, ${SOURCED}, h.person, h.ended_at, p.name, b.name AS by_name, e.name AS ended_by_name
    FROM holds h JOIN people p ON p.id = h.person JOIN people b ON b.id = h.by LEFT JOIN people e ON e.id = h.ended_by
    WHERE h.id < ?1 ${person ? 'AND h.person = ?2' : ''} ORDER BY h.id DESC LIMIT ${HOLDS_PAGE + 1}`)
    .bind(before ?? Number.MAX_SAFE_INTEGER, ...(person ? [person] : [])).all<Stored & Omit<GivenHold, keyof Hold>>()
  return {
    holds: results.slice(0, HOLDS_PAGE).map((row): GivenHold => ({ ...read(row), person: row.person, name: row.name, by_name: row.by_name, ended_at: row.ended_at, ended_by_name: row.ended_by_name })),
    next: results.length > HOLDS_PAGE ? results[HOLDS_PAGE - 1].id : null,
  }
}
