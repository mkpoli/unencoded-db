// Retiring a record's number: who may do it, what is said of a retired one, and the list of them all.
import { parseRecordCode } from '$lib/code'
import { cleanIds } from '$lib/ids'
import { RETIRE_OVER, RETIRE_REASONS, RETIRED_KINDS, retireReason, type RetiredKind, type RetireReason } from '$lib/retire'
import { holdOf } from './hold'
import { WHO, WHO_COLUMNS, type Person } from './people'

/** `changes` is the count the contributors' page shows; `own` is set when the person asked about took the record out. */
export type Retiring = { may: boolean; changes: number; signedIn: boolean; own: boolean }

/** Whether a person may retire a number: a moderator, or a signed-in account with more than RETIRE_OVER saved
 * changes. An agent counts as the account it acts for, and nobody
 * whose adding and editing is paused may. Both people are read by key. */
export async function retiring(db: D1Database, person: Person | null | undefined, removedBy: string | null = null): Promise<Retiring> {
  if (!person) return { may: false, changes: 0, signedIn: false, own: false }
  const row = await db.prepare(`SELECT a.changes, COALESCE((SELECT COALESCE(r.merged_into, r.id) = a.id FROM people r WHERE r.id = ?2), 0) AS own
    FROM people p JOIN people a ON a.id = COALESCE(p.merged_into, p.id) WHERE p.id = ?1`).bind(person.id, removedBy).first<{ changes: number; own: number }>()
  const changes = row?.changes ?? 0
  if (!person.moderator && await holdOf(db, person)) return { may: false, changes, signedIn: person.atlas, own: false }
  return { may: !person.banned && (person.moderator || (person.atlas && changes > RETIRE_OVER)), changes, signedIn: person.atlas, own: !person.banned && Boolean(row?.own) }
}

/** What a person may do about a number out of use. One a moderator did not pass was never shown: only a moderator puts it back. */
export async function returning(db: D1Database, person: Person | null | undefined, entry: { removed_by: string | null; check_id: number | null }) {
  const standing = await retiring(db, person, entry.removed_by)
  return entry.check_id === null || person?.moderator ? standing : { ...standing, may: false, own: false }
}

/** Whoever may retire a number may put any back, and so may the person who retired this one. */
export const mayPutBack = (standing: Retiring) => standing.may || standing.own

// Who last merged a record into another.
const MERGED_BY = "SELECT actor FROM revisions WHERE entry_id = e.id AND sighting_id IS NULL AND kind = 'merge' ORDER BY id DESC LIMIT 1"

/** Whether a person may part a merged record from the one it joined: the same people who put a number back. */
export async function mayUnmerge(db: D1Database, person: Person | null | undefined, id: number) {
  const row = await db.prepare(`SELECT (${MERGED_BY}) AS actor FROM entries e WHERE e.id = ?`).bind(id).first<{ actor: string | null }>()
  return retiring(db, person, row?.actor ?? null)
}

/** Of the records merged into one, those a person may part from it. */
export async function unmergeable(db: D1Database, person: Person | null | undefined, ids: number[]) {
  const standing = await retiring(db, person)
  if (!ids.length || standing.may) return { standing, ids }
  if (!person || person.banned) return { standing, ids: [] }
  const { results } = await db.prepare(`SELECT e.id FROM entries e JOIN people p ON p.id = (${MERGED_BY}) WHERE e.id IN (SELECT value FROM json_each(?1)) AND COALESCE(p.merged_into, p.id) = (SELECT COALESCE(merged_into, id) FROM people WHERE id = ?2) ORDER BY e.id`).bind(JSON.stringify(ids), person.id).all<{ id: number }>()
  return { standing, ids: results.map(row => row.id) }
}

/** Whether a moderator hid a record or one it was merged into, however far on: what joined it stays out of sight too. */
export const underHidden = (id: string) => `EXISTS (WITH RECURSIVE above(id) AS (SELECT ${id} UNION SELECT a.merged_into FROM above JOIN entries a ON a.id = above.id WHERE a.merged_into IS NOT NULL)
  SELECT 1 FROM above JOIN entries a ON a.id = above.id WHERE a.hidden_at IS NOT NULL AND a.removed_by IS NULL)`

/** Whether a merged record's way on leads to one a moderator hid. */
export const leadsToHidden = async (db: D1Database, id: number) => Boolean((await db.prepare(`SELECT ${underHidden('?1')} AS hidden`).bind(id).first<{ hidden: number }>())!.hidden)

// `into_stands` says whether the record joined is in use itself, so that the merge can be undone.
type Retirement = { kind: RetiredKind; into_id: number | null; into_stands: number; at: string | null; reason: RetireReason; note: string | null; by_id: string | null; by_name: string | null; by_agent: string | null; by_model: string | null }
type Stored<T> = T & { reason: string | null; redacted: number }

