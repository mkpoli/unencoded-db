import type { FtsDocument } from '../src/lib/server/entries'

export type HeldDocument = FtsDocument & { id: number }

const COLUMNS = ['description', 'claims', 'sources', 'mentions', 'comments'] as const
const literal = (text: string) => `CAST(X'${Buffer.from(text).toString('hex')}' AS TEXT)`

/** The statements that bring `entry_fts` from `held` to `wanted`. A record whose text is unchanged gets none: D1 bills every row written. */
export function ftsUpdates(wanted: ReadonlyMap<number, FtsDocument>, held: readonly HeldDocument[]) {
  const have = new Map(held.map(row => [row.id, row]))
  const statements: string[] = []
  // Judged again as it runs, so a record created since the read keeps its row.
  if (held.some(row => !wanted.has(row.id)))
    statements.push('DELETE FROM entry_fts WHERE rowid NOT IN (SELECT id FROM entries WHERE merged_into IS NULL AND hidden_at IS NULL);')
  let written = 0
  for (const [id, doc] of wanted) {
    const row = have.get(id)
    if (row && COLUMNS.every(column => (row[column] ?? '') === doc[column])) continue
    written++
    // Taken away first even when none was read: an edit made meanwhile may have filed one, and the insert would then fail.
    // One piece, so the record is never left without its row between two requests.
    statements.push(`DELETE FROM entry_fts WHERE rowid = ${id};\nINSERT INTO entry_fts(rowid, ${COLUMNS.join(', ')}) VALUES(${id}, ${COLUMNS.map(column => literal(doc[column])).join(', ')});`)
  }
  return { statements, written }
}
