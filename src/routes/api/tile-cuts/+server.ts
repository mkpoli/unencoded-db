import { json } from '@sveltejs/kit'
import { env } from '$lib/server/guard'
import { moreTileCuts, TILE_CUTS_MORE_LIMIT } from '$lib/server/tile-cuts'
import type { RequestHandler } from './$types'

const parseNonNegInt = (value: string | null) => {
  if (value === null || !/^\d+$/.test(value)) return null
  const n = Number(value)
  return Number.isSafeInteger(n) ? n : null
}

export const GET: RequestHandler = async (event) => {
  const entry = parseNonNegInt(event.url.searchParams.get('entry'))
  if (entry === null || entry < 1) return json({ error: 'invalid entry' }, { status: 400 })
  const rawAfter = event.url.searchParams.get('after')
  const after = rawAfter === null ? 0 : parseNonNegInt(rawAfter)
  if (after === null) return json({ error: 'invalid cursor' }, { status: 400 })
  const rawLimit = event.url.searchParams.get('limit')
  const limit = rawLimit === null ? TILE_CUTS_MORE_LIMIT : parseNonNegInt(rawLimit)
  if (limit === null || limit < 1) return json({ error: 'invalid limit' }, { status: 400 })

  const page = await moreTileCuts(env(event).DB, entry, after, Math.min(limit, TILE_CUTS_MORE_LIMIT))
  return json(page, { headers: { 'cache-control': 'no-store' } })
}
