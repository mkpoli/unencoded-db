// Named bulk imports and the awaiting-review workflow for records added through them.
import { postponeReason, type PostponeReason } from '$lib/postpone'
import { retireReason, type RetireReason } from '$lib/retire'
import {
  adjustImportCounts,
  checkChanged,
  checkMark,
  claimRows,
  getEntryRow,
  putBackEntry,
  recountImport,
  reindex,
  removeEntry,
  revisionMark,
  sightingRows,
  TILE_COLUMNS,
  toTile,
  type Entry,
  type RemoveResult,
  type RetireResult,
  type Tile,
  type TileRow,
  type Who,
} from './entries'

export const IMPORT_NAME_MAX = 200
export const IMPORTS_PAGE = 50
export const IMPORT_ENTRIES_PAGE = 60

export type ImportSummary = {
  id: number
  name: string
  total: number
  pending: number
  postponed: number
  created_by: string | null
  created_at: string
  by_id: string | null
  by_name: string | null
}

/** `reviewed` only when somebody marked the record: one that is not awaiting review may never have been looked at. */
export type ImportEntry = Tile & {
  reviewed: boolean
  postponed: boolean
  postponed_reason: PostponeReason | null
  postponed_note: string | null
  postponed_at: string | null
  postponed_by_name: string | null
  rev: number
}

export type RejectedImportEntry = {
  id: number
  ids: string | null
  layout: string | null
  reason: RetireReason | null
  note: string | null
  redacted: boolean
  retired_at: string | null
  retired_by_id: string | null
  retired_by_name: string | null
  removed_by: string | null
}

export type ReviewResult = { ok: true; importId: number } | { ok: false; code: 'missing' | 'merged' | 'notImported' }
export type PostponeResult = { ok: true; importId: number } | { ok: false; code: 'missing' | 'merged' | 'notImported' | 'reviewed' | 'reason' }

export { adjustImportCounts, recountImport }

const WHO_IMPORT = 'LEFT JOIN people p ON p.id = i.created_by LEFT JOIN people m ON m.id = p.merged_into'
const WHO_IMPORT_COLUMNS = 'COALESCE(m.id, p.id) AS by_id, COALESCE(m.name, p.name) AS by_name'
const WHO_POSTPONE = 'LEFT JOIN people pp ON pp.id = e.postponed_by LEFT JOIN people pm ON pm.id = pp.merged_into'
const IMPORT_ENTRY_COLUMNS = `${TILE_COLUMNS}, e.reviewed_by, e.postponed_at, e.postponed_reason, e.postponed_note, COALESCE(pm.name, pp.name) AS postponed_by_name, e.rev`

/** Normalizes and trims an import name, returning null when blank. */
export function cleanImportName(raw: unknown): string | null {
  const value = String(raw ?? '').normalize('NFC').trim()
  return value ? value.slice(0, IMPORT_NAME_MAX).trim() || null : null
}

/** Creates a named import or returns the existing one with the same normalized name. */
export async function findOrCreateImport(db: D1Database, rawName: string, who: Pick<Who, 'actor'>): Promise<{ id: number; name: string }> {
  const name = cleanImportName(rawName)
  if (!name) throw new Error('Import name must be 1 to 200 characters.')
  const at = new Date().toISOString()
  await db.prepare('INSERT INTO imports(name, created_by, created_at) VALUES(?, ?, ?) ON CONFLICT(name) DO NOTHING')
    .bind(name, who.actor, at)
    .run()
  const row = await db.prepare('SELECT id, name FROM imports WHERE name = ?').bind(name).first<{ id: number; name: string }>()
  return row!
}

export const listImportsStatement = (db: D1Database, after?: number | null) =>
  db.prepare(`SELECT i.id, i.name, i.total, i.pending, i.postponed, i.created_by, i.created_at, ${WHO_IMPORT_COLUMNS}
    FROM imports i INDEXED BY imports_shown ${WHO_IMPORT}
    WHERE i.id < ? AND i.total > 0
    ORDER BY i.id DESC
    LIMIT ?`)
    .bind(after ?? Number.MAX_SAFE_INTEGER, IMPORTS_PAGE + 1)

export const getImportStatement = (db: D1Database, id: number) =>
  db.prepare(`SELECT i.id, i.name, i.total, i.pending, i.postponed, i.created_by, i.created_at, ${WHO_IMPORT_COLUMNS}
    FROM imports i ${WHO_IMPORT}
    WHERE i.id = ?`)
    .bind(id)

