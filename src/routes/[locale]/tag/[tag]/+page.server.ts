import { error, redirect } from '@sveltejs/kit'
import { ORDER } from '$lib/order'
import { counts, cursorOf, list } from '$lib/server/entries'
import { tileCuts } from '$lib/server/tile-cuts'
import { tileGlyphs } from '$lib/server/glyphs'
import { env } from '$lib/server/guard'
import { taxonomy } from '$lib/server/tags'
import type { PageServerLoad } from './$types'

const TAG_PAGE_LIMIT = 48

export const load: PageServerLoad = async (event) => {
  const raw = event.params.tag.normalize('NFC').trim()
  if (!raw) error(404)

  const db = env(event).DB
  const [{ tags, groups }, totals] = await Promise.all([taxonomy(db), counts(db)])

  const lower = raw.toLowerCase()
  const matched = tags.find(item =>
    item.name === raw
    || item.label === raw
    || item.aliases.includes(raw)
    || Object.values(item.names).includes(raw)
    || item.name.toLowerCase() === lower
    || item.aliases.some(alias => alias.toLowerCase() === lower),
  )
  if (!matched) error(404)

  if (raw !== matched.name) {
    redirect(301, `/${event.params.locale}/tag/${encodeURIComponent(matched.name)}${event.url.search}`)
  }

  const { searchParams } = event.url
  const modeParam = searchParams.get('mode')
  if (modeParam !== null && modeParam !== 'contains') error(404)

  const after = searchParams.get('after')
  if (!cursorOf(ORDER, after)) error(404)

  const containsCount = totals[`cs:${matched.name}`] ?? 0
  const useContains = modeParam === 'contains' || (matched.n === 0 && containsCount > 0)
  const facet = useContains ? `cs:${matched.name}` : `t:${matched.name}`

  const page = await list(db, { facet, after, order: ORDER, limit: TAG_PAGE_LIMIT })
  if (!page) error(404)

  const [glyphs, cuts] = await Promise.all([
    tileGlyphs(event.platform, event.url.origin, page.tiles, event.locals.glyphStyle),
    tileCuts(db, page.tiles),
  ])

  const byName = new Map(tags.map(item => [item.name, item]))
  const parents = matched.implies.map(name => byName.get(name)).filter((item): item is NonNullable<typeof item> => Boolean(item))
  const children = tags
    .filter(item => item.implies.includes(matched.name))
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))
  const group = matched.group !== null ? groups.find(item => item.id === matched.group) ?? null : null

  return {
    tag: matched,
    group,
    parents,
    children,
    containsCount,
    mode: useContains ? ('contains' as const) : ('primary' as const),
    empty: matched.n === 0 && containsCount === 0,
    tiles: page.tiles,
    next: page.next,
    glyphs,
    cuts,
  }
}
