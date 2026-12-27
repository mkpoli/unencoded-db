import { searchByShapeCode } from '$lib/server/entries'
import { tileGlyphs } from '$lib/server/glyphs'
import { env } from '$lib/server/guard'
import { isShapeMethod, normalizeShapeInput, type ShapeMethod } from '$lib/shape-codes'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const db = env(event).DB
  const methodParam = event.url.searchParams.get('method')
  const method: ShapeMethod = isShapeMethod(methodParam) ? methodParam : 'cj5'
  const raw = event.url.searchParams.get('q') ?? ''
  const code = normalizeShapeInput(method, raw)
  const candidates = code ? await searchByShapeCode(db, method, code, 60) : []
  const glyphs = candidates.length ? await tileGlyphs(event.platform, event.url.origin, candidates) : {}
  return { method, raw, code, candidates, glyphs }
}
