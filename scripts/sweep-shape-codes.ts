import { resolveShapeCodeIndex } from '../src/lib/server/shape-codes'
import { isShapeMethod, normalizeShapeInput, type DerivedShapeCode } from '../src/lib/shape-codes'
import { executeD1, importD1 } from './d1'

const literal = (text: string) => `CAST(X'${Buffer.from(text).toString('hex')}' AS TEXT)`
const LIVE_IDS = "FROM claims c JOIN entries e ON e.id = c.entry_id WHERE c.kind = 'ids' AND e.merged_into IS NULL AND e.hidden_at IS NULL"
const LIVE_OVERRIDES = "FROM claims c JOIN entries e ON e.id = c.entry_id WHERE c.kind = 'shape_code' AND e.merged_into IS NULL AND e.hidden_at IS NULL"
const CHANGED = 'SELECT COALESCE(MAX(id), 0) FROM revisions WHERE entry_id ='

type HeldCode = { entry_id: number; method: string; code: string; change: number }
type Description = { entry_id: number; value: string; change: number }
type OverrideRow = { entry_id: number; value: string; data: string | null; change: number }

/** Prepare reconciliation against revision snapshots; neither read nor write requires a remote database. */
export function shapeCodeUpdates(held: readonly HeldCode[], described: readonly Description[], overrideRows: readonly OverrideRow[] = []) {
  const byEntry = new Map<number, { ids: string[]; overrides: DerivedShapeCode[]; change: number }>()
  for (const row of described) {
    const entry = byEntry.get(row.entry_id) ?? { ids: [], overrides: [], change: row.change }
    entry.ids.push(row.value)
    byEntry.set(row.entry_id, entry)
  }
  for (const row of overrideRows) {
    if (!row.data) continue
    try {
      const parsed = JSON.parse(row.data) as { method?: unknown }
      if (typeof parsed.method !== 'string' || !isShapeMethod(parsed.method)) continue
      const code = normalizeShapeInput(parsed.method, row.value)
      if (!code) continue
      const entry = byEntry.get(row.entry_id) ?? { ids: [], overrides: [], change: row.change }
      entry.overrides.push({ method: parsed.method, code })
      byEntry.set(row.entry_id, entry)
    } catch { /* ignore malformed override */ }
  }

  const key = (entry: number, method: string, code: string) => `${entry}\t${method}\t${code}`
  const have = new Set(held.map(row => key(row.entry_id, row.method, row.code)))
  const want = new Set<string>()
  const updates: string[] = []

  for (const [entryId, entry] of byEntry) {
    for (const { method, code } of resolveShapeCodeIndex(entry.ids, entry.overrides)) {
      const k = key(entryId, method, code)
      want.add(k)
      if (!have.has(k)) {
        updates.push(
          `INSERT OR IGNORE INTO entry_shape_codes(entry_id, method, code) SELECT ${entryId}, ${literal(method)}, ${literal(code)} WHERE EXISTS (SELECT 1 FROM entries WHERE id = ${entryId} AND merged_into IS NULL AND hidden_at IS NULL) AND (${CHANGED} ${entryId}) = ${entry.change};`,
        )
      }
    }
  }

  const filed = updates.length
  for (const row of held) {
    if (!want.has(key(row.entry_id, row.method, row.code))) {
      updates.push(
        `DELETE FROM entry_shape_codes WHERE entry_id = ${row.entry_id} AND method = ${literal(row.method)} AND code = ${literal(row.code)} AND (${CHANGED} ${row.entry_id}) = ${row.change};`,
      )
    }
  }
  return { updates, filed, entries: byEntry.size }
}

// Populate or reconcile the derived index for live records, without changing catalogue claims.
if (import.meta.main) {
  const [where] = process.argv.slice(2)
  if (where !== '--local' && where !== '--remote') throw new Error('usage: bun scripts/sweep-shape-codes.ts --local|--remote')
  const read = <Row>(query: string) => JSON.parse(executeD1(where, '--json', '--command', query))[0].results as Row[]
  const held = read<HeldCode>(`SELECT entry_id, method, code, (${CHANGED} entry_shape_codes.entry_id) AS change FROM entry_shape_codes`)
  const described = read<Description>(`SELECT c.entry_id, c.value, (${CHANGED} c.entry_id) AS change ${LIVE_IDS} ORDER BY c.entry_id, c.position`)
  const overrides = read<OverrideRow>(`SELECT c.entry_id, c.value, c.data, (${CHANGED} c.entry_id) AS change ${LIVE_OVERRIDES} ORDER BY c.entry_id, c.position`)
  const { updates, filed, entries } = shapeCodeUpdates(held, described, overrides)
  if (updates.length) importD1(where, updates.join('\n'))
  console.log(`${entries} entries checked, ${filed} shape codes filed, ${updates.length - filed} taken away.`)
}
