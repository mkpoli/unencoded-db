// Apply after D1 migrations to recompute `sightings.page_order` and `sightings.char_order` with the full parser.
import { executeD1, importD1 } from './d1'
import { charOrderOf, pageOrderOf } from '../src/lib/book-order'

const [where, ...extra] = process.argv.slice(2)
if (!['--local', '--remote'].includes(where) || extra.length)
  throw new Error('usage: bun scripts/sweep-book-order.ts --local|--remote')

const sql = `SELECT s.id, s.page, s.page_order, s.char_order, x.image_w, x.image_h, x.box
  FROM sightings s
  LEFT JOIN sighting_media x ON x.sighting_id = s.id AND x.position = 0
  ORDER BY s.id`

type Row = {
  id: number
  page: string | null
  page_order: number
  char_order: number
  image_w: number | null
  image_h: number | null
  box: string | null
}

const rows = JSON.parse(executeD1(where, '--json', '--command', sql))[0].results as Row[]
const updates: string[] = []
for (const row of rows) {
  const nextPage = pageOrderOf(row.page)
  const nextChar = row.image_w && row.image_h && row.box
    ? charOrderOf([{ image_w: row.image_w, image_h: row.image_h, box: row.box }])
    : charOrderOf([])
  if (nextPage !== row.page_order || nextChar !== row.char_order) {
    updates.push(`UPDATE sightings SET page_order = ${nextPage}, char_order = ${nextChar} WHERE id = ${row.id};`)
  }
}

if (updates.length) importD1(where, updates.join('\n'))
console.log(`${rows.length} sightings checked, ${updates.length} book-order keys updated.`)
