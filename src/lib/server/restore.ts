// A number retired for want of a source comes back with the source on it.
import { isSourceless } from '$lib/warning'
import { evidenceError, getEntryRow, putBackEntry, retiredAt, type Who } from './entries'
import type { Person } from './people'
import { mayPutBack, retirementOf, retiring } from './retire'

type Entry = { id: number; hidden_at: string | null; removed_by: string | null; merged_into: number | null }

/** The retirement of a record out of use for want of a source, so that a source may still be added to it, or
 * null. The mark is read before the reason: one made after it is another. */
export async function lacksSource(db: D1Database, entry: Entry) {
  if (!entry.hidden_at || !entry.removed_by || entry.merged_into) return null
  const mark = await retiredAt(db, entry.id)
  const reason = (await retirementOf(db, entry.id))?.reason
  return reason && isSourceless(reason) ? mark : null
}

/** Why a sighting does not show where a retired character was published, or null. */
export const sourceError = (fields: Parameters<typeof evidenceError>[0][number], pictured: boolean, own: boolean) => evidenceError([fields], [pictured], [], [own])?.error ?? null

/** After its source was added: puts the number back when the person may, else asks the moderators to. `mark` is
 * the retirement the source was meant for, from `lacksSource`: a later one, perhaps by somebody else, is not undone. */
export async function restore(db: D1Database, entry: Entry, person: Person | null, who: Who, mark: number): Promise<'back' | 'proposed'> {
  const by = (await getEntryRow(db, entry.id))?.removed_by ?? null
  if (by && mayPutBack(await retiring(db, person, by)) && await putBackEntry(db, entry.id, who, mark) === 'done') return 'back'
  await db.prepare('INSERT INTO reports(entry_id, reason, reporter, at, put_back) SELECT ?1, \'\', ?2, ?3, 1 WHERE NOT EXISTS (SELECT 1 FROM reports WHERE entry_id = ?1 AND put_back = 1 AND resolved_at IS NULL)')
    .bind(entry.id, who.actor, new Date().toISOString()).run()
  return 'proposed'
}

export const proposedBack = async (db: D1Database, id: number) => Boolean(await db.prepare('SELECT 1 FROM reports WHERE entry_id = ? AND put_back = 1 AND resolved_at IS NULL LIMIT 1').bind(id).first())

/** Whether a picture belongs to a source somebody added to a number out of use, for the moderators who decide on it. */
export const addedPicture = async (db: D1Database, key: string) => Boolean(await db.prepare(`SELECT 1 FROM (SELECT sighting_id FROM sighting_media WHERE image_key = ?1 UNION SELECT sighting_id FROM sighting_media WHERE thumb_key = ?1
  UNION SELECT sighting_id FROM sighting_via_media WHERE image_key = ?1 UNION SELECT sighting_id FROM sighting_via_media WHERE thumb_key = ?1) m
  JOIN sightings s ON s.id = m.sighting_id JOIN entries e ON e.id = s.entry_id WHERE s.hidden_at IS NULL AND e.removed_by IS NOT NULL AND s.created_at > e.hidden_at LIMIT 1`).bind(key).first())
