import { recordCode } from '$lib/code'
import type { Claim } from '$lib/claims'
import { quotesAnother, READINGS_MIN, strangeLetters } from '$lib/entry-check'
import { boxesOf, type Box } from '$lib/picture'
import { quotations } from '$lib/quotations'
import { around, boxFaults, READ_SIDE, type BoxFault } from '$lib/server/box-check'
import type { ImageType } from '$lib/server/image'
import { grayRegion } from '$lib/server/pixels'

// What an agent's entry is read against before it is stored. `refused` holds what is surely wrong; `warnings` go
// back with the answer of a stored entry, for the agent to look at the picture again.
export type Findings = { refused: string[]; warnings: string[] }

/** A picture an entry marks, with a way to its bytes. `key` names the content. */
export type MarkedPicture = { key: string; type: string; width: number; height: number; box: string | null; bytes: () => Promise<Uint8Array | null> }

/** The largest picture read: decoding holds every pixel in the Worker's memory. */
export const READ_PIXELS = 6_000_000
/** The most boxes one call has read, each of which decodes its picture. */
export const BOXES_READ = 12
/** The most sightings of one picture its boxes are compared with. */
const SHARED_MAX = 500
/** The most readings of one source a new one is compared with. */
const OTHERS_MAX = 600

const written = (box: readonly number[]) => `[${box.join(', ')}]`

const FAULTS: Record<BoxFault['kind'], (box: Box, fault: BoxFault) => string> = {
  blank: box => `The box ${written(box)} holds blank paper.`,
  faint: box => `The box ${written(box)} holds little or no ink. Look at the picture there and check that it stands on the character.`,
  cuts: (box, fault) => `The outline of the box ${written(box)} cuts through strokes, which a box of the same size at ${written(fault.kind === 'cuts' ? fault.free : box)} does not. Look at the picture and set the box on the whole character; the other place may hold a neighbour.`,
  loose: box => `The box ${written(box)} is much larger than what is drawn in it. Draw it close around the character.`,
  several: box => `The box ${written(box)} seems to hold more than one character. Draw it around the character of this record alone.`,
}

/** The marks of an entry's pictures read against their pixels. A picture that cannot be read is not judged. */
export async function checkInk(pictures: readonly MarkedPicture[]): Promise<Findings> {
  const found: Findings = { refused: [], warnings: [] }
  let left = BOXES_READ, skipped = 0
  for (const picture of pictures) {
    const boxes = boxesOf(picture.box)
    if (!boxes.length) continue
    if (picture.width * picture.height > READ_PIXELS) { skipped += boxes.length; continue }
    const judged = boxes.slice(0, left)
    skipped += boxes.length - judged.length
    left -= judged.length
    if (!judged.length) continue
    try {
      const bytes = await picture.bytes()
      if (!bytes) continue
      for (const box of judged) {
        const region = around(box, picture.width, picture.height)
        const gray = await grayRegion(bytes, picture.type as ImageType, picture, region, READ_SIDE)
        for (const fault of boxFaults(gray, region, box)) (fault.kind === 'blank' ? found.refused : found.warnings).push(FAULTS[fault.kind](box, fault))
      }
    } catch (cause) {
      console.warn('entry-check: a picture was not read:', cause instanceof Error ? cause.message : cause)
    }
  }
  if (skipped) found.warnings.push(`${skipped === 1 ? 'One box was' : `${skipped} boxes were`} not checked here, as the picture is over ${READ_PIXELS / 1e6} megapixels or the call marks more than ${BOXES_READ}. Look at each on its picture yourself.`)
  return found
}

const same = (a: Box, b: Box) => a.every((side, index) => side === b[index])
/** How much of two boxes is shared, from 0 to 1. */
function overlap([ax, ay, aw, ah]: Box, [bx, by, bw, bh]: Box) {
  const shared = Math.max(0, Math.min(ax + aw, bx + bw) - Math.max(ax, bx)) * Math.max(0, Math.min(ay + ah, by + bh) - Math.max(ay, by))
  return shared / (aw * ah + bw * bh - shared)
}
const SAME_PLACE = 0.8

/** The marks of an entry read against those of the sightings that show the same pictures. `entry` is the record
 * written to, null for a new one, and `except` the sighting being edited. */
