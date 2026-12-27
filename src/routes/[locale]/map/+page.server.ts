import { locatedRecords } from '$lib/server/entries'
import { env } from '$lib/server/guard'
import { tileGlyphs } from '$lib/server/glyphs'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const page = await locatedRecords(env(event).DB)
  const glyphs = await tileGlyphs(event.platform, event.url.origin, page.items.map(item => item.tile), event.locals.glyphStyle)
  return { ...page, glyphs }
}
