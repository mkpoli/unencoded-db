// A number retired for want of a source comes back with the source on it.
import { isSourceless } from '$lib/warning'
import { evidenceError, putBackEntry, retiredAt, type Who } from './entries'
import type { Person } from './people'
import { mayPutBack, retirementOf, retiring } from './retire'

type Entry = { id: number; hidden_at: string | null; removed_by: string | null; merged_into: number | null }

/** Whether a record is out of use for want of a source, so that a source may still be added to it. */
export async function lacksSource(db: D1Database, entry: Entry) {
  if (!entry.hidden_at || !entry.removed_by || entry.merged_into) return false
  const reason = (await retirementOf(db, entry.id))?.reason
  return Boolean(reason && isSourceless(reason))
}

/** Why a sighting does not show where a retired character was published, or null. */
export const sourceError = (fields: Parameters<typeof evidenceError>[0][number], pictured: boolean, own: boolean) => evidenceError([fields], [pictured], [], [own])?.error ?? null

/** After its source was added: puts the number back when the person may, else asks the moderators to. */
export async function restore(db: D1Database, entry: Entry, person: Person | null, who: Who): Promise<'back' | 'proposed'> {
  const mark = await retiredAt(db, entry.id)
  if (mayPutBack(await retiring(db, person, entry.removed_by)) && await putBackEntry(db, entry.id, who, mark) === 'done') return 'back'
  await db.prepare('INSERT INTO reports(entry_id, reason, reporter, at, put_back) SELECT ?1, \'\', ?2, ?3, 1 WHERE NOT EXISTS (SELECT 1 FROM reports WHERE entry_id = ?1 AND put_back = 1 AND resolved_at IS NULL)')
    .bind(entry.id, who.actor, new Date().toISOString()).run()
  return 'proposed'
}

export const proposedBack = async (db: D1Database, id: number) => Boolean(await db.prepare('SELECT 1 FROM reports WHERE entry_id = ? AND put_back = 1 AND resolved_at IS NULL LIMIT 1').bind(id).first())