export async function checkRepeats(db: D1Database, sightings: readonly (readonly MarkedPicture[])[], entry: number | null, except: number | null = null): Promise<Findings> {
  const refused = new Set<string>(), warnings = new Set<string>()
  const marked = sightings.flatMap((pictures, sighting) => pictures.map(picture => ({ sighting, key: picture.key, boxes: boxesOf(picture.box) }))).filter(picture => picture.boxes.length)
  for (const [index, picture] of marked.entries()) for (const before of marked.slice(0, index)) {
    if (before.key === picture.key && picture.boxes.every(box => before.boxes.some(other => same(box, other)))) refused.add(`This call gives the same picture with the same box ${written(picture.boxes[0])} twice. One place in a source is one sighting.`)
  }
  for (const key of new Set(marked.map(picture => picture.key))) {
    const { results } = await db.prepare(`
      SELECT s.id, s.entry_id, m.box FROM sighting_media m
      CROSS JOIN sightings s ON s.id = m.sighting_id
      CROSS JOIN entries e ON e.id = s.entry_id
      WHERE m.image_key = ? AND m.box IS NOT NULL AND s.hidden_at IS NULL AND e.hidden_at IS NULL AND e.merged_into IS NULL
      LIMIT ?`).bind(key, SHARED_MAX).all<{ id: number; entry_id: number; box: string }>()
    for (const row of results) {
      if (row.id === except) continue
      const held = boxesOf(row.box), where = `${recordCode(row.entry_id)}, sighting ${row.id}`
      for (const { boxes } of marked.filter(picture => picture.key === key)) {
        if (row.entry_id === entry && boxes.every(box => held.some(other => same(box, other)))) {
          refused.add(`${where}, already shows this picture with the same box ${written(boxes[0])}. Edit that sighting instead of adding it again.`)
          continue
        }
        const near = boxes.find(box => held.some(other => overlap(box, other) >= SAME_PLACE))
        if (near) warnings.add(row.entry_id === entry
          ? `${where}, already marks this place of the same picture. If it is the same character, keep one sighting.`
          : `${where}, already marks the place ${written(near)} of the same picture for another record. Check which of the two reads it rightly.`)
      }
    }
  }
  return { refused: [...refused], warnings: [...warnings].slice(0, 5) }
}

type Stated = Pick<Claim, 'kind' | 'value' | 'data' | 'sightings'>

/** The quotations of a record's sightings read against its description. `sightings` are those the entry touches. */
export function checkQuotes(claims: readonly Stated[], sightings: readonly { quotes: string | null }[]): string[] {
  const own = claims.find(claim => claim.kind === 'ids')?.value
  const other = new Set(sightings.flatMap(sighting => quotesAnother(claims, quotations(sighting.quotes).map(quote => quote.text))))
  return other.size ? [`The quotation describes ${[...other].slice(0, 4).join(', ')}, and the record is ${own}. Check both against the picture: a part may be left out or changed in one of them.`] : []
}

/** The readings of a record read against the other readings of the works they come from. `titles` gives the
 * work of each sighting by the id a claim names it by. */
export async function checkReadings(db: D1Database, claims: readonly Stated[], titles: ReadonlyMap<number, string | null>, entry: number | null): Promise<string[]> {
  const warnings: string[] = [], held = new Map<string, { value: string; doculect: string | null }[]>()
  for (const claim of claims) {
    if (claim.kind !== 'reading') continue
    const named = claim.sightings.length ? claim.sightings : titles.size === 1 ? [...titles.keys()] : []
    for (const title of new Set(named.map(id => titles.get(id)).filter((title): title is string => Boolean(title)))) {
      if (!held.has(title)) {
        const { results } = await db.prepare(`
          SELECT DISTINCT c.id, c.value, json_extract(c.data, '$.doculect') AS doculect FROM sources x INDEXED BY source_public_title
          CROSS JOIN sightings s INDEXED BY sightings_by_source ON s.source_id = x.id
          CROSS JOIN claims c INDEXED BY claims_by_entry ON c.entry_id = s.entry_id
          WHERE x.title = ? AND x.records > 0 AND s.hidden_at IS NULL AND s.entry_id <> ? AND c.kind = 'reading'
            AND (c.sightings = '[]' OR EXISTS (SELECT 1 FROM json_each(c.sightings) j WHERE j.value = s.id))
          LIMIT ?`).bind(title, entry ?? 0, OTHERS_MAX).all<{ value: string; doculect: string | null }>()
        held.set(title, results)
      }
      const doculect = typeof claim.data?.doculect === 'string' ? claim.data.doculect : null
      const others = held.get(title)!.filter(other => other.doculect === doculect).map(other => other.value)
      const strange = strangeLetters(claim.value, others)
      if (strange.length) warnings.push(`The reading ${claim.value} uses ${strange.map(letter => /\p{M}/u.test(letter) ? `◌${letter}` : letter).join(' ')}, which none of the ${others.length} other readings from ${title} uses. Check it against the page.`)
    }
  }
  return [...new Set(warnings)].slice(0, 5)
}
