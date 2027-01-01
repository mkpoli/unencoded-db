import { afterEach, expect, test } from 'bun:test'
import { gzipSync } from 'node:zlib'
import { composerDrawing, type GlyphStyle } from '$lib/composer'
import { openTestDb } from '$lib/server/testdb'
import { createPerson, startSession } from '$lib/server/people'
import { hashHex } from '$lib/server/image'
import { GET as glyph } from './+server'

// A record's first description, and a second one it states with a layout of its own.
const first = '⿰亻木', second = '⿱日木'
const layout = '{"0":[1,0,0,1,40,0]}'

function fixture() {
  const { db, raw } = openTestDb()
  raw.exec(`INSERT INTO entries(id, ids, created_by, created_at, updated_at) VALUES(2,'${first}','a','2026','2026');
    INSERT INTO claims(entry_id,position,key,kind,value,data) VALUES
      (2,0,'ids00001','ids','${first}',NULL),
      (2,1,'ids00002','ids','${second}','{"layout":${layout}}');`)
  const drawings = new Map<string, string>()
  const bucket = {
    get: async (name: string) => drawings.has(name) ? { text: async () => drawings.get(name)! } : null,
    put: async (name: string, value: string) => { drawings.set(name, value) },
  }
  const event = (query: string, token?: string) => ({ cookies: { get: () => token }, url: new URL(`https://example.test/api/glyph?${query}`), platform: { env: { DB: db, MEDIA: bucket } } }) as any
  const cache = async (name: string, style: GlyphStyle = 'sans', parts = false) => drawings.set(`glyphs/${composerDrawing(style, name.includes('\n') || parts, parts)}/${await hashHex(name)}.txt`, parts ? '<g data-part="0"/>' : 'M0 0')
  return { db, raw, event, cache }
}

const ask = (ids: string, layout = '', style: GlyphStyle = 'sans', parts = false) => `ids=${encodeURIComponent(ids)}&style=${style}&v=${encodeURIComponent(composerDrawing(style, Boolean(layout) || parts, parts))}${layout ? `&layout=${encodeURIComponent(layout)}` : ''}${parts ? '&parts=1' : ''}`

test('the first description of a visible record draws', async () => {
  const { event, cache } = fixture()
  await cache(first)
  const response = await glyph(event(ask(first)))
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ d: 'M0 0' })
})

test('parts=1 serves layered markup under its version and rejects bad parts params', async () => {
  const { event, cache } = fixture()
  await cache(first, 'sans', true)
  const response = await glyph(event(ask(first, '', 'sans', true)))
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ d: '<g data-part="0"/>' })
  // Mismatched version or unexpected parts value is refused.
  expect((await glyph(event(`${ask(first)}&parts=1`))).status).toBe(404)
  expect((await glyph(event(`${ask(first)}&parts=2`))).status).toBe(404)
})

test('another description the record states draws with its own layout', async () => {
  const { event, cache } = fixture()
  await cache(`${second}\n${layout}`)
  const response = await glyph(event(ask(second, layout)))
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ d: 'M0 0' })
  // The description alone is another drawing, and the record stores none without its layout.
  expect((await glyph(event(ask(second)))).status).toBe(404)
})

test('a layout the record does not store for the description does not draw', async () => {
  const { event, cache } = fixture()
  await cache(second)
  expect((await glyph(event(ask(second, '{"0":[1,0,0,1,-40,0]}')))).status).toBe(404)
})

test('a description no visible record states does not draw', async () => {
  const { event, raw, cache } = fixture()
  await cache('⿰木木')
  expect((await glyph(event(ask('⿰木木')))).status).toBe(404)
  raw.exec("UPDATE entries SET hidden_at = '2026'")
  expect((await glyph(event(ask(first)))).status).toBe(404)
  raw.exec("INSERT INTO entries(id, created_by, created_at, updated_at) VALUES(1,'a','2026','2026'); UPDATE entries SET hidden_at = NULL, merged_into = 1 WHERE id = 2")
  expect((await glyph(event(ask(first)))).status).toBe(404)
})

