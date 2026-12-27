import { recordCode } from '$lib/code'
import type { Claim } from '$lib/claims'
import { quotesAnother, READINGS_MIN, strangeLetters } from '$lib/entry-check'
import { boxesOf, type Box } from '$lib/picture'
import { quotations } from '$lib/quotations'
import { around, bare, boxFaults, READ_SIDE, type BoxFault } from '$lib/server/box-check'
import type { ImageType } from '$lib/server/image'
import { boxView, grayRegion } from '$lib/server/pixels'

// What an agent's entry is read against before it is stored. `refused` holds what is surely wrong; `warnings` go
// back with the answer of a stored entry, for the agent to look at the picture again.
export type Findings = { refused: string[]; warnings: string[] }

/** A marked place cut from its picture with some of its surroundings, the box drawn in red, as a PNG. */
export type View = {
  /** Its place among the pictures of the call with a new mark, from 1. */
  picture: number
  box: Box
  png: Uint8Array
}

/** A picture an entry marks, with a way to its bytes. `key` names the content. */
export type MarkedPicture = { key: string; type: string; width: number; height: number; box: string | null; bytes: () => Promise<Uint8Array | null> }

/** The largest picture read. Decoding takes about 11 MB of the Worker's 128 for each megapixel, which the decoder keeps;
 * a page scan 1920 pixels wide is about 5 megapixels. */
export const READ_PIXELS = 5_500_000
const READ_BYTES = 3 * 1024 * 1024
/** The longer side a box is read at once more before it is called blank, so that a fine stroke is seen. */
const FINE_SIDE = 800
/** The step in lightness that keeps a box from being refused as blank: pale and red ink stand out by little more. */
const FLAT = 8
/** The longer side of the view of a marked place that goes back to the agent. */
const VIEW_SIDE = 320
/** The most boxes one call has read, each of which decodes its picture. */
export const BOXES_READ = 12
/** The most sightings of one picture its boxes are compared with. */
const SHARED_MAX = 500
/** The most sightings of one work whose readings a new one is compared with. */
const OTHERS_MAX = 600

const written = (box: readonly number[]) => `[${box.join(', ')}]`

const FAULTS: Record<BoxFault['kind'], (box: Box, fault: BoxFault) => string> = {
  blank: box => `The box ${written(box)} holds blank paper.`,
  faint: box => `The box ${written(box)} holds little or no ink. Look at the picture there and check that it stands on the character.`,
  cuts: (box, fault) => `The outline of the box ${written(box)} cuts through strokes, which a box of the same size at ${written(fault.kind === 'cuts' ? fault.free : box)} does not. Look at the picture and set the box on the whole character; the other place may hold a neighbour.`,
  loose: box => `The box ${written(box)} is much larger than what is drawn in it. Draw it close around the character.`,
  several: box => `The box ${written(box)} seems to hold more than one character. Draw it around the character of this record alone.`,
}

/** The marks of an entry's pictures read against their pixels. A picture that cannot be read is not judged.
 * With `show`, each box read comes back as a view too: a box squarely on a neighbour has no fault in its ink. */