// Numbers out of use, each scan kept to its own partial index: the records a contributor removed, and the ones
// merged into another. What a moderator hid is neither, nor what was merged into such a record.
const RETIRED = (where: string) => `WITH retired AS (
    SELECT id, CASE WHEN check_id IS NULL THEN ids END AS ids, CASE WHEN check_id IS NULL THEN layout END AS layout, 'removed' AS kind, NULL AS into_id FROM entries INDEXED BY entries_hidden_moderation WHERE hidden_at IS NOT NULL AND removed_by IS NOT NULL AND merged_into IS NULL AND ${where}
    UNION ALL SELECT id, ids, layout, 'merged', merged_into FROM entries INDEXED BY entries_merged_export WHERE merged_into IS NOT NULL AND hidden_at IS NULL AND ${where})`
const FROM = `FROM retired e LEFT JOIN entries i ON i.id = e.into_id
  LEFT JOIN revisions r ON r.id = (SELECT id FROM revisions WHERE entry_id = e.id AND sighting_id IS NULL AND kind = CASE e.kind WHEN 'merged' THEN 'merge' ELSE 'hide' END ORDER BY id DESC LIMIT 1) ${WHO('r.actor')}
  WHERE NOT ${underHidden('e.into_id')}`
const REASON = "CASE e.kind WHEN 'removed' THEN COALESCE(json_extract(r.snapshot, '$.reason'), 'other') END"
const COLUMNS = `e.kind, e.into_id, COALESCE(i.merged_into IS NULL AND i.hidden_at IS NULL, 0) AS into_stands, r.at, ${REASON} AS reason, CASE WHEN r.redacted_at IS NULL THEN r.summary END AS note, r.redacted_at IS NOT NULL AS redacted, ${WHO_COLUMNS}`
const shaped = <T extends object>(row: Stored<T>) => ({ ...row, reason: retireReason(row.reason), redacted: Boolean(row.redacted) }) as Omit<T, 'reason'> & { reason: RetireReason | null; redacted: boolean }

/** How a number left use, by whom, when and why, or null while its record stands. */
export async function retirementOf(db: D1Database, id: number) {
  const row = await db.prepare(`${RETIRED('id = ?1')} SELECT ${COLUMNS} ${FROM}`).bind(id).first<Stored<Retirement>>()
  return row && shaped<Retirement>(row)
}

export const RETIRED_PAGE = 100
export type RetiredFilter = { query?: string; by?: string; kind?: RetiredKind | null; reason?: RetireReason | null; before?: number | null }

/** Retired numbers from the highest down. `query` is a record's code, or text of its description or its reason. */
export async function retiredPage(db: D1Database, { query = '', by = '', kind = null, reason = null, before = null }: RetiredFilter = {}) {
  const [rows, counts] = await db.batch<unknown>([
    db.prepare(`${RETIRED('id < ?1')} SELECT e.id, e.ids, e.layout, ${COLUMNS} ${FROM}
      AND (?2 = '' OR COALESCE(m.id, p.id) = ?2) AND (?6 IS NULL OR e.kind = ?6) AND (?7 IS NULL OR ${REASON} = ?7)
      AND (?3 = '' OR e.id = ?4 OR e.into_id = ?4 OR instr(e.ids, ?5) OR (r.redacted_at IS NULL AND instr(lower(r.summary), lower(?3))))
      ORDER BY e.id DESC LIMIT ${RETIRED_PAGE + 1}`).bind(before ?? Number.MAX_SAFE_INTEGER, by, query, parseRecordCode(query), cleanIds(query) || query, kind, reason),
    db.prepare(`SELECT 'removed' AS kind, COALESCE(json_extract(r.snapshot, '$.reason'), 'other') AS reason, COUNT(*) AS n
      FROM entries e INDEXED BY entries_hidden_moderation LEFT JOIN revisions r ON r.id = (SELECT id FROM revisions WHERE entry_id = e.id AND sighting_id IS NULL AND kind = 'hide' ORDER BY id DESC LIMIT 1)
      WHERE e.hidden_at IS NOT NULL AND e.removed_by IS NOT NULL AND e.merged_into IS NULL GROUP BY 2
      UNION ALL SELECT 'merged', NULL, COUNT(*) FROM entries e INDEXED BY entries_merged_export
      WHERE e.merged_into IS NOT NULL AND e.hidden_at IS NULL AND NOT ${underHidden('e.merged_into')}`),
  ])
  const found = (rows.results as Stored<Retirement & { id: number; ids: string | null; layout: string | null }>[]).map(shaped)
  const held = counts.results as { kind: RetiredKind; reason: string | null; n: number }[]
  const sum = (match: (row: { kind: RetiredKind; reason: string | null }) => boolean) => held.reduce((n, row) => n + (match(row) ? row.n : 0), 0)
  return {
    records: found.slice(0, RETIRED_PAGE),
    next: found.length > RETIRED_PAGE ? found[RETIRED_PAGE - 1].id : null,
    kinds: Object.fromEntries(RETIRED_KINDS.map(name => [name, sum(row => row.kind === name)])) as Record<RetiredKind, number>,
    reasons: Object.fromEntries(RETIRE_REASONS.map(name => [name, sum(row => row.reason === name)])) as Record<RetireReason, number>,
  }
}
