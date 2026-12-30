// Checks: a person whose new records are shown once a moderator has passed them.
import { CHECK_PASSES, type Check, type GivenCheck } from '$lib/hold'
import type { RetireReason } from '$lib/retire'
import { settleWaiting, TILE_COLUMNS, toTile, type TileRow, type Who } from './entries'
import type { Person } from './people'
import { RUNNING } from './waiting'

const now = () => new Date().toISOString()

/** The check a person's new records wait for now. An agent is checked with the account it acts for. */
export const checkOf = async (db: D1Database, person: Pick<Person, 'id' | 'moderator'> | null | undefined) =>
  person && !person.moderator ? await db.prepare(`SELECT id, at, note, streak FROM checks WHERE id = ${RUNNING('c.id')}`).bind(person.id).first<Check>() : null

export type CheckRefusal = 'missing' | 'moderator' | 'checked'
export async function startCheck(db: D1Database, id: string, by: Person, note: string): Promise<CheckRefusal | 'done'> {
  const person = await db.prepare(`SELECT p.role, p.atlas_sub, COALESCE((SELECT r.ip_hash FROM revisions r WHERE r.actor = p.id ORDER BY r.id DESC LIMIT 1), (SELECT f.ip_hash FROM refusals f WHERE f.person = p.id ORDER BY f.at DESC LIMIT 1)) AS ip_hash
    FROM people p WHERE p.id = ? AND p.merged_into IS NULL`).bind(id).first<{ role: string; atlas_sub: string | null; ip_hash: string | null }>()
  if (!person) return 'missing'
  if (person.role === 'moderator') return 'moderator'
  const made = await db.prepare('INSERT INTO checks(person, at, by, note, ip_hash) SELECT ?1, ?2, ?3, ?4, CASE WHEN p.atlas_sub IS NULL THEN ?5 ELSE NULL END FROM people p WHERE p.id = ?1 AND p.merged_into IS NULL AND NOT EXISTS (SELECT 1 FROM checks WHERE person = ?1 AND ended_at IS NULL) RETURNING id')
    .bind(id, now(), by.id, note, person.ip_hash).first()
  if (made) return 'done'
  // The person may have signed in to another account meanwhile.
  return await db.prepare('SELECT 1 FROM people WHERE id = ? AND merged_into IS NULL').bind(id).first() ? 'checked' : 'missing'
}

/** Ends a check. Records that still wait go on waiting: ending it passes none of them. */
export const endCheck = async (db: D1Database, id: number, person: string, by: Person) =>
  Boolean(await db.prepare('UPDATE checks SET ended_at = ?, ended_by = ? WHERE id = ? AND person = ? AND ended_at IS NULL RETURNING id').bind(now(), by.id, id, person).first())

/** Settles a record that waits. `version` is the one the moderator looked at, from `versionOf`: one changed since is not settled. */
export const passWaiting = (db: D1Database, entry: number, check: number, version: number, who: Who) => settleWaiting(db, entry, check, version, who, { pass: true, ends: CHECK_PASSES })
export const refuseWaiting = (db: D1Database, entry: number, check: number, version: number, who: Who, reason: RetireReason, note: string | null) => settleWaiting(db, entry, check, version, who, { pass: false, reason, note })

const GIVEN = `SELECT c.id, c.at, c.note, c.streak, c.person, c.ended_at, p.name, b.name AS by_name, e.name AS ended_by_name, c.waiting
  FROM checks c JOIN people p ON p.id = c.person JOIN people b ON b.id = c.by LEFT JOIN people e ON e.id = c.ended_by`
export const getCheck = (db: D1Database, id: number) => db.prepare(`${GIVEN} WHERE c.id = ?`).bind(id).first<GivenCheck>()

export const CHECKS_PAGE = 50
/** The checks that go on or still have records waiting, newest first: all of them for a moderator, else the reader's own. */
export async function openChecks(db: D1Database, person: Pick<Person, 'id' | 'moderator' | 'banned'> | null | undefined, before: number | null = null) {
  if (!person) return { checks: [] as GivenCheck[], next: null as number | null }
  const all = person.moderator && !person.banned
  const { results } = await db.prepare(`${GIVEN} WHERE (c.ended_at IS NULL OR c.waiting > 0) AND c.id < ?1 ${all ? '' : 'AND c.person = (SELECT COALESCE(merged_into, id) FROM people WHERE id = ?2)'} ORDER BY c.id DESC LIMIT ${CHECKS_PAGE + 1}`)
    .bind(before ?? Number.MAX_SAFE_INTEGER, ...(all ? [] : [person.id])).all<GivenCheck>()
  return { checks: results.slice(0, CHECKS_PAGE), next: results.length > CHECKS_PAGE ? results[CHECKS_PAGE - 1].id : null }
}

/** Checks from the newest down, of everybody or of one person: for moderators. */
export async function checksPage(db: D1Database, { person = null, before = null }: { person?: string | null; before?: number | null } = {}) {
  const { results } = await db.prepare(`${GIVEN} WHERE c.id < ?1 ${person ? 'AND c.person = ?2' : ''} ORDER BY c.id DESC LIMIT ${CHECKS_PAGE + 1}`)
    .bind(before ?? Number.MAX_SAFE_INTEGER, ...(person ? [person] : [])).all<GivenCheck>()
  return { checks: results.slice(0, CHECKS_PAGE), next: results.length > CHECKS_PAGE ? results[CHECKS_PAGE - 1].id : null }
}

export const WAITING_PAGE = 60
const VERSION = '(SELECT max(id) FROM revisions WHERE entry_id = e.id)', CHANGED = '(SELECT CASE WHEN r.at > e.created_at THEN r.at END FROM revisions r WHERE r.entry_id = e.id ORDER BY r.id DESC LIMIT 1)'
/** A record that waits, as the moderator sees it now, and when it was changed after it was added. */
export type Version = { version: number; changed_at: string | null }
export const versionOf = async (db: D1Database, entry: number) => (await db.prepare(`SELECT ${VERSION} AS version, ${CHANGED} AS changed_at FROM entries e WHERE e.id = ?`).bind(entry).first<Version>())!

/** The records that wait under a check, from the oldest up, so that they are passed in the order they were added. */
export async function waitingEntries(db: D1Database, check: number, after = 0) {
  const { results } = await db.prepare(`SELECT ${TILE_COLUMNS}, ${VERSION} AS version, ${CHANGED} AS changed_at FROM entries e INDEXED BY entries_waiting WHERE e.check_id = ? AND e.removed_by IS NULL AND e.id > ? ORDER BY e.id LIMIT ?`).bind(check, after, WAITING_PAGE + 1).all<TileRow & Version>()
  const entries = results.slice(0, WAITING_PAGE).map(row => ({ ...toTile(row), version: row.version, changed_at: row.changed_at }))
  return { entries, next: results.length > WAITING_PAGE ? entries.at(-1)!.id : null }
}