export async function checkInk(pictures: readonly MarkedPicture[], show = false): Promise<Findings & { views: View[] }> {
  const found: Findings & { views: View[] } = { refused: [], warnings: [], views: [] }
  let left = BOXES_READ, skipped = 0, unread = 0, undrawn = 0
  let order = 0
  for (const picture of pictures) {
    const boxes = boxesOf(picture.box)
    if (!boxes.length) continue
    const place = ++order
    if (picture.width * picture.height > READ_PIXELS) { skipped += boxes.length; continue }
    let outside = 0
    // An import may hold parts of a pixel or a place outside the picture, which a write from the site does not.
    const judged = boxes.slice(0, left).flatMap((box): Box[] => {
      const [x, y, w, h] = box, x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y))
      const width = Math.min(picture.width, Math.round(x + w)) - x0, height = Math.min(picture.height, Math.round(y + h)) - y0
      if (width > 0 && height > 0) return [[x0, y0, width, height]]
      outside++
      found.warnings.push(`The box ${written(box)} lies outside the picture. Look at the picture and set the box on the character.`)
      return []
    })
    skipped += boxes.length - judged.length - outside
    if (!judged.length) continue
    try {
      const bytes = await picture.bytes()
      if (!bytes) { unread++; continue }
      if (bytes.byteLength > READ_BYTES) { skipped += judged.length; continue }
      left -= judged.length
      for (const box of judged) {
        const region = around(box, picture.width, picture.height)
        const gray = await grayRegion(bytes, picture.type as ImageType, picture, region, READ_SIDE)
        for (const fault of boxFaults(gray, region, box)) {
          let blank = fault.kind === 'blank'
          for (const channel of [0, 1, 2] as const) blank &&= bare((await grayRegion(bytes, picture.type as ImageType, picture, box, FINE_SIDE, { channel })).data, FLAT)
          const kind = fault.kind === 'blank' && !blank ? 'faint' : fault.kind
          ;(blank ? found.refused : found.warnings).push(FAULTS[kind](box, fault))
        }
        // The judgement stands without its view.
        if (show) await boxView(bytes, picture.type as ImageType, picture, region, box, VIEW_SIDE).then(png => found.views.push({ picture: place, box, png })).catch(cause => { undrawn++; console.warn('entry-check: a marked place was not drawn:', cause) })
      }
    } catch (cause) {
      unread++
      console.warn('entry-check: a picture was not read:', cause instanceof Error ? cause.message : cause)
    }
  }
  if (unread) found.warnings.push(`${unread === 1 ? 'One picture' : `${unread} pictures`} could not be read, so not every box was checked. Cut each marked place out of the picture yourself and compare it with the description.`)
  if (undrawn) found.warnings.push(`${undrawn === 1 ? 'One marked place' : `${undrawn} marked places`} could not be shown here. Cut each marked place out of the picture yourself and compare it with the description.`)
  if (skipped) found.warnings.push(`${skipped === 1 ? 'One box was' : `${skipped} boxes were`} not checked here, as the picture is over 5.5 megapixels or 3 MB, or the call marks more than ${BOXES_READ}. Cut each marked place out of the picture yourself and compare it with the description.`)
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
 * written to, null for a new one. `edited` is the sighting being edited, with the marks it keeps. */
