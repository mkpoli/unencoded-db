import { WS2024_ACTIVE } from '../src/lib/ext-k'
import { extKTagsSql } from '../src/lib/server/ext-k-tags'
import { importD1 } from './d1'

// Relist `u:planned:ext-k` against the committed WS2024 snapshot. The release runs it after the Worker
// switch, so an edit the previous Worker saved after the migration cannot leave a planned record unlisted.
const [where] = process.argv.slice(2)
if (where !== '--local' && where !== '--remote') throw new Error('usage: bun scripts/sweep-ext-k.ts --local|--remote')
importD1(where, extKTagsSql(WS2024_ACTIVE))
console.log(`Relisted Extension K candidates against the WS2024 snapshot fetched ${WS2024_ACTIVE.fetched}.`)
