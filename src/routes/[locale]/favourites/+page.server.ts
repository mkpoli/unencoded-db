import { FAVOURITES_PAGE, favouriteEntries } from '$lib/server/favourites'
import { tileGlyphs } from '$lib/server/glyphs'
import { env } from '$lib/server/guard'
import { tileCuts, type TileCutsPage } from '$lib/server/tile-cuts'
import type { Tile } from '$lib/server/entries'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const person = event.locals.person
  if (!person) {
    return { tiles: [] as Tile[], glyphs: {} as Record<string, string | null>, cuts: {} as Record<number, TileCutsPage>, total: 0, offset: 0, next: null as number | null }
  }
  const db = env(event).DB
  const page = await favouriteEntries(db, person.id, 0, FAVOURITES_PAGE)
  const [glyphs, cuts] = await Promise.all([
    tileGlyphs(event.platform, event.url.origin, page.tiles, event.locals.glyphStyle),
    tileCuts(db, page.tiles),
  ])
  return { ...page, glyphs, cuts }
}