export function importEntriesStatement(db: D1Database, id: number, { pendingOnly = true, after = null }: { pendingOnly?: boolean; after?: number | null } = {}) {
  const index = pendingOnly ? 'entries_import_awaiting' : 'entries_by_import'
  const pending = pendingOnly ? ' AND e.reviewed_at IS NULL AND e.postponed_at IS NULL' : ''
  return db.prepare(`SELECT ${IMPORT_ENTRY_COLUMNS}
    FROM entries e INDEXED BY ${index}
    ${WHO_POSTPONE}
    WHERE e.import_id = ? AND e.import_id IS NOT NULL${pending} AND e.merged_into IS NULL AND e.hidden_at IS NULL AND e.id < ?
    ORDER BY e.id DESC
    LIMIT ?`)
    .bind(id, after ?? Number.MAX_SAFE_INTEGER, IMPORT_ENTRIES_PAGE + 1)
}

export const postponedImportEntriesStatement = (db: D1Database, id: number, { after = null }: { after?: number | null } = {}) =>
  db.prepare(`SELECT ${IMPORT_ENTRY_COLUMNS}
    FROM entries e INDEXED BY entries_import_postponed
    ${WHO_POSTPONE}
    WHERE e.import_id = ? AND e.import_id IS NOT NULL AND e.postponed_at IS NOT NULL AND e.reviewed_at IS NULL AND e.merged_into IS NULL AND e.hidden_at IS NULL AND e.id < ?
    ORDER BY e.id DESC
    LIMIT ?`)
    .bind(id, after ?? Number.MAX_SAFE_INTEGER, IMPORT_ENTRIES_PAGE + 1)

export const rejectedImportCountStatement = (db: D1Database, id: number) =>
  db.prepare(`SELECT count(*) AS n
    FROM entries e INDEXED BY entries_import_rejected
    WHERE e.import_id = ? AND e.import_id IS NOT NULL AND e.hidden_at IS NOT NULL AND e.removed_by IS NOT NULL AND e.merged_into IS NULL`)
    .bind(id)

export const rejectedImportEntriesStatement = (db: D1Database, id: number, { after = null }: { after?: number | null } = {}) =>
  db.prepare(`SELECT e.id, e.ids, e.layout, e.removed_by,
      r.at AS retired_at,
      COALESCE(json_extract(r.snapshot, '$.reason'), 'other') AS reason,
      CASE WHEN r.redacted_at IS NULL THEN r.summary END AS note,
      r.redacted_at IS NOT NULL AS redacted,
      COALESCE(m.id, p.id) AS retired_by_id,
      COALESCE(m.name, p.name) AS retired_by_name
    FROM entries e INDEXED BY entries_import_rejected
    LEFT JOIN revisions r ON r.id = (SELECT id FROM revisions WHERE entry_id = e.id AND sighting_id IS NULL AND kind = 'hide' ORDER BY id DESC LIMIT 1)
    LEFT JOIN people p ON p.id = r.actor
    LEFT JOIN people m ON m.id = p.merged_into
    WHERE e.import_id = ? AND e.import_id IS NOT NULL AND e.hidden_at IS NOT NULL AND e.removed_by IS NOT NULL AND e.merged_into IS NULL AND e.id < ?
    ORDER BY e.id DESC
    LIMIT ?`)
    .bind(id, after ?? Number.MAX_SAFE_INTEGER, IMPORT_ENTRIES_PAGE + 1)

export async function listImports(db: D1Database, after?: number | null) {
  const { results } = await listImportsStatement(db, after).all<ImportSummary>()
  const imports = results.slice(0, IMPORTS_PAGE)
  return { imports, next: results.length > IMPORTS_PAGE ? imports.at(-1)!.id : null }
}

export const getImport = (db: D1Database, id: number) => getImportStatement(db, id).first<ImportSummary>()

type ImportEntryRow = TileRow & Pick<Entry, 'reviewed_by' | 'postponed_at' | 'postponed_reason' | 'postponed_note' | 'rev'> & {
  postponed_by_name: string | null
}

const toImportEntry = (tile: ImportEntryRow): ImportEntry => ({
  ...toTile(tile),
  reviewed: Boolean(tile.reviewed_by),
  postponed: Boolean(tile.postponed_at) && !tile.reviewed_at,
  postponed_reason: tile.postponed_at && !tile.reviewed_at ? postponeReason(tile.postponed_reason) : null,
  postponed_note: tile.postponed_at && !tile.reviewed_at ? tile.postponed_note : null,
  postponed_at: tile.postponed_at && !tile.reviewed_at ? tile.postponed_at : null,
  postponed_by_name: tile.postponed_at && !tile.reviewed_at ? tile.postponed_by_name : null,
  rev: tile.rev,
})

