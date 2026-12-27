import { json } from '@sveltejs/kit'
import { env } from '$lib/server/guard'
import { moreTileCuts, parseTileCutCursor, TILE_CUTS_MORE_LIMIT, type TileCutKind } from '$lib/server/tile-cuts'
import type { RequestHandler } from './$types'

const parseNonNegInt = (value: string | null) => {
  if (value === null || !/^\d+$/.test(value)) return null
  const n = Number(value)
  return Number.isSafeInteger(n) ? n : null
}

export const GET: RequestHandler = async (event) => {
  const entry = parseNonNegInt(event.url.searchParams.get('entry'))
  if (entry === null || entry < 1) return json({ error: 'invalid entry' }, { status: 400 })
  const cursor = parseTileCutCursor(event.url.searchParams.get('after'))
  if (cursor === null) return json({ error: 'invalid cursor' }, { status: 400 })
  const rawLimit = event.url.searchParams.get('limit')
  const limit = rawLimit === null ? TILE_CUTS_MORE_LIMIT : parseNonNegInt(rawLimit)
  if (limit === null || limit < 1) return json({ error: 'invalid limit' }, { status: 400 })
  const rawKind = event.url.searchParams.get('kind')
  if (rawKind !== null && rawKind !== 'cropped' && rawKind !== 'uncropped') return json({ error: 'invalid kind' }, { status: 400 })
  const kind: TileCutKind = rawKind ?? 'cropped'

  const page = await moreTileCuts(env(event).DB, entry, cursor, Math.min(limit, TILE_CUTS_MORE_LIMIT), kind)
  return json(page, { headers: { 'cache-control': 'no-store' } })
}
