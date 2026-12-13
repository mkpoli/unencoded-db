import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { newClaim } from './claims'
import { activeSerial, activeSnapshotOf, activeWs2024Codes, plannedForExtK, serialRuns, WS2024_ACTIVE, type ActiveSnapshot } from './ext-k'
import { parseWs2024Tsv } from './irg-ws-candidates'
import { extKTagsSql, EXT_K_TAG } from './server/ext-k-tags'
import { openTestDb } from './server/testdb'

const root = join(import.meta.dir, '../..')
const ws = (code: string) => newClaim('encoding', code, { charset: 'irg-ws' })
const snapshot: ActiveSnapshot = { fetched: '2026-01-01', ranges: [[1, 35], [37, 78], [80, 81]] }

test('serialRuns collapses serials into inclusive runs', () => {
  expect(serialRuns([5, 1, 2, 3, 7, 8, 10, 2])).toEqual([[1, 3], [5, 5], [7, 8], [10, 10]])
  expect(serialRuns([])).toEqual([])
})

test('activeSerial finds serials inside the runs only', () => {
  expect([1, 35, 36, 37, 78, 79, 80, 81, 82, 0].map(serial => activeSerial(serial, snapshot))).toEqual([true, true, false, true, true, false, true, true, false, false])
})

test('only active WS2024 serials count toward Extension K', () => {
  const claims = [
    ws('WS2024-00001'),
    ws(' WS2024-00037 '),
    ws('WS2024-00036'), // postponed
    ws('WS2024-00079'), // withdrawn
    ws('WS2024-00082'), // unified
    ws('WS2021-00001'),
    ws('WS2024-1'),
    newClaim('encoding', 'WS2024-00002', { charset: 'mj' }),
  ]
  expect(activeWs2024Codes(claims, snapshot)).toEqual(['WS2024-00001', 'WS2024-00037'])
  expect(plannedForExtK(null, claims, snapshot)).toBe(true)
  expect(plannedForExtK(null, [ws('WS2024-00036')], snapshot)).toBe(false)
  expect(plannedForExtK(null, [], snapshot)).toBe(false)
  // A record that names an encoded character is classed by that character's block instead.
  for (const status of ['encoded', 'unifiable', 'homograph', 'variant'] as const) expect(plannedForExtK(status, claims, snapshot)).toBe(false)
})

test('the backfill SQL reads padded codes as the runtime does', () => {
  const { raw } = openTestDb()
  raw.exec("INSERT INTO people(id, name, created_at) VALUES ('p', 'Person', '2026')")
  const values = ['WS2024-00001', '\tWS2024-00001\n', '\u3000WS2024-00037\u00a0', ' WS2024-00036 ', 'WS2024-00001x']
  values.forEach((value, index) => {
    raw.exec(`INSERT INTO entries(id, created_by, created_at, updated_at) VALUES (${index + 1}, 'p', '2026', '2026')`)
    raw.prepare('INSERT INTO claims(entry_id, position, key, kind, value, data) VALUES (?, 0, ?, ?, ?, ?)').run(index + 1, `k${index}aaaaaa`, 'encoding', value, '{"charset":"irg-ws"}')
  })
  raw.exec(extKTagsSql(snapshot))
  const tagged = (raw.query(`SELECT entry_id FROM entry_tags WHERE tag = '${EXT_K_TAG}' ORDER BY entry_id`).all() as { entry_id: number }[]).map(row => row.entry_id)
  expect(tagged).toEqual(values.flatMap((value, index) => plannedForExtK(null, [ws(value)], snapshot) ? [index + 1] : []))
  expect(tagged).toEqual([1, 2, 3])
})

test('the committed active snapshot matches static/irg-ws2024.tsv', () => {
  const tsv = readFileSync(join(root, 'static/irg-ws2024.tsv'), 'utf8')
  const entries = parseWs2024Tsv(tsv)
  const fetched = /fetched (\d{4}-\d{2}-\d{2})/.exec(tsv)![1]
  expect(WS2024_ACTIVE).toEqual(activeSnapshotOf(entries, fetched))
  for (const entry of entries) expect(activeSerial(Number(entry.serial))).toBe(entry.status === 'active')
})

test('the latest Extension K migration relists records against the committed snapshot', () => {
  const dir = join(root, 'migrations')
  const latest = readdirSync(dir).filter(name => name.endsWith('.sql')).sort().filter(name => readFileSync(join(dir, name), 'utf8').includes(`DELETE FROM entry_tags WHERE tag = '${EXT_K_TAG}'`)).at(-1)
  expect(latest).toBeDefined()
  expect(readFileSync(join(dir, latest!), 'utf8')).toBe(extKTagsSql(WS2024_ACTIVE))
})
