// Writes src/lib/data/ws2024-active.json, the active WS2024 serials that the planned Extension K
// classification reads, from the dated snapshot static/irg-ws2024.tsv. With `--migration <name>` it also
// writes migrations/<name>.sql, which relists stored records against the new snapshot.
//
//   bun scripts/build-ws2024-active.ts [--migration 0099_ext_k_planned_refresh]
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { activeSnapshotOf } from '../src/lib/ext-k'
import { parseWs2024Tsv } from '../src/lib/irg-ws-candidates'
import { extKTagsSql } from '../src/lib/server/ext-k-tags'

const tsv = readFileSync(join(import.meta.dir, '../static/irg-ws2024.tsv'), 'utf8')
const fetched = /fetched (\d{4}-\d{2}-\d{2})/.exec(tsv.split('\n', 1)[0])?.[1]
if (!fetched) throw new Error('static/irg-ws2024.tsv has no fetch date in its header')
const snapshot = activeSnapshotOf(parseWs2024Tsv(tsv), fetched)

const flag = process.argv.indexOf('--migration')
if (flag >= 0) {
  const name = process.argv[flag + 1]
  if (!name || !/^\d{4}_[a-z0-9_]+$/.test(name)) throw new Error('--migration takes a name such as 0099_ext_k_planned_refresh')
  // A migration already applied is skipped by name, so a refreshed snapshot always ships as a new file.
  writeFileSync(join(import.meta.dir, `../migrations/${name}.sql`), extKTagsSql(snapshot), { flag: 'wx' })
  console.log(`Wrote migrations/${name}.sql`)
}

writeFileSync(join(import.meta.dir, '../src/lib/data/ws2024-active.json'), `${JSON.stringify(snapshot)}\n`)
console.log(`Wrote ${snapshot.ranges.length} active WS2024 serial runs (fetched ${fetched})`)
