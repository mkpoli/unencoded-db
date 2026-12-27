import type { Claim } from '../src/lib/claims'
import { statusClaim } from '../src/lib/status'
import { executeD1, importD1 } from './d1'

// Bring every record's `status_of` to the related value that decides its status now: filled for records
// saved before the column was kept, and set again where a record changed while an older Worker wrote it.
const [where] = process.argv.slice(2)
if (where !== '--local' && where !== '--remote') throw new Error('usage: bun scripts/sweep-status-of.ts --local|--remote')
const read = <Row>(query: string) => JSON.parse(executeD1(where, '--json', '--command', query))[0].results as Row[]
const COMPARED = "('unifiable', 'homograph', 'variant')"
const CHANGED = 'SELECT COALESCE(MAX(id), 0) FROM revisions WHERE entry_id ='
type Row = { entry_id: number; status: string; status_of: string | null; change: number; value: string; data: string | null }
const rows = read<Row>(`SELECT e.id AS entry_id, e.status, e.status_of, (${CHANGED} e.id) AS change, c.value, c.data
  FROM entries e JOIN claims c ON c.entry_id = e.id AND c.kind = 'relation'
  WHERE e.status IN ${COMPARED} ORDER BY e.id, c.position`)
const records = new Map<number, { row: Row; claims: Claim[] }>()
for (const row of rows) {
  const record = records.get(row.entry_id) ?? records.set(row.entry_id, { row, claims: [] }).get(row.entry_id)!
  record.claims.push({ key: '', kind: 'relation', value: row.value, data: row.data ? JSON.parse(row.data) : null, sightings: [], under: [] } as Claim)
}
const literal = (text: string | null) => text === null ? 'NULL' : `CAST(X'${Buffer.from(text).toString('hex')}' AS TEXT)`
const updates: string[] = []
for (const [id, { row, claims }] of records) {
  const decided = statusClaim(claims)
  // Written only while the stored status agrees with the claims read and no change has come since.
  if (decided?.status !== row.status || decided.of === row.status_of) continue
  updates.push(`UPDATE entries SET status_of = ${literal(decided.of)} WHERE id = ${id} AND status = ${literal(row.status)} AND (${CHANGED} ${id}) = ${row.change};`)
}
const set = updates.length
updates.push(`UPDATE entries SET status_of = NULL WHERE status_of IS NOT NULL AND (status IS NULL OR status NOT IN ${COMPARED});`)
importD1(where, updates.join('\n'))
console.log(`${records.size} compared records checked, ${set} targets set.`)
