// Compact evidence cuts for gallery tiles: up to TILE_CUTS_MAX cropped character thumbnails per record,
// fetched in one bounded, index-only query over the page's visible tiles.
import { clampCrop, type CutCrop } from '$lib/evidence-cuts'
import { boxesOf } from '$lib/picture'
import type { Tile } from './entries'

export const TILE_CUTS_MAX = 4

export type TileCut = {
  key: string
  srcKey: string
  crop: CutCrop | null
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

export const tileCutsStatement = (db: D1Database, ids: readonly number[]) =>
  db.prepare(`SELECT s.entry_id, s.id AS sighting_id, x.position, x.image_key, x.image_w, x.image_h, x.thumb_key, x.box
    FROM json_each(?) j
    JOIN sightings s ON s.id IN (
      SELECT id FROM sightings
      WHERE entry_id = j.value AND hidden_at IS NULL
        AND EXISTS (SELECT 1 FROM sighting_media m WHERE m.sighting_id = sightings.id AND m.position = 0)
      ORDER BY id LIMIT ${TILE_CUTS_MAX}
    )
    JOIN sighting_media x ON x.sighting_id = s.id AND x.position = 0`)
    .bind(JSON.stringify(ids))

export async function tileCuts(db: D1Database, tiles: readonly Pick<Tile, 'id' | 'cover_key'>[]): Promise<Record<number, TileCut[]>> {
  const ids = tiles.filter(tile => tile.cover_key !== null).map(tile => tile.id)
  if (!ids.length) return {}
  const { results } = await tileCutsStatement(db, ids).all<MediaRow>()
  results.sort((a, b) => a.entry_id - b.entry_id || a.sighting_id - b.sighting_id)
  const byEntry: Record<number, TileCut[]> = {}
  for (const row of results) {
    const list = (byEntry[row.entry_id] ??= [])
    if (list.length >= TILE_CUTS_MAX) continue
    const boxes = boxesOf(row.box)
    if (boxes.length > 0) {
      for (let boxIndex = 0; boxIndex < boxes.length && list.length < TILE_CUTS_MAX; boxIndex++) {
        const useThumb = boxIndex === 0 && row.thumb_key !== row.image_key
        const crop = useThumb ? null : clampCrop(boxes[boxIndex], row.image_w, row.image_h)
        const srcKey = useThumb || !crop ? row.thumb_key : row.image_key
        list.push({
          key: `${row.sighting_id}:${row.position}:${boxIndex}:${srcKey}`,
          srcKey,
          crop,
        })
      }
    } else {
      list.push({
        key: `${row.sighting_id}:${row.position}:0:${row.thumb_key}`,
        srcKey: row.thumb_key,
        crop: null,
      })
    }
  }
  return byEntry
}