export async function checkRepeats(db: D1Database, sightings: readonly (readonly MarkedPicture[])[], entry: number | null, edited: { id: number; kept: readonly MarkedPicture[] } | null = null): Promise<Findings> {
  const refused = new Set<string>(), warnings = new Set<string>()
  const read = ({ key, box }: MarkedPicture) => ({ key, boxes: boxesOf(box) })
  const marked = sightings.flat().map(read).filter(picture => picture.boxes.length), kept = (edited?.kept ?? []).map(read)
  const repeated = (some: readonly Box[], all: readonly Box[]) => some.find(box => all.some(other => same(box, other)))
  for (const [index, picture] of marked.entries()) {
    const before = [...kept, ...marked.slice(0, index)].filter(other => other.key === picture.key).flatMap(other => other.boxes)
    const twice = picture.boxes.find((box, at) => repeated([box], [...before, ...picture.boxes.slice(0, at)]))
    if (twice) refused.add(`This call gives the same picture with the same box ${written(twice)} twice. One place in a source is one sighting.`)
  }
  type Row = { id: number; entry_id: number; box: string }
  for (const key of new Set(marked.map(picture => picture.key))) {
    const { results: own } = entry === null ? { results: [] } : await db.prepare(`
      SELECT s.id, s.entry_id, m.box FROM sightings s
      CROSS JOIN sighting_media m ON m.sighting_id = s.id
      WHERE s.entry_id = ? AND s.hidden_at IS NULL AND m.image_key = ? AND m.box IS NOT NULL`).bind(entry, key).all<Row>()
    const { results: others } = await db.prepare(`
      SELECT s.id, s.entry_id, m.box FROM sighting_media m
      CROSS JOIN sightings s ON s.id = m.sighting_id
      CROSS JOIN entries e ON e.id = s.entry_id
      WHERE m.image_key = ? AND m.box IS NOT NULL AND s.entry_id <> ? AND s.hidden_at IS NULL AND e.hidden_at IS NULL AND e.merged_into IS NULL
      LIMIT ?`).bind(key, entry ?? 0, SHARED_MAX).all<Row>()
    for (const row of [...own, ...others]) {
      if (row.id === edited?.id) continue
      const held = boxesOf(row.box), where = `${recordCode(row.entry_id)}, sighting ${row.id}`
      for (const { boxes } of marked.filter(picture => picture.key === key)) {
        const twice = row.entry_id === entry && repeated(boxes, held)
        if (twice) {
          refused.add(`${where}, already shows this picture with the same box ${written(twice)}. One place in a source is one sighting, so edit that one instead.`)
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
  const own = claims.filter(claim => claim.kind === 'ids').map(claim => claim.value).join(', ')
  const other = new Set(sightings.flatMap(sighting => quotesAnother(claims, quotations(sighting.quotes).map(quote => quote.text))))
  return other.size ? [`The quotation describes ${[...other].slice(0, 4).join(', ')}, and the record is ${own}. Check both against the picture: a part may be left out or changed in one of them.`] : []
}

/** The readings of a record read against the other readings of the works they come from. `titles` gives the
 * work of each sighting by the id a claim names it by. */
export async function checkReadings(db: D1Database, claims: readonly Stated[], titles: ReadonlyMap<number, string | null>, entry: number | null): Promise<string[]> {
  const warnings: string[] = [], held = new Map<string, { entry_id: number; value: string; doculect: string | null }[]>()
  for (const claim of claims) {
    if (claim.kind !== 'reading') continue
    const named = claim.sightings.length ? claim.sightings : titles.size === 1 ? [...titles.keys()] : []
    for (const title of new Set(named.map(id => titles.get(id)).filter((title): title is string => Boolean(title)))) {
      if (!held.has(title)) {
        const { results } = await db.prepare(`
          SELECT DISTINCT c.id, c.entry_id, c.value, json_extract(c.data, '$.doculect') AS doculect FROM (
            SELECT s.id, s.entry_id FROM sources x INDEXED BY source_public_title
            CROSS JOIN sightings s INDEXED BY sightings_by_source ON s.source_id = x.id
            WHERE x.title = ? AND x.records > 0 AND s.hidden_at IS NULL AND s.entry_id <> ? LIMIT ?
          ) s
          CROSS JOIN entries e ON e.id = s.entry_id
          CROSS JOIN claims c INDEXED BY claims_by_entry ON c.entry_id = s.entry_id
          WHERE e.hidden_at IS NULL AND e.merged_into IS NULL AND c.kind = 'reading'
            AND (c.sightings = '[]' OR EXISTS (SELECT 1 FROM json_each(c.sightings) j WHERE j.value = s.id))`).bind(title, entry ?? 0, OTHERS_MAX).all<{ entry_id: number; value: string; doculect: string | null }>()
        held.set(title, results)
      }
      const doculect = typeof claim.data?.doculect === 'string' ? claim.data.doculect : null
      const others = held.get(title)!.filter(other => other.doculect === doculect).map(other => other.value)
      const strange = strangeLetters(claim.value, others)
      if (strange.length) warnings.push(`The reading ${claim.value} uses ${strange.map(letter => /\p{M}/u.test(letter) ? `◌${letter}` : letter).join(' ')}, which none of the ${others.length} readings it was compared with from ${title} uses. Check it against the page.`)
    }
  }
  return [...new Set(warnings)].slice(0, 5)
}
