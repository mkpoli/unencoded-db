import { json } from '@sveltejs/kit'
import { searchByShapeCode } from '$lib/server/entries'
import { tileGlyphs } from '$lib/server/glyphs'
import { env } from '$lib/server/guard'
import { isShapeMethod, normalizeShapeInput, type ShapeMethod } from '$lib/shape-codes'
import type { RequestHandler } from './$types'

export const GET: RequestHandler = async (event) => {
  const methodParam = event.url.searchParams.get('method')
  const method: ShapeMethod = isShapeMethod(methodParam) ? methodParam : 'cj5'
  const raw = event.url.searchParams.get('q') ?? ''
  const code = normalizeShapeInput(method, raw)
  const limitParam = Number(event.url.searchParams.get('limit') ?? 60)
  const limit = Number.isFinite(limitParam) ? Math.max(1, Math.min(Math.trunc(limitParam), 100)) : 60
  if (!code) {
    return json({ method, code: '', candidates: [], glyphs: {} })
  }
  const db = env(event).DB
  const candidates = await searchByShapeCode(db, method, code, limit)
  const glyphs = await tileGlyphs(event.platform, event.url.origin, candidates)
  return json({ method, code, candidates, glyphs }, { headers: { 'Cache-Control': 'public, max-age=30' } })
}
