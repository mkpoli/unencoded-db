// Reads the sightings an import has added to a local copy of the database against their pictures, quotations and
// source, as the tools at /mcp read what an agent sends. Run the import's SQL on a copy first, then:
//   bun scripts/check-entries.ts --copy copy.sqlite --after 10256 [--media folder]
// Pictures come from the folder, named by their key, or from the site. Exits with 1 when an entry would be refused or a
// sighting was passed over; a picture that cannot be read is a warning.
import { Database } from 'bun:sqlite'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { recordCode } from '../src/lib/code'
import { getEntry } from '../src/lib/server/entries'
import { checkInk, checkQuotes, checkReadings, checkRepeats, type MarkedPicture } from '../src/lib/server/entry-check'
import { d1Over } from '../src/lib/server/testdb'

const { values } = parseArgs({ options: { copy: { type: 'string' }, after: { type: 'string' }, media: { type: 'string' }, site: { type: 'string', default: 'https://rare.glyphatlas.org' } } })
const after = Number(values.after)
if (!values.copy || !Number.isInteger(after)) throw new Error('usage: bun scripts/check-entries.ts --copy copy.sqlite --after SIGHTING_ID [--media folder]')

const raw = new Database(values.copy, { readonly: true }), db = d1Over(raw)
async function bytesOf(key: string) {
  const file = values.media && join(values.media, key)
  if (file && existsSync(file)) return new Uint8Array(readFileSync(file))
  const response = await fetch(`${values.site}/media/v2/${key}`)
  return response.ok ? new Uint8Array(await response.arrayBuffer()) : null
}

const added = raw.query('SELECT id, entry_id FROM sightings WHERE id > ? AND hidden_at IS NULL ORDER BY entry_id, id').all(after) as { id: number; entry_id: number }[]
const counts = new Map<number, number>()
for (const { entry_id } of added) counts.set(entry_id, (counts.get(entry_id) ?? 0) + 1)
// Readings are compared only with sources that count a record, and SQL does not count them.
const uncounted = raw.query('SELECT COUNT(DISTINCT x.id) AS n FROM sightings s JOIN sources x ON x.id = s.source_id WHERE s.id > ? AND s.hidden_at IS NULL AND x.records = 0').get(after) as { n: number }
if (uncounted.n) console.log(`warning\tsources.records is 0 for ${uncounted.n} cited sources, whose readings are not compared. Count them on the copy first.`)
let read = 0, unchecked = 0, refused = 0, warned = 0
for (const [id, count] of counts) {
  const found = await getEntry(db, id)
  const tell = (kind: 'REFUSED' | 'UNCHECKED' | 'warning', message: string, sighting?: number) => console.log(`${kind}\t${recordCode(id)}${sighting ? `\tsighting ${sighting}` : ''}\t${message}`)
  if (!found || found.entry.hidden_at || found.entry.merged_into) { unchecked += count; tell('UNCHECKED', `The record is hidden, merged or missing, and ${count} of its sightings are new.`); continue }
  const fresh = found.sightings.filter(sighting => sighting.id > after && !sighting.hidden_at)
  const said = { refused: 0, warned: 0 }, ids = new Set(fresh.map(sighting => sighting.id))
  read += fresh.length
  const beyond = count - fresh.length
  if (beyond) { unchecked += beyond; tell('UNCHECKED', `${beyond} of its new sightings are beyond the first the record is read with.`) }
  for (const sighting of fresh) {
    const pictures = sighting.media.map((picture): MarkedPicture => ({ key: picture.image_key, type: picture.image_type, width: picture.image_w, height: picture.image_h, box: picture.box, bytes: () => bytesOf(picture.image_key) }))
    for (const found of [await checkRepeats(db, [pictures], id, { id: sighting.id, kept: [] }), await checkInk(pictures)]) {
      for (const message of found.refused) { said.refused++; tell('REFUSED', message, sighting.id) }
      for (const message of found.warnings) { said.warned++; tell('warning', message, sighting.id) }
    }
  }
  const visible = found.sightings.filter(sighting => !sighting.hidden_at)
  for (const message of [...checkQuotes(found.claims, fresh), ...await checkReadings(db, found.claims.filter(claim => !claim.sightings.length || claim.sightings.some(sighting => ids.has(sighting))), new Map(visible.map(sighting => [sighting.id, sighting.title])), id)]) { said.warned++; tell('warning', message) }
  refused += Number(said.refused > 0)
  warned += Number(!said.refused && said.warned > 0)
}
console.log(`${read} sightings read. Records with an entry to refuse: ${refused}. Records with warnings only: ${warned}.${unchecked ? ` Sightings not checked: ${unchecked}.` : ''}`)
process.exit(refused || unchecked ? 1 : 0)