export async function importEntries(db: D1Database, id: number, options: { pendingOnly?: boolean; after?: number | null } = {}) {
  const { results } = await importEntriesStatement(db, id, options).all<ImportEntryRow>()
  const page = results.slice(0, IMPORT_ENTRIES_PAGE)
  const entries = page.map(toImportEntry)
  return { entries, next: results.length > IMPORT_ENTRIES_PAGE ? entries.at(-1)!.id : null }
}

export async function postponedImportEntries(db: D1Database, id: number, options: { after?: number | null } = {}) {
  const { results } = await postponedImportEntriesStatement(db, id, options).all<ImportEntryRow>()
  const page = results.slice(0, IMPORT_ENTRIES_PAGE)
  const entries = page.map(toImportEntry)
  return { entries, next: results.length > IMPORT_ENTRIES_PAGE ? entries.at(-1)!.id : null }
}

export const rejectedImportCount = async (db: D1Database, id: number) =>
  (await rejectedImportCountStatement(db, id).first<{ n: number }>())?.n ?? 0

type RejectedRow = Omit<RejectedImportEntry, 'reason' | 'redacted'> & { reason: string | null; redacted: number }

export async function rejectedImportEntries(db: D1Database, id: number, options: { after?: number | null } = {}) {
  const { results } = await rejectedImportEntriesStatement(db, id, options).all<RejectedRow>()
  const page = results.slice(0, IMPORT_ENTRIES_PAGE)
  const entries: RejectedImportEntry[] = page.map(row => ({
    ...row,
    reason: retireReason(row.reason),
    redacted: Boolean(row.redacted),
  }))
  return { entries, next: results.length > IMPORT_ENTRIES_PAGE ? entries.at(-1)!.id : null }
}

/** Rejects an imported live record by retiring its number with a reason and optional note. */
export async function refuseImportEntry(
  db: D1Database,
  importId: number,
  entryId: number,
  baseRev: number,
  who: Who,
  reason: RetireReason,
  note: string | null,
): Promise<RetireResult> {
  const entry = await getEntryRow(db, entryId)
  if (!entry || entry.import_id !== importId) return 'missing'
  return removeEntry(db, entryId, baseRev, who, reason, note)
}

/** Restores a previously rejected imported record back into its import batch. */
export async function restoreImportEntry(
  db: D1Database,
  importId: number,
  entryId: number,
  who: Who,
  expected?: number | null,
): Promise<RemoveResult> {
  const entry = await getEntryRow(db, entryId)
  if (!entry || entry.import_id !== importId) return 'missing'
  return putBackEntry(db, entryId, who, expected)
}

/** Marks an imported live entry as reviewed or awaiting review, updating browse tags and import counts atomically. */
export async function setEntryReviewed(
  db: D1Database,
  entryId: number,
  reviewed: boolean,
  who: Who,
  expectedImportId?: number,
): Promise<ReviewResult> {
  for (let attempt = 0; ; attempt++) {
    const mark = await revisionMark(db, entryId)
    const entry = await getEntryRow(db, entryId)
    if (!entry || entry.hidden_at) return { ok: false, code: 'missing' }
    if (entry.merged_into) return { ok: false, code: 'merged' }
    if (entry.import_id === null) return { ok: false, code: 'notImported' }
    if (expectedImportId !== undefined && entry.import_id !== expectedImportId) return { ok: false, code: 'missing' }
    if (Boolean(entry.reviewed_at) === reviewed) return { ok: true, importId: entry.import_id }
    const at = reviewed ? new Date().toISOString() : null
    const by = reviewed ? who.actor : null
    const clearPostpone = reviewed ? ', postponed_at = NULL, postponed_by = NULL, postponed_reason = NULL, postponed_note = NULL' : ''
    const nextEntry = reviewed
      ? { ...entry, reviewed_at: at, reviewed_by: by, postponed_at: null, postponed_by: null, postponed_reason: null, postponed_note: null }
      : { ...entry, reviewed_at: at, reviewed_by: by }
    const index = await reindex(db, entryId, nextEntry, await claimRows(db, entryId), await sightingRows(db, entryId))
    try {
      await db.batch([
        checkMark(db, entryId, mark, who),
        db.prepare(`UPDATE entries SET reviewed_at = ?, reviewed_by = ?${clearPostpone}, review_rev = review_rev + 1 WHERE id = ? AND import_id = ? AND merged_into IS NULL AND hidden_at IS NULL AND reviewed_at IS ${reviewed ? 'NULL' : 'NOT NULL'}`)
          .bind(at, by, entryId, entry.import_id),
        checkChanged(db, entryId, who),
        ...index,
        adjustImportCounts(db, entry.import_id, 0, reviewed ? -1 : 1, reviewed && entry.postponed_at ? -1 : 0),
      ])
      return { ok: true, importId: entry.import_id }
    } catch (error) {
      const latest = await getEntryRow(db, entryId)
      if (!latest || latest.hidden_at) return { ok: false, code: 'missing' }
      if (latest.merged_into) return { ok: false, code: 'merged' }
      if (latest.import_id === null) return { ok: false, code: 'notImported' }
      if (expectedImportId !== undefined && latest.import_id !== expectedImportId) return { ok: false, code: 'missing' }
      if (Boolean(latest.reviewed_at) === reviewed) return { ok: true, importId: latest.import_id }
      if (attempt < 4) continue
      throw error
    }
  }
}

