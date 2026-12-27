import { error } from '@sveltejs/kit'
import { tileGlyphs } from '$lib/server/glyphs'
import { env } from '$lib/server/guard'
import { homographPage, parseHomographCursor } from '$lib/server/homographs'
import { unihanUsesFor } from '$lib/server/unihan'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const after = event.url.searchParams.get('after')
  const cursor = after === null ? null : parseHomographCursor(after)
  if (after !== null && !cursor) error(404)
  const page = await homographPage(env(event).DB, cursor)
  const glyphTargets = page.groups.flatMap(group => group.records.map(record => ({ id: record.id, ids: record.ids, layout: record.layout })))
  // A character that no record stands for is described from Unihan.
  const bareChars = page.groups.flatMap(group => group.encoded && !group.encoded.hasRecord ? [group.encoded.char] : [])
  const [glyphs, unihan] = await Promise.all([
    tileGlyphs(event.platform, event.url.origin, glyphTargets, event.locals.glyphStyle),
    unihanUsesFor(bareChars, { assets: event.platform?.env?.ASSETS, fetch: event.fetch, origin: event.url.origin }),
  ])
  return { ...page, glyphs, unihan }
}
