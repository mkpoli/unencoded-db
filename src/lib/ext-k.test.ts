import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { newClaim } from './claims'
import { activeSerial, activeSnapshotOf, activeWs2024Codes, plannedForExtK, serialRuns, WS2024_ACTIVE, type ActiveSnapshot } from './ext-k'
import { parseWs2024Tsv } from './irg-ws-candidates'
import { extKTagsSql, EXT_K_TAG } from './server/ext-k-tags'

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