test('each face serves only its effective layout on a visible claim', async () => {
  const { event, cache, raw } = fixture()
  const serif = '{"1":[1,0,0,1,0,30]}'
  raw.prepare("UPDATE claims SET data = ? WHERE value = ?").run(
    `{"layout":{"shared":${layout},"faces":{"sans":{},"serif":${serif}}}}`, second,
  )
  await cache(second)
  await cache(`${second}\n${serif}`, 'serif')
  await cache(`${second}\n${layout}`, 'pen-writing')
  expect((await glyph(event(ask(second)))).status).toBe(200)
  expect((await glyph(event(ask(second, layout)))).status).toBe(404)
  expect((await glyph(event(ask(second, serif, 'serif')))).status).toBe(200)
  expect((await glyph(event(ask(second, layout, 'serif')))).status).toBe(404)
  expect((await glyph(event(ask(second, layout, 'pen-writing')))).status).toBe(200)
})

test('a temporarily unavailable object store returns a retryable status', async () => {
  const { event } = fixture()
  const request = event(ask(first))
  request.platform.env.MEDIA.get = async () => { throw new Error('temporarily unavailable') }
  const response = await glyph(request)
  expect(response.status).toBe(503)
  expect(response.headers.get('cache-control')).toBe('no-store')
})

// A record whose description is drawn from a file of the build alone, so no export is read. The
// file holds no outlines unless a test says otherwise.
function bundledFixture(assets: () => Promise<Response> = async () => new Response(gzipSync('{}'))) {
  const { raw, event } = fixture()
  raw.exec(`INSERT INTO entries(id, ids, created_by, created_at, updated_at) VALUES(3,'ㄍ','a','2026','2026');
    INSERT INTO claims(entry_id,position,key,kind,value,data) VALUES(3,0,'ids00003','ids','ㄍ',NULL);`)
  const request = event(ask('ㄍ'))
  const stored: string[] = []
  const put = request.platform.env.MEDIA.put
  request.platform.env.MEDIA.put = async (name: string, value: string) => { stored.push(name); await put(name, value) }
  request.platform.env.ASSETS = { fetch: assets }
  return { request, stored }
}

// The edge cache of the test: what was put, by address.
const scope = globalThis as unknown as { caches?: unknown }
const edge = () => {
  const kept = new Map<string, Response>()
  scope.caches = { default: { put: async (request: Request, response: Response) => { kept.set(request.url, response) } } }
  return kept
}
afterEach(() => { delete scope.caches })

test('a description the composer cannot draw is remembered at the edge for a short while, and never stored', async () => {
  const kept = edge()
  const { request, stored } = bundledFixture()
  const response = await glyph(request)
  expect(response.status).toBe(404)
  expect(response.headers.get('cache-control')).toBe('public, max-age=600')
  expect(await response.json()).toEqual({ undrawable: true })
  expect([...kept.keys()]).toEqual([request.url.href])
  const remembered = kept.get(request.url.href)!
  expect(remembered.status).toBe(404)
  expect(remembered.headers.get('cache-control')).toBe('public, max-age=600')
  expect(await remembered.json()).toEqual({ undrawable: true })
  expect(stored).toEqual([])
})

test('an edge cache that cannot be written still answers', async () => {
  scope.caches = { default: { put: async () => { throw new Error('unavailable') } } }
  const { request } = bundledFixture()
  expect((await glyph(request)).status).toBe(404)
})

test('storage that fails beside a drawing is retryable and never remembered', async () => {
  const kept = edge()
  // The composer draws on without the file and reports a missing part; the failed read decides.
  for (const assets of [async () => new Response(null, { status: 503 }), async () => { throw new Error('unavailable') }]) {
    const { request, stored } = bundledFixture(assets)
    const response = await glyph(request)
    expect(response.status).toBe(503)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(stored).toEqual([])
  }
  expect(kept.size).toBe(0)
})

