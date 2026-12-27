// Compact evidence cuts for gallery tiles: up to TILE_CUTS_MAX cropped character thumbnails per record
// on initial render, plus cursor-paginated on-demand loading for additional cuts.
import { clampCrop, type CutCrop } from '$lib/evidence-cuts'
import { boxesOf } from '$lib/picture'
import type { Tile } from './entries'

export const TILE_CUTS_MAX = 4
export const TILE_CUTS_MORE_LIMIT = 12
export const TILE_CROPPED_CAP = 99
export const TILE_UNCROPPED_CAP = 99

export type TileCut = {
  key: string
  srcKey: string
  crop: CutCrop | null
}

export type TileCutsPage = {
  items: TileCut[]
  hasMore: boolean
  /** Opaque cursor: `"<sightingId>"` (after that sighting) or `"<sightingId>:<boxOffset>"` (mid-sighting). */
  nextAfter: string | null
  /** Total cropped cuts across visible sightings (from up to TILE_CROPPED_CAP + 1 sightings). */
  cropped?: number
  /** Count of uncropped image sightings (media without a crop box), capped at TILE_UNCROPPED_CAP + 1. */
  uncropped?: number
}

export type TileCutCursor = {
  sightingId: number
  boxOffset: number
}

export function parseTileCutCursor(raw: string | null): TileCutCursor | null {
  if (raw === null) return { sightingId: 0, boxOffset: 0 }
  const match = /^(\d+)(?::(\d+))?$/.exec(raw)
  if (!match) return null
  const sightingId = Number(match[1])
  const boxOffset = match[2] === undefined ? 0 : Number(match[2])
  if (!Number.isSafeInteger(sightingId) || !Number.isSafeInteger(boxOffset)) return null
  return { sightingId, boxOffset }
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
  if (!boxes.length) return []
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

function packPage(rows: readonly SingleEntryMediaRow[], maxCuts: number, startCursor?: TileCutCursor): TileCutsPage {
  const items: TileCut[] = []
  let hasMore = false
  let nextAfter: string | null = null

  for (const row of rows) {
    const allRowCuts = cutsFromRow(row)
    const offset = startCursor && startCursor.boxOffset > 0 && row.sighting_id === startCursor.sightingId ? startCursor.boxOffset : 0
    const rowCuts = offset > 0 ? allRowCuts.slice(offset) : allRowCuts
    if (!rowCuts.length) continue
    if (items.length >= maxCuts) {
      hasMore = true
      break
    }
    const remaining = maxCuts - items.length
    if (rowCuts.length > remaining) {
      items.push(...rowCuts.slice(0, remaining))
      hasMore = true
      nextAfter = `${row.sighting_id}:${offset + remaining}`
      break
    }
    items.push(...rowCuts)
    nextAfter = String(row.sighting_id)
  }

  return { items, hasMore, nextAfter: hasMore ? nextAfter : null }
}

export const tileCutsStatement = (db: D1Database, ids: readonly number[]) =>
  db.prepare(`SELECT s.entry_id, s.id AS sighting_id, x.position, x.image_key, x.image_w, x.image_h, x.thumb_key, x.box
    FROM json_each(?) j
    JOIN sightings s ON s.id IN (
      SELECT id FROM sightings
      WHERE entry_id = j.value AND hidden_at IS NULL
        AND EXISTS (
          SELECT 1 FROM sighting_media m
          WHERE m.sighting_id = sightings.id AND m.position = 0
            AND m.box IS NOT NULL AND m.box != '' AND m.box != '[]'
        )
      ORDER BY id LIMIT ${TILE_CUTS_MAX + 1}
    )
    JOIN sighting_media x ON x.sighting_id = s.id AND x.position = 0`)
    .bind(JSON.stringify(ids))

export const tileCutCountsStatement = (db: D1Database, ids: readonly number[]) =>
  db.prepare(`SELECT j.value AS entry_id, (
      SELECT COALESCE(SUM(CASE WHEN json_valid(box) AND json_type(box) = 'array' THEN json_array_length(box) ELSE 0 END), 0)
      FROM (
        SELECT m.box FROM sightings s
        JOIN sighting_media m ON m.sighting_id = s.id AND m.position = 0
        WHERE s.entry_id = j.value AND s.hidden_at IS NULL
          AND m.box IS NOT NULL AND m.box != '' AND m.box != '[]'
        ORDER BY s.id
        LIMIT ${TILE_CROPPED_CAP + TILE_CUTS_MAX}
      )
    ) AS cropped, (
      SELECT COUNT(*) FROM (
        SELECT 1 FROM sightings s
        JOIN sighting_media m ON m.sighting_id = s.id AND m.position = 0
        WHERE s.entry_id = j.value AND s.hidden_at IS NULL
          AND (m.box IS NULL OR m.box = '' OR m.box = '[]')
        ORDER BY s.id
        LIMIT ${TILE_UNCROPPED_CAP + 1}
      )
    ) AS uncropped
    FROM json_each(?) j`)
    .bind(JSON.stringify(ids))

export async function tileCuts(db: D1Database, tiles: readonly Pick<Tile, 'id' | 'cover_key'>[]): Promise<Record<number, TileCutsPage>> {
  const ids = [...new Set(tiles.filter(tile => tile.cover_key !== null).map(tile => tile.id))]
  if (!ids.length) return {}
  const [{ results }, { results: countRows }] = await Promise.all([
    tileCutsStatement(db, ids).all<MediaRow>(),
    tileCutCountsStatement(db, ids).all<{ entry_id: number; cropped: number; uncropped: number }>(),
  ])
  results.sort((a, b) => a.entry_id - b.entry_id || a.sighting_id - b.sighting_id)

  const grouped = new Map<number, MediaRow[]>()
  for (const row of results) {
    let bucket = grouped.get(row.entry_id)
    if (!bucket) { bucket = []; grouped.set(row.entry_id, bucket) }
    bucket.push(row)
  }

  const countsByEntry = new Map<number, { cropped: number; uncropped: number }>()
  for (const row of countRows) {
    if (row.cropped > 0 || row.uncropped > 0) countsByEntry.set(row.entry_id, { cropped: row.cropped, uncropped: row.uncropped })
  }

  const byEntry: Record<number, TileCutsPage> = {}
  for (const entryId of ids) {
    const rows = grouped.get(entryId)
    const counts = countsByEntry.get(entryId)
    const uncropped = counts?.uncropped ?? 0
    if (!rows?.length && !uncropped) continue
    const page = rows?.length ? packPage(rows, TILE_CUTS_MAX) : { items: [], hasMore: false, nextAfter: null }
    const cropped = Math.max(counts?.cropped ?? 0, page.items.length)
    byEntry[entryId] = {
      ...page,
      ...(cropped > 0 ? { cropped } : {}),
      ...(uncropped > 0 ? { uncropped } : {}),
    }
  }
  return byEntry
}

export type TileCutKind = 'cropped' | 'uncropped'

export const moreTileCutsStatement = (db: D1Database, entryId: number, cursor: TileCutCursor, limit = TILE_CUTS_MORE_LIMIT, kind: TileCutKind = 'cropped') => {
  const capped = Math.max(1, Math.min(TILE_CUTS_MORE_LIMIT, Math.trunc(limit)))
  const op = kind === 'cropped' && cursor.boxOffset > 0 ? '>=' : '>'
  const boxFilter = kind === 'uncropped'
    ? `(x.box IS NULL OR x.box = '' OR x.box = '[]')`
    : `x.box IS NOT NULL AND x.box != '' AND x.box != '[]'`
  return db.prepare(`SELECT s.id AS sighting_id, x.position, x.image_key, x.image_w, x.image_h, x.thumb_key, x.box
    FROM sightings s
    JOIN sighting_media x ON x.sighting_id = s.id AND x.position = 0
    WHERE s.entry_id = ? AND s.hidden_at IS NULL AND s.id ${op} ?
      AND ${boxFilter}
      AND EXISTS (SELECT 1 FROM entries e WHERE e.id = s.entry_id AND e.hidden_at IS NULL AND e.merged_into IS NULL)
    ORDER BY s.id
    LIMIT ?`)
    .bind(entryId, cursor.sightingId, capped + 1)
}

export async function moreTileCuts(db: D1Database, entryId: number, cursor: TileCutCursor | string | number, limit = TILE_CUTS_MORE_LIMIT, kind: TileCutKind = 'cropped'): Promise<TileCutsPage> {
  const parsed = typeof cursor === 'object' ? cursor : parseTileCutCursor(String(cursor))
  if (!parsed) return { items: [], hasMore: false, nextAfter: null }
  const capped = Math.max(1, Math.min(TILE_CUTS_MORE_LIMIT, Math.trunc(limit)))
  const { results } = await moreTileCutsStatement(db, entryId, parsed, capped, kind).all<SingleEntryMediaRow>()
  if (kind === 'uncropped') {
    const hasMore = results.length > capped
    const slice = hasMore ? results.slice(0, capped) : results
    const items: TileCut[] = slice.map(row => ({
      key: `${row.sighting_id}:${row.position}:u:${row.thumb_key}`,
      srcKey: row.thumb_key,
      crop: null,
    }))
    const last = slice.at(-1)
    return { items, hasMore, nextAfter: hasMore && last ? String(last.sighting_id) : null }
  }
  return packPage(results, capped, parsed)
}
