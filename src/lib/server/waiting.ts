// Who stands under a check, and who sees what waits under one.
const ACCOUNT = '(SELECT COALESCE(merged_into, id) FROM people WHERE id = ?1)'

/** The check a person's new records wait for now, or null: none for a moderator. An agent is checked with the account it acts for. */
export const RUNNING = (columns: string) => `(SELECT ${columns} FROM checks c JOIN people a ON a.id = c.person WHERE c.person = ${ACCOUNT} AND c.ended_at IS NULL AND a.role IS NOT 'moderator' ORDER BY c.id LIMIT 1)`
export const runningCheck = async (db: D1Database, person: string) => (await db.prepare(`SELECT ${RUNNING('c.id')} AS id`).bind(person).first<{ id: number | null }>())?.id ?? null

/** Whether a person is a moderator, by id. */
export const isModerator = async (db: D1Database, person: string) => Boolean(await db.prepare(`SELECT 1 FROM people WHERE id = ${ACCOUNT} AND role = 'moderator' AND banned_at IS NULL`).bind(person).first())

/** In a query whose first value is a person: whether they may see what stands under the check. */
export const SEES = (check: string) => `(EXISTS (SELECT 1 FROM people WHERE id = ${ACCOUNT} AND role = 'moderator' AND banned_at IS NULL) OR EXISTS (SELECT 1 FROM checks WHERE id = ${check} AND person = ${ACCOUNT}))`
/** Whether a person may see what waits, or was not passed, under a check: a moderator, or the person whose record it is. */
export const mayRead = async (db: D1Database, check: number, person: string | null | undefined) =>
  Boolean(person && (await db.prepare(`SELECT ${SEES('?2')} AS sees`).bind(person, check).first<{ sees: number }>())!.sees)

type State = { hidden_at: string | null; removed_by: string | null; check_id: number | null }
export const isWaiting = (entry: Pick<State, 'removed_by' | 'check_id'>) => entry.check_id !== null && entry.removed_by === null
/** Whether a record is closed to a person: hidden or out of use, unless it waits and the person may see it. */
export const closedTo = async (db: D1Database, entry: State, person: string | null | undefined) =>
  Boolean(entry.hidden_at) && !(isWaiting(entry) && await mayRead(db, entry.check_id!, person))
/** Whether what a record held was never shown, and a person is not one of those who may see it. */
export const unseenBy = async (db: D1Database, entry: State, person: string | null | undefined) => entry.check_id !== null && !await mayRead(db, entry.check_id, person)

/** Whether a picture belongs to a record under a check that a person may see. */
export const mayReadPicture = async (db: D1Database, key: string, person: string) => {
  const rows = (table: string, column: string) => `SELECT sighting_id FROM ${table} WHERE ${column} = ?2`
  return Boolean(await db.prepare(`SELECT 1 FROM (${rows('sighting_media', 'image_key')} UNION ALL ${rows('sighting_media', 'thumb_key')} UNION ALL ${rows('sighting_via_media', 'image_key')} UNION ALL ${rows('sighting_via_media', 'thumb_key')}) m
    JOIN sightings s ON s.id = m.sighting_id JOIN entries e ON e.id = s.entry_id WHERE e.check_id IS NOT NULL AND s.hidden_at IS NULL AND ${SEES('e.check_id')} LIMIT 1`).bind(person, key).first())
}
