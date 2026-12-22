import { deriveShapeCodesForIds } from '../src/lib/server/shape-codes'
import { executeD1, importD1 } from './d1'

// Populate or reconcile `entry_shape_codes` for every live record from its IDS claims.
const [where] = process.argv.slice(2)
if (where !== '--local' && where !== '--remote') throw new Error('usage: bun scripts/sweep-shape-codes.ts --local|--remote')
const read = <Row>(query: string) => JSON.parse(executeD1(where, '--json', '--command', query))[0].results as Row[]
const literal = (text: string) => `CAST(X'${Buffer.from(text).toString('hex')}' AS TEXT)`
const LIVE = "FROM claims c JOIN entries e ON e.id = c.entry_id WHERE c.kind = 'ids' AND e.merged_into IS NULL AND e.hidden_at IS NULL"
const CHANGED = 'SELECT COALESCE(MAX(id), 0) FROM revisions WHERE entry_id ='

const held = read<{ entry_id: number; method: string; code: string; change: number }>(
  `SELECT entry_id, method, code, (${CHANGED} entry_shape_codes.entry_id) AS change FROM entry_shape_codes`,
)
const described = read<{ entry_id: number; value: string }>(`SELECT c.entry_id, c.value ${LIVE} ORDER BY c.entry_id, c.position`)

const idsByEntry = new Map<number, string[]>()
for (const row of described) {
  const list = idsByEntry.get(row.entry_id) ?? []
  list.push(row.value)
  idsByEntry.set(row.entry_id, list)
}

const key = (entry: number, method: string, code: string) => `${entry}\t${method}\t${code}`
const have = new Set(held.map(row => key(row.entry_id, row.method, row.code)))
const want = new Set<string>()
const updates: string[] = []

for (const [entryId, idsList] of idsByEntry) {
  for (const { method, code } of deriveShapeCodesForIds(idsList)) {
    const k = key(entryId, method, code)
    want.add(k)
    if (!have.has(k)) {
      updates.push(
        `INSERT OR IGNORE INTO entry_shape_codes(entry_id, method, code) SELECT ${entryId}, ${literal(method)}, ${literal(code)} WHERE EXISTS (SELECT 1 FROM entries WHERE id = ${entryId} AND merged_into IS NULL AND hidden_at IS NULL);`,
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

if (updates.length) importD1(where, updates.join('\n'))
console.log(`${idsByEntry.size} entries checked, ${filed} shape codes filed, ${updates.length - filed} taken away.`)
