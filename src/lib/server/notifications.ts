// A person's notices of comments, changes and thanks, newest first.
import { UNREAD_SHOWN } from '$lib/notifications'

export const NOTIFICATIONS_PAGE = 50

// `kind` is 'comment', 'thank' or the kind of the revision; `text` is the comment's opening or the summary of the revision, for a thank the one thanked for.
// `change`, `change_sighting`, `snapshot` and `redacted_at` are the revision's own, for showing what it held.
export type Notification = { id: number; read_at: string | null; kind: string; entry_id: number; sighting_id: number | null; comment_id: number | null; ids: string | null; text: string | null; at: string; by_id: string | null; by_name: string | null; change_id: number | null; change: string | null; change_sighting: number | null; snapshot: string | null; redacted_at: string | null }

/** How many notices a person has not read, counted no further than one past what the badge shows. */
export async function unreadCount(db: D1Database, person: string) {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM notifications WHERE person = ? AND read_at IS NULL LIMIT ?)').bind(person, UNREAD_SHOWN + 1).first<{ n: number }>()
  return row?.n ?? 0
}

export async function notificationsOf(db: D1Database, person: string, before: number | null = null) {
  const { results } = await db.prepare(`SELECT n.id, n.read_at, CASE WHEN k.id IS NOT NULL THEN 'thank' WHEN r.kind IN ('hide', 'unhide') THEN CASE WHEN r.sighting_id IS NULL THEN CASE r.kind WHEN 'hide' THEN 'remove_record' ELSE 'put_back_record' END ELSE CASE r.kind WHEN 'hide' THEN 'remove' ELSE 'put_back' END END ELSE COALESCE(r.kind, 'comment') END AS kind, e.id AS entry_id, COALESCE(c.sighting_id, r.sighting_id) AS sighting_id, c.id AS comment_id, e.ids,
      CASE WHEN c.id IS NOT NULL THEN substr(c.body, 1, 280) WHEN r.redacted_at IS NULL THEN r.summary END AS text, n.at, COALESCE(m.id, p.id) AS by_id, COALESCE(m.name, p.name) AS by_name, r.id AS change_id, r.kind AS change, r.sighting_id AS change_sighting, r.snapshot, r.redacted_at
    FROM notifications n LEFT JOIN comments c ON c.id = n.comment_id LEFT JOIN thanks k ON k.id = n.thank_id LEFT JOIN revisions r ON r.id = COALESCE(n.revision_id, k.revision_id) JOIN entries e ON e.id = COALESCE(c.entry_id, r.entry_id)
      LEFT JOIN sightings s ON s.id = r.sighting_id LEFT JOIN people p ON p.id = COALESCE(c.author, k.person, r.actor) LEFT JOIN people m ON m.id = p.merged_into
    WHERE n.person = ? AND n.id < ? AND c.hidden_at IS NULL AND (e.hidden_at IS NULL OR e.removed_by IS NOT NULL AND e.check_id IS NULL OR e.check_id IS NOT NULL AND (EXISTS (SELECT 1 FROM checks WHERE id = e.check_id AND person = n.person) OR EXISTS (SELECT 1 FROM people WHERE id = n.person AND role = 'moderator' AND banned_at IS NULL))) AND (s.hidden_at IS NULL OR s.removed_by IS NOT NULL) ORDER BY n.id DESC LIMIT ?`)
    .bind(person, before ?? Number.MAX_SAFE_INTEGER, NOTIFICATIONS_PAGE + 1).all<Notification>()
  return { notifications: results.slice(0, NOTIFICATIONS_PAGE), next: results.length > NOTIFICATIONS_PAGE ? results[NOTIFICATIONS_PAGE - 1].id : null }
}

/** The newest notice a person holds, shown or not: what a reading of the page reaches up to. */
export async function latestNotice(db: D1Database, person: string) {
  return (await db.prepare('SELECT MAX(id) AS id FROM notifications WHERE person = ?').bind(person).first<{ id: number | null }>())?.id ?? 0
}

/** Marks read what the page held when it was shown; a notice that came after stays unread. */
export async function markRead(db: D1Database, person: string, upto: number) {
  await db.prepare('UPDATE notifications SET read_at = ? WHERE person = ? AND read_at IS NULL AND id <= ?').bind(new Date().toISOString(), person, upto).run()
}

/** Whether a record holds a change that can be thanked for. */
export async function thankable(db: D1Database, entry: number, revision: number) {
  return Boolean(await db.prepare('SELECT 1 FROM revisions r LEFT JOIN sightings s ON s.id = r.sighting_id WHERE r.id = ? AND r.entry_id = ? AND s.hidden_at IS NULL').bind(revision, entry).first())
}

/** Thanks whoever made a change of a record, once for a person and once for an address: false when the change is the person's own. */
export async function thank(db: D1Database, entry: number, revision: number, who: { actor: string; ip: string | null }) {
  const row = await db.prepare(`INSERT OR IGNORE INTO thanks(revision_id, person, at, ip_hash)
    SELECT r.id, ?3, ?4, ?5 FROM revisions r JOIN people p ON p.id = r.actor LEFT JOIN sightings s ON s.id = r.sighting_id
    WHERE r.id = ?1 AND r.entry_id = ?2 AND s.hidden_at IS NULL AND COALESCE(p.merged_into, p.id) <> ?3
      AND NOT EXISTS (SELECT 1 FROM thanks WHERE revision_id = ?1 AND ip_hash = ?5) RETURNING id`)
    .bind(revision, entry, who.actor, new Date().toISOString(), who.ip).first<{ id: number }>()
  return Boolean(row) || Boolean(await db.prepare('SELECT 1 FROM thanks WHERE revision_id = ?1 AND (person = ?2 OR ip_hash = ?3)').bind(revision, who.actor, who.ip).first())
}

/** Which of the changes on a page a person has thanked for. */
export async function thankedOf(db: D1Database, person: string, revisions: number[]) {
  const { results } = await db.prepare('SELECT revision_id AS id FROM thanks WHERE person = ? AND revision_id IN (SELECT value FROM json_each(?))').bind(person, JSON.stringify(revisions)).all<{ id: number }>()
  return results.map(row => row.id)
}
