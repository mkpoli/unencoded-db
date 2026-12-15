import { drawGlyph, tileGlyphs } from '$lib/server/glyphs'
import { env } from '$lib/server/guard'
import { traditionData } from '$lib/server/traditions'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async event => {
  const view = event.url.searchParams.get('view')
  if (view === 'manuscripts') return { view } as const
  if (view === 'proposals') {
    // The workshop example is an editorial illustration without a catalogue record.
    const ids = '⿰𰀠老'
    const { MEDIA, ASSETS } = env(event)
    const path = MEDIA ? await drawGlyph(MEDIA, { ids }, {
      assets: ASSETS, origin: event.url.origin, style: event.locals.glyphStyle,
    }).catch(() => null) : null
    return { view, ids, path } as const
  }
  const graph = await traditionData(env(event).DB)
  const glyphs = await tileGlyphs(event.platform, event.url.origin, graph.records.slice(0, 12), event.locals.glyphStyle)
  return { view: 'overlap', graph: { ...graph, glyphs } } as const
}