/** Marks up to one page of imported entries as reviewed, ignoring ids that do not belong to the batch. */
export async function batchSetEntriesReviewed(
  db: D1Database,
  importId: number,
  entryIds: readonly number[],
  who: Who,
): Promise<{ reviewed: number; skipped: number }> {
  const unique = [...new Set(entryIds.filter(id => Number.isInteger(id) && id > 0))].slice(0, IMPORT_ENTRIES_PAGE)
  let reviewed = 0
  let skipped = 0
  for (const entryId of unique) {
    const result = await setEntryReviewed(db, entryId, true, who, importId)
    if (result.ok) reviewed++
    else skipped++
  }
  return { reviewed, skipped }
}

/** Postpones an unreviewed imported entry with a reason/note, or returns it to awaiting review. */
export async function setEntryPostponed(
  db: D1Database,
  entryId: number,
  postponed: boolean,
  who: Who,
  expectedImportId?: number,
  reason: PostponeReason | null = null,
  note: string | null = null,
): Promise<PostponeResult> {
  const cleanNote = note ? note.normalize('NFC').trim().slice(0, 500) || null : null
  if (postponed && (!reason || (reason === 'other' && !cleanNote))) return { ok: false, code: 'reason' }
  for (let attempt = 0; ; attempt++) {
    const mark = await revisionMark(db, entryId)
    const entry = await getEntryRow(db, entryId)
    if (!entry || entry.hidden_at) return { ok: false, code: 'missing' }
    if (entry.merged_into) return { ok: false, code: 'merged' }
    if (entry.import_id === null) return { ok: false, code: 'notImported' }
    if (expectedImportId !== undefined && entry.import_id !== expectedImportId) return { ok: false, code: 'missing' }
    if (entry.reviewed_at !== null) return { ok: false, code: 'reviewed' }
    if (!postponed && !entry.postponed_at) return { ok: true, importId: entry.import_id }
    const at = postponed ? new Date().toISOString() : null
    const by = postponed ? who.actor : null
    const nextReason = postponed ? reason : null
    const nextNote = postponed ? cleanNote : null
    const postponedDelta = postponed ? (entry.postponed_at ? 0 : 1) : -1
    try {
      await db.batch([
        checkMark(db, entryId, mark, who),
        db.prepare(`UPDATE entries SET postponed_at = ?, postponed_by = ?, postponed_reason = ?, postponed_note = ?, review_rev = review_rev + 1 WHERE id = ? AND import_id = ? AND merged_into IS NULL AND hidden_at IS NULL AND reviewed_at IS NULL`)
          .bind(at, by, nextReason, nextNote, entryId, entry.import_id),
        checkChanged(db, entryId, who),
        ...(postponedDelta !== 0 ? [adjustImportCounts(db, entry.import_id, 0, 0, postponedDelta)] : []),
      ])
      return { ok: true, importId: entry.import_id }
    } catch (error) {
      const latest = await getEntryRow(db, entryId)
      if (!latest || latest.hidden_at) return { ok: false, code: 'missing' }
      if (latest.merged_into) return { ok: false, code: 'merged' }
      if (latest.import_id === null) return { ok: false, code: 'notImported' }
      if (expectedImportId !== undefined && latest.import_id !== expectedImportId) return { ok: false, code: 'missing' }
      if (latest.reviewed_at !== null) return { ok: false, code: 'reviewed' }
      if (!postponed && !latest.postponed_at) return { ok: true, importId: latest.import_id }
      if (attempt < 4) continue
      throw error
    }
  }
}