test('an answer that is no drawing and no failure to draw is not remembered', async () => {
  const kept = edge()
  const { event, cache } = fixture()
  await cache('⿰木木')
  const refused = await glyph(event(ask('⿰木木')))
  expect(refused.status).toBe(404)
  expect(refused.headers.get('cache-control')).toBeNull()
  await cache(first)
  const drawn = await glyph(event(ask(first)))
  expect(drawn.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
  expect([...kept.keys()].filter(url => !url.includes('/r2-kept/'))).toEqual([])
})

test('a historical revision authorizes its own ids and layout, unless redacted', async () => {
  const { event, raw, cache } = fixture()
  const oldLayout = '{"0":[1,0,0,1,-20,0]}'
  const snapshot = JSON.stringify({
    description: null,
    radical: null,
    strokes: null,
    claims: [{ key: 'ids00002', kind: 'ids', value: second, data: { layout: JSON.parse(oldLayout) }, sightings: [], under: [] }],
  })
  raw.prepare("INSERT INTO revisions(id, entry_id, sighting_id, kind, rev, snapshot, actor, at) VALUES(99, 2, NULL, 'edit', 1, ?, 'a', '2026-01-01')").run(snapshot)
  await cache(`${second}\n${oldLayout}`)
  expect((await glyph(event(ask(second, oldLayout)))).status).toBe(404)
  const pastRes = await glyph(event(`${ask(second, oldLayout)}&rev=99`))
  expect(pastRes.status).toBe(200)
  expect(pastRes.headers.get('cache-control')).toBe('no-store')
  expect((await glyph(event(`${ask(second, '{"0":[1,0,0,1,-99,0]}')}&rev=99`))).status).toBe(404)
  expect((await glyph(event(`${ask(second, oldLayout)}&rev=bad`))).status).toBe(404)
  raw.exec("UPDATE revisions SET redacted_at = '2026-01-02' WHERE id = 99")
  expect((await glyph(event(`${ask(second, oldLayout)}&rev=99`))).status).toBe(404)
})

test('a character of a working set draws in its plain form, and only once its list was read', async () => {
  const { event, cache } = fixture()
  const listed = '⿰氵娥', unlisted = '⿰木木'
  for (const ids of [listed, unlisted]) await cache(ids)
  await cache(`${listed}\n${layout}`)
  const from = (address: string, fetch: (url: URL) => Promise<Response>) => {
    const request = event(address)
    request.platform.env.ASSETS = { fetch }
    return request
  }
  const failed = await glyph(from(ask(listed), async () => new Response(null, { status: 500 })))
  expect(failed.status).toBe(503)
  expect(failed.headers.get('cache-control')).toBe('no-store')
  const lists = async (url: URL) => new Response(url.pathname === '/irg-ws2024.tsv' ? `02128\t${listed}\t85\t13\tTC-7225\tactive\t\n` : '')
  const drawn = await glyph(from(ask(listed), lists))
  expect(drawn.status).toBe(200)
  expect(drawn.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
  expect((await glyph(from(ask(listed, layout), lists))).status).toBe(404)
  expect((await glyph(from(ask(unlisted), lists))).status).toBe(404)
})

test('a record that waits draws for its contributor and moderators alone, and is remembered nowhere', async () => {
  const { db, raw, event, cache } = fixture()
  await cache(first)
  const [maker, moderator, stranger] = await Promise.all([createPerson(db), createPerson(db), createPerson(db)])
  raw.exec(`UPDATE people SET role = 'moderator' WHERE id = '${moderator.id}';
    INSERT INTO checks(id, person, by, note, at) VALUES(1, '${maker.id}', '${moderator.id}', 'Sources', '2026');
    UPDATE entries SET hidden_at = '2026', check_id = 1 WHERE id = 2`)
  for (const person of [maker, moderator]) {
    const response = await glyph(event(ask(first), await startSession(db, person.id)))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
  }
  expect((await glyph(event(ask(first), await startSession(db, stranger.id)))).status).toBe(404)
  expect((await glyph(event(ask(first)))).status).toBe(404)
})
