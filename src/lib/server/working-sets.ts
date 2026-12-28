// The descriptions of the characters in the IRG working sets, which the forms list beside records.
import { cleanIds } from '$lib/ids'
import { parseWs2024Tsv, parseWsArchiveTsv } from '$lib/irg-ws-candidates'

const SETS = [
  { file: '/irg-ws2024.tsv', parse: parseWs2024Tsv },
  { file: '/irg-ws-archive.tsv', parse: parseWsArchiveTsv },
]
// Read once in an isolate. Requests share the finished lists and never each other's reads.
const keptOf = new WeakMap<Fetcher, Map<string, Set<string>>>()

/** Whether a character of an IRG working set has this description, as `cleanIds` writes it. Throws when a set cannot be read. */
export async function inWorkingSet(ids: string, assets: Fetcher | undefined, origin: string) {
  if (!assets || !ids) return false
  let kept = keptOf.get(assets)
  if (!kept) keptOf.set(assets, kept = new Map())
  for (const { file, parse } of SETS) {
    let listed = kept.get(file)
    if (!listed) {
      const response = await assets.fetch(new URL(file, origin))
      if (!response.ok) throw new Error(`${file} could not be read: ${response.status}`)
      kept.set(file, listed = new Set(parse(await response.text()).map(entry => cleanIds(entry.ids))))
    }
    if (listed.has(ids)) return true
  }
  return false
}
