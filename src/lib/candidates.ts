// Likely duplicates of a description being typed, from the encoded characters (indexed here the first time
// a query asks, once per page), IRG working sets (`/irg-ws2024.tsv` + `/irg-ws-archive.tsv`), and records (`/api/candidates`).
import { describedTable } from './encoded'
import { buildIndex, keepBest, lookup, TIER_MAX, TIERS, type Index } from './encoded-index'
import { buildWsIndex, lookupWs, rankWsHits, ws2024Table, wsArchiveTable, type IrgWsEntry, type WsIndex } from './irg-ws-candidates'
import { splitIds } from './ids'
import { retrying } from './retrying'
import { tierRecords as tiered, type RecordCandidate } from './record-tiers'
import { expandedLeaves, looseLeaves, type Data, type Tier } from './similar'

export { TIER_MAX, TIERS, type IrgWsEntry, type RecordCandidate }
export type Found =
  | { source: 'record'; tier: Tier; score: number; record: RecordCandidate }
  | { source: 'encoded'; tier: Tier; score: number; char: string; ids: string }
  | { source: 'irg-ws'; tier: Tier; score: number; entry: IrgWsEntry }

const index = retrying<Index>(() => describedTable().then(buildIndex))
/** The encoded characters whose descriptions are the same, probable or similar. A failed table load is tried again by the next query. */
export async function encodedCandidates(ids: string): Promise<Found[]> {
  return lookup(await index(), ids).map(hit => ({ source: 'encoded', ...hit }))
}

// Without the table a record is still tiered by its own text, radicals and groups.
const without: Data = { described: new Map() }
const table = (): Promise<Data> => describedTable().catch(() => without)

const ws2024Index = retrying<WsIndex>(async () => {
  const [entries, data] = await Promise.all([ws2024Table(), describedTable()])
  return buildWsIndex(entries, data)
})
const wsArchiveIndex = retrying<WsIndex>(async () => {
  const [entries, data] = await Promise.all([wsArchiveTable(), describedTable()])
  return buildWsIndex(entries, data)
})
/** IRG Working Set candidates (WS2024 + archived unified/withdrawn WS2017/WS2021) matching the typed IDS or parts. */
export async function irgWsCandidates(ids: string): Promise<Found[]> {
  const [live, archive, data] = await Promise.all([
    ws2024Index(),
    wsArchiveIndex().catch(() => null),
    describedTable(),
  ])
  const hits = [
    ...lookupWs(live, ids, data),
    ...(archive ? lookupWs(archive, ids, data) : []),
  ]
  return rankWsHits(hits).map(hit => ({ source: 'irg-ws', ...hit }))
}

/** The records the server named, tiered by all their descriptions; without the table, by their text, radicals and groups. */
export async function tierRecords(ids: string, records: readonly RecordCandidate[]): Promise<Found[]> {
  return tiered(ids, records, await table())
}

/** The parts of a description, or of a text that is not one yet, once expanded, for the server to read the records that hold them; none without the table. */
export async function expandedParts(ids: string) {
  const data = await table(), leaves = expandedLeaves(ids, data)
  return leaves.length || data === without ? leaves : looseLeaves(ids, data)
}
