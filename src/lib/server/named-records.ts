// The records a pause names, as the person paused sees them.
import type { Hold, NamedRecord } from '$lib/hold'
import { lacksSource } from './restore'

/** How each record a pause names stands, for the person paused. */
export async function namedRecords(db: D1Database, hold: Hold): Promise<NamedRecord[]> {
  if (!hold.records.length) return []
  const { results } = await db.prepare(`SELECT id, hidden_at, removed_by, merged_into, EXISTS (SELECT 1 FROM reports WHERE entry_id = entries.id AND put_back = 1 AND resolved_at IS NULL) AS proposed FROM entries WHERE id IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify(hold.records)).all<{ id: number; hidden_at: string | null; removed_by: string | null; merged_into: number | null; proposed: number }>()
  const rows = new Map(results.map(row => [row.id, row]))
  return Promise.all(hold.records.map(async (id): Promise<NamedRecord> => {
    const row = rows.get(id)
    if (hold.kind === 'stop' || !row || row.merged_into) return { id, state: 'closed' }
    if (hold.sourced.includes(id)) return { id, state: 'sourced' }
    if (!row.hidden_at) return { id, state: 'open' }
    if (row.proposed) return { id, state: 'proposed' }
    return { id, state: await lacksSource(db, row) === null ? 'closed' : 'open' }
  }))
}
