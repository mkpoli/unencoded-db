// The descriptions of the characters in the IRG working sets, which the forms list beside records.
const FILES = ['/irg-ws2024.tsv', '/irg-ws-archive.tsv']
// Read once in an isolate. Requests share the text and never each other's reads.
const kept = new Map<string, string>()

/** Whether a character of an IRG working set has this description. Throws when a set cannot be read. */
export async function inWorkingSet(ids: string, assets: Fetcher | undefined, origin: string) {
  if (!assets || !ids) return false
  for (const file of FILES) {
    let text = kept.get(file)
    if (text === undefined) {
      const response = await assets.fetch(new URL(file, origin))
      if (!response.ok) throw new Error(`${file} could not be read: ${response.status}`)
      kept.set(file, text = await response.text())
    }
    // A field of its own: no other field of these tables holds a description.
    if (text.includes(`\t${ids}\t`)) return true
  }
  return false
}
