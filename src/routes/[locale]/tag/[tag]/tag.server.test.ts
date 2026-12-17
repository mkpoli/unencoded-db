import { describe, expect, test } from 'bun:test'
import { newClaim } from '$lib/claims'
import { isIndexable } from '$lib/seo'
import { createEntry } from '$lib/server/entries'
import { createTag, tagList } from '$lib/server/tags'
import { openTestDb } from '$lib/server/testdb'
import { load } from './+page.server'
import { GET as sitemapIndex } from '../../../sitemap.xml/+server'
import { GET as sitemapPart } from '../../../sitemap-[part].xml/+server'

const who = { actor: 'p1', ip: null }
const seen = () => ({ place: 'A lexicon', url: null, title: null, author: null, publisher: null, report_date: null, container: null, source_kind: null, publication_kind: null, volume: null, number: null, vias: [], closeness: null, original_date: null, page: null, contexts: null, style: null, types: null, quotes: null, note: null })

function open() {
  const opened = openTestDb()
  opened.raw.exec("INSERT INTO people(id, name, created_at) VALUES('p1', 'collector', '2026-11-28')")
  return opened
}

const makeEvent = (db: D1Database, tag: string, search = '') => ({
  params: { locale: 'zh-Hant', tag },
  url: new URL(`https://rare.glyphatlas.org/zh-Hant/tag/${encodeURIComponent(tag)}${search}`),
  platform: { env: { DB: db } },
  locals: { glyphStyle: 'sans' },
}) as any

describe('tag landing pages', () => {
  test('serves canonical tag page, 301-redirects aliases/labels, handles contains mode, and lists non-empty tags in sitemap', async () => {
    const { db } = open()
    await createTag(db, await tagList(db), { name: 'latin', type: 'script' }, who)
    await createTag(db, await tagList(db), { name: '混種形聲字', type: 'form', implies: ['混種字'] }, who)

    await createEntry(db, {
      description: null, radical: null, strokes: null,
      claims: [
        newClaim('ids', '⿰忄E'),
        newClaim('tag', 'han'),
        newClaim('composition', '⿰忄E', { parts: ['忄', 'E'], roles: ['semantic', 'phonetic'], scripts: ['', 'latin'], formation: null }),
      ],
    }, seen(), [], who)

    // Canonical hybrid tag page loads tiles and child tags (`假名聲旁字`).
    const hybrid = await load(makeEvent(db, '混種字')) as any
    expect(hybrid.tag.name).toBe('混種字')
    expect(hybrid.mode).toBe('primary')
    expect(hybrid.empty).toBe(false)
    expect(hybrid.tiles).toHaveLength(1)
    expect(hybrid.children.some((c: any) => c.name === '混種形聲字')).toBe(true)

    // Component-script-only tag (`t:latin` = 0, `cs:latin` = 1) defaults to contains mode.
    const latin = await load(makeEvent(db, 'latin')) as any
    expect(latin.mode).toBe('contains')
    expect(latin.containsCount).toBe(1)
    expect(latin.empty).toBe(false)
    expect(latin.tiles).toHaveLength(1)

    // Alias / label redirects 301 to canonical tag slug.
    await expect(load(makeEvent(db, '漢字'))).rejects.toMatchObject({ status: 301, location: '/zh-Hant/tag/han' })

    // Unknown tag and invalid mode return 404.
    await expect(load(makeEvent(db, 'nonexistent-tag-xyz'))).rejects.toMatchObject({ status: 404 })
    await expect(load(makeEvent(db, 'han', '?mode=bad'))).rejects.toMatchObject({ status: 404 })

    // SEO indexability: canonical tag page is indexable, cursor/mode query pages are not.
    expect(isIndexable('/tag/混種字', new URLSearchParams())).toBe(true)
    expect(isIndexable('/tag/混種字', new URLSearchParams('after=1.1'))).toBe(false)
    expect(isIndexable('/tag/latin', new URLSearchParams('mode=contains'))).toBe(false)

    // Sitemap includes tags shard and lists non-empty tags (including cs-only `latin`) while omitting 0-count tags.
    const idx = await (await sitemapIndex({ platform: { env: { DB: db } } } as any)).text()
    expect(idx).toContain('/sitemap-tags.xml')
    const shard = await (await sitemapPart({ params: { part: 'tags' }, platform: { env: { DB: db } } } as any)).text()
    expect(shard).toContain('/tag/han')
    expect(shard).toContain('/tag/latin')
    expect(shard).toContain('/tag/%E6%B7%B7%E7%A8%AE%E5%AD%97')
    expect(shard).not.toContain('/tag/nushu')
  })
})
