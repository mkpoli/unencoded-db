// Checks: a person whose new records are shown once a moderator has passed them.
import { CHECK_PASSES, type Check, type GivenCheck } from '$lib/hold'
import type { RetireReason } from '$lib/retire'
import { settleWaiting, TILE_COLUMNS, toTile, type TileRow, type Who } from './entries'
import type { Person } from './people'

const ACCOUNT = '(SELECT COALESCE(merged_into, id) FROM people WHERE id = ?1)'
const now = () => new Date().toISOString()

/** The check a person's new records wait for now. An agent is checked with the account it acts for. */
export const checkOf = async (db: D1Database, person: Pick<Person, 'id' | 'moderator'> | null | undefined) =>
  person && !person.moderator ? await db.prepare(`SELECT id, at, note, streak FROM checks WHERE person = ${ACCOUNT} AND ended_at IS NULL ORDER BY id LIMIT 1`).bind(person.id).first<Check>() : null

export type CheckRefusal = 'missing' | 'moderator' | 'checked'
export async function startCheck(db: D1Database, id: string, by: Person, note: string): Promise<CheckRefusal | 'done'> {
  const person = await db.prepare(`SELECT p.role, p.atlas_sub, COALESCE((SELECT r.ip_hash FROM revisions r WHERE r.actor = p.id ORDER BY r.id DESC LIMIT 1), (SELECT f.ip_hash FROM refusals f WHERE f.person = p.id ORDER BY f.at DESC LIMIT 1)) AS ip_hash
    FROM people p WHERE p.id = ? AND p.merged_into IS NULL`).bind(id).first<{ role: string; atlas_sub: string | null; ip_hash: string | null }>()
  if (!person) return 'missing'
  if (person.role === 'moderator') return 'moderator'
  const made = await db.prepare('INSERT INTO checks(person, at, by, note, ip_hash) SELECT ?1, ?2, ?3, ?4, ?5 WHERE NOT EXISTS (SELECT 1 FROM checks WHERE person = ?1 AND ended_at IS NULL) RETURNING id')
    .bind(id, now(), by.id, note, person.atlas_sub ? null : person.ip_hash).first()
  return made ? 'done' : 'checked'
}

/** Ends a check. Records that still wait go on waiting: ending it passes none of them. */
export const endCheck = async (db: D1Database, id: number, person: string, by: Person) =>
  Boolean(await db.prepare('UPDATE checks SET ended_at = ?, ended_by = ? WHERE id = ? AND person = ? AND ended_at IS NULL RETURNING id').bind(now(), by.id, id, person).first())

export const passWaiting = (db: D1Database, entry: number, check: number, who: Who) => settleWaiting(db, entry, check, who, { pass: true, ends: CHECK_PASSES })
export const refuseWaiting = (db: D1Database, entry: number, check: number, who: Who, reason: RetireReason, note: string | null) => settleWaiting(db, entry, check, who, { pass: false, reason, note })

const GIVEN = `SELECT c.id, c.at, c.note, c.streak, c.person, c.ended_at, p.name, b.name AS by_name, e.name AS ended_by_name, (SELECT count(*) FROM entries w INDEXED BY entries_by_check WHERE w.check_id = c.id) AS waiting
  FROM checks c JOIN people p ON p.id = c.person JOIN people b ON b.id = c.by LEFT JOIN people e ON e.id = c.ended_by`
export const getCheck = (db: D1Database, id: number) => db.prepare(`${GIVEN} WHERE c.id = ?`).bind(id).first<GivenCheck>()

/** Whether a person may see a record that waits under a check: a moderator, or the person whose record it is. */
export const mayRead = async (db: D1Database, check: number, person: Pick<Person, 'id' | 'moderator' | 'banned'> | null | undefined) =>
  Boolean(person && (person.moderator && !person.banned || await db.prepare(`SELECT 1 FROM checks WHERE id = ?2 AND person = ${ACCOUNT}`).bind(person.id, check).first()))

/** The checks under which records wait for a picture's reader to see it, or none. */
export async function mayReadPicture(db: D1Database, key: string, person: Person | null) {
  if (!person) return false
  const rows = (table: string, column: string) => `SELECT sighting_id FROM ${table} WHERE ${column} = ?1`
  const { results } = await db.prepare(`SELECT DISTINCT e.check_id AS id FROM (${rows('sighting_media', 'image_key')} UNION ${rows('sighting_media', 'thumb_key')} UNION ${rows('sighting_via_media', 'image_key')} UNION ${rows('sighting_via_media', 'thumb_key')}) m
    JOIN sightings s ON s.id = m.sighting_id JOIN entries e ON e.id = s.entry_id WHERE e.check_id IS NOT NULL AND s.hidden_at IS NULL`).bind(key).all<{ id: number }>()
  for (const { id } of results) if (await mayRead(db, id, person)) return true
  return false
}

export const CHECKS_PAGE = 50
/** The checks that go on or still have records waiting, newest first: all of them for a moderator, else the reader's own. */
export async function openChecks(db: D1Database, person: Pick<Person, 'id' | 'moderator' | 'banned'> | null | undefined) {
  if (!person) return []
  const all = person.moderator && !person.banned
  const { results } = await db.prepare(`SELECT * FROM (${GIVEN} ${all ? '' : `WHERE c.person = ${ACCOUNT}`}) WHERE ended_at IS NULL OR waiting > 0 ORDER BY id DESC LIMIT ${CHECKS_PAGE}`)
    .bind(...(all ? [] : [person.id])).all<GivenCheck>()
  return results
}

/** Checks from the newest down, of everybody or of one person: for moderators. */
export async function checksPage(db: D1Database, { person = null, before = null }: { person?: string | null; before?: number | null } = {}) {
  const { results } = await db.prepare(`${GIVEN} WHERE c.id < ?1 ${person ? 'AND c.person = ?2' : ''} ORDER BY c.id DESC LIMIT ${CHECKS_PAGE + 1}`)
    .bind(before ?? Number.MAX_SAFE_INTEGER, ...(person ? [person] : [])).all<GivenCheck>()
  return { checks: results.slice(0, CHECKS_PAGE), next: results.length > CHECKS_PAGE ? results[CHECKS_PAGE - 1].id : null }
}

export const WAITING_PAGE = 60
/** The records that wait under a check, from the oldest up, so that they are passed in the order they were added. */
export async function waitingEntries(db: D1Database, check: number, after = 0) {
  const { results } = await db.prepare(`SELECT ${TILE_COLUMNS} FROM entries e INDEXED BY entries_by_check WHERE e.check_id = ? AND e.id > ? ORDER BY e.id LIMIT ?`).bind(check, after, WAITING_PAGE + 1).all<TileRow>()
  const entries = results.slice(0, WAITING_PAGE).map(toTile)
  return { entries, next: results.length > WAITING_PAGE ? entries.at(-1)!.id : null }
}
