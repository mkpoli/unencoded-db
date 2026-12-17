// Compact evidence cuts for gallery tiles: up to TILE_CUTS_MAX cropped character thumbnails per record
// on initial render, plus cursor-paginated on-demand loading for additional cuts.
import { clampCrop, type CutCrop } from '$lib/evidence-cuts'
import { boxesOf } from '$lib/picture'
import type { Tile } from './entries'

export const TILE_CUTS_MAX = 4
export const TILE_CUTS_MORE_LIMIT = 12

export type TileCut = {
  key: string
  srcKey: string
  crop: CutCrop | null
}

export type TileCutsPage = {
  items: TileCut[]
  hasMore: boolean
  nextAfter: number | null
}

type MediaRow = {
  entry_id: number
  sighting_id: number
  position: number
  image_key: string
  image_w: number
  image_h: number
  thumb_key: string
  box: string | null
}

type SingleEntryMediaRow = Omit<MediaRow, 'entry_id'>

function cutsFromRow(row: SingleEntryMediaRow): TileCut[] {
  const boxes = boxesOf(row.box)
  if (boxes.length > 0) {
    return boxes.map((box, boxIndex) => {
      const useThumb = boxIndex === 0 && row.thumb_key !== row.image_key
      const crop = useThumb ? null : clampCrop(box, row.image_w, row.image_h)
      const srcKey = useThumb || !crop ? row.thumb_key : row.image_key
      return {
        key: `${row.sighting_id}:${row.position}:${boxIndex}:${srcKey}`,
        srcKey,
        crop,
      }
    })
  }
  return [{
    key: `${row.sighting_id}:${row.position}:0:${row.thumb_key}`,
    srcKey: row.thumb_key,
    crop: null,
  }]
}

function packPage(rows: readonly SingleEntryMediaRow[], maxCuts: number): TileCutsPage {
  const items: TileCut[] = []
  let hasMore = false
  let nextAfter: number | null = null

  for (const row of rows) {
    const rowCuts = cutsFromRow(row)
    if (items.length >= maxCuts) {
      hasMore = true
      break
    }
    const remaining = maxCuts - items.length
    if (rowCuts.length > remaining) {
      items.push(...rowCuts.slice(0, remaining))
      hasMore = true
      // Keep cursor before this sighting so the next request includes its remaining boxes (client deduplicates by key).
      nextAfter = Math.max(0, row.sighting_id - 1)
      break
    }
    items.push(...rowCuts)
    nextAfter = row.sighting_id
  }

  return { items, hasMore, nextAfter: hasMore ? nextAfter : null }
}

export const tileCutsStatement = (db: D1Database, ids: readonly number[]) =>
  db.prepare(`SELECT s.entry_id, s.id AS sighting_id, x.position, x.image_key, x.image_w, x.image_h, x.thumb_key, x.box
    FROM json_each(?) j
    JOIN sightings s ON s.id IN (
      SELECT id FROM sightings
      WHERE entry_id = j.value AND hidden_at IS NULL
        AND EXISTS (SELECT 1 FROM sighting_media m WHERE m.sighting_id = sightings.id AND m.position = 0)
      ORDER BY id LIMIT ${TILE_CUTS_MAX + 1}
    )
    JOIN sighting_media x ON x.sighting_id = s.id AND x.position = 0`)
    .bind(JSON.stringify(ids))

export async function tileCuts(db: D1Database, tiles: readonly Pick<Tile, 'id' | 'cover_key'>[]): Promise<Record<number, TileCutsPage>> {
  const ids = tiles.filter(tile => tile.cover_key !== null).map(tile => tile.id)
  if (!ids.length) return {}
  const { results } = await tileCutsStatement(db, ids).all<MediaRow>()
  results.sort((a, b) => a.entry_id - b.entry_id || a.sighting_id - b.sighting_id)

  const grouped = new Map<number, MediaRow[]>()
  for (const row of results) {
    let bucket = grouped.get(row.entry_id)
    if (!bucket) { bucket = []; grouped.set(row.entry_id, bucket) }
    bucket.push(row)
  }

  const byEntry: Record<number, TileCutsPage> = {}
  for (const [entryId, rows] of grouped) {
    byEntry[entryId] = packPage(rows, TILE_CUTS_MAX)
  }
  return byEntry
}

export const moreTileCutsStatement = (db: D1Database, entryId: number, after: number, limit = TILE_CUTS_MORE_LIMIT) => {
  const capped = Math.max(1, Math.min(TILE_CUTS_MORE_LIMIT, Math.trunc(limit)))
  return db.prepare(`SELECT s.id AS sighting_id, x.position, x.image_key, x.image_w, x.image_h, x.thumb_key, x.box
    FROM sightings s
    JOIN sighting_media x ON x.sighting_id = s.id AND x.position = 0
    WHERE s.entry_id = ? AND s.hidden_at IS NULL AND s.id > ?
      AND EXISTS (SELECT 1 FROM entries e WHERE e.id = s.entry_id AND e.hidden_at IS NULL AND e.merged_into IS NULL)
    ORDER BY s.id
    LIMIT ?`)
    .bind(entryId, after, capped + 1)
}

export async function moreTileCuts(db: D1Database, entryId: number, after: number, limit = TILE_CUTS_MORE_LIMIT): Promise<TileCutsPage> {
  const capped = Math.max(1, Math.min(TILE_CUTS_MORE_LIMIT, Math.trunc(limit)))
  const { results } = await moreTileCutsStatement(db, entryId, after, capped).all<SingleEntryMediaRow>()
  return packPage(results, capped)
}
