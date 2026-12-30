import { createHash } from 'node:crypto'
import { afterEach, expect, test, spyOn } from 'bun:test'
import * as pixels from '$lib/server/pixels'
import { decode, encode } from 'fast-png'
import { LOCALE_COOKIE } from '$lib/i18n'
import { handle } from '../../hooks.server'
import { openTestDb } from '$lib/server/testdb'
import { mergeEntry, report } from '$lib/server/entries'
import { personOf } from '$lib/server/people'
import { MEDIA_MAX } from '$lib/limits'
import { PDF_SIDE } from '$lib/server/pdf'
import { imageObject, pdfOf } from '$lib/server/pdf.test'
import { FETCHES_MAX, PDF_PAGES_MAX } from './_tools.server'
import { GET, POST } from './+server'

const png = new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,10,0,0,0,10,8,6,0,0,0,0,0,0,0])
const ORIGIN = 'https://example.test'
const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })

// Every picture address answers the same small PNG unless a test says otherwise.
function pictures(answer: (url: string) => Response = () => new Response(png, { headers: { 'content-type': 'image/png' } })) {
  const asked: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    asked.push(String(input))
    agents.push(new Headers(init?.headers).get('user-agent'))
    return answer(String(input))
  }) as typeof fetch
  return asked
}
const agents: (string | null)[] = []

function fixture(bindings: Record<string, unknown> = {}) {
  const { db, raw } = openTestDb()
  const objects = new Map<string, Uint8Array>()
  // `weighs` makes the store report another size for its objects, and `opened` counts the ones read.
  const store = { weighs: null as number | null, opened: 0 }
  const MEDIA = {
    put: async (key: string, bytes: Uint8Array) => { objects.set(key, bytes) },
    get: async (key: string) => objects.has(key) ? { size: store.weighs ?? objects.get(key)!.byteLength, arrayBuffer: async () => { store.opened++; return objects.get(key)!.buffer } } : null,
  }
  let next = 1
  const defaultToken = 'f'.repeat(64)
  let seededAuth = false
  const ensureAuth = () => {
    if (seededAuth) return { authorization: `Bearer ${defaultToken}` }
    seededAuth = true
    const at = new Date().toISOString()
    raw.run("INSERT INTO people(id, name, atlas_sub, created_at) VALUES('testcmd00001', 'Test Commander', 'test-sub', ?)", [at])
    raw.run("INSERT INTO agent_clients(id, name, redirect_uris, created_at, used_at) VALUES('test-client', 'Test Client', '[]', ?, ?)", [at, at])
    raw.run('INSERT INTO agent_tokens(token_hash, client, person, created_at) VALUES(?, ?, ?, ?)', [createHash('sha256').update(defaultToken).digest('hex'), 'test-client', 'testcmd00001', at])
    return { authorization: `Bearer ${defaultToken}` }
  }
  // A request as the Worker receives it: through the hook, then the endpoint.
  const send = async (body: unknown, headers: Record<string, string> = {}) => {
    const request = new Request(`${ORIGIN}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })
    const event = {
      request, url: new URL(request.url), route: { id: '/mcp' }, params: {}, locals: {}, cookies: { get: () => undefined },
      platform: { env: { DB: db, MEDIA, ...bindings } }, getClientAddress: () => '127.0.0.1',
    }
    return handle({ event, resolve: (resolved: any) => POST(resolved) } as any)
  }
  const call = async (name: string, args: unknown, session?: string) => {
    const headers: Record<string, string> = { ...ensureAuth(), ...(session ? { 'mcp-session-id': session } : {}) }
    const response = await send({ jsonrpc: '2.0', id: next++, method: 'tools/call', params: { name, arguments: args } }, headers)
    const { result } = await response.json() as any
    return { failed: Boolean(result.isError), value: result.isError ? result.content[0].text : JSON.parse(result.content[0].text) }
  }
  const count = (table: string) => (raw.query(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n
  const connect = async () => (await send({ jsonrpc: '2.0', id: next++, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } } })).headers.get('mcp-session-id')!
  return { db, raw, objects, store, send, call, count, connect, ensureAuth }
}

const sighting = { place: 'A shop sign', url: 'https://example.test/sign' }

test('a connection is opened with the revision asked for and a token of its own', async () => {
  const { send, count } = fixture()
  const open = (protocolVersion: string) => send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion, capabilities: {}, clientInfo: { name: 'test', version: '1' } } })
  const first = await open('2025-06-18'), second = await open('2099-01-01')
  expect((await first.json() as any).result).toMatchObject({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'org.glyphatlas/rare-character-compendium' } })
  expect((await second.json() as any).result.protocolVersion).toBe('2025-11-25')
  expect(first.headers.get('mcp-session-id')).toMatch(/^[0-9a-f]{64}$/)
  expect(second.headers.get('mcp-session-id')).not.toBe(first.headers.get('mcp-session-id'))
  // Nothing is kept for a connection until it writes.
  expect(count('people')).toBe(0)
  expect(count('sessions')).toBe(0)
})

test('the protocol answers its own methods and refuses the rest', async () => {
  const { send } = fixture()
  expect((await send({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202)
  expect(await (await send({ jsonrpc: '2.0', id: 'a', method: 'ping' })).json()).toEqual({ jsonrpc: '2.0', id: 'a', result: {} })
  const { result } = await (await send({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).json() as any
  expect(result.tools.map((tool: { name: string }) => tool.name)).toEqual([
    'find_similar_records', 'search_records', 'get_record', 'list_tags', 'get_history',
    'add_record', 'add_sighting', 'edit_record', 'edit_sighting', 'edit_source', 'link_sightings',
    'remove_record', 'remove_sighting', 'move_sighting', 'split_sighting', 'merge_records', 'unmerge_record', 'add_comment', 'edit_source_alias', 'create_tag', 'edit_tag', 'restore_revision',
  ])
  expect(result.tools.every((tool: Record<string, unknown>) => !('run' in tool) && (tool.inputSchema as any).type === 'object')).toBe(true)
  expect((await (await send({ jsonrpc: '2.0', id: 3, method: 'resources/list' })).json() as any).error.code).toBe(-32601)
  expect((await (await send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'drop_everything' } })).json() as any).error.code).toBe(-32602)
  expect((await send('{')).status).toBe(400)
  expect((await send([{ jsonrpc: '2.0', id: 5, method: 'ping' }])).status).toBe(400)
  expect((await send({ jsonrpc: '2.0', id: 6, method: 'ping' }, { 'mcp-protocol-version': '2024-11-05' })).status).toBe(400)
})

test('a page of another site cannot post here', async () => {
  const { send, call, count, ensureAuth } = fixture()
  const add = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'add_record', arguments: { ids: ['⿰山東'], sightings: [sighting] } } }
  expect((await send(add, { origin: 'https://evil.example' })).status).toBe(403)
  // A body a browser sends without asking first is a form's, and stops at the site's own rule for forms.
  expect((await send(add, { 'content-type': 'text/plain' })).status).toBe(403)
  expect((await send(add, { 'content-type': 'application/xml' })).status).toBe(415)
  expect(count('entries')).toBe(0)
  expect((await send(add, { origin: ORIGIN, ...ensureAuth() })).status).toBe(200)
  expect(count('entries')).toBe(1)
  expect((await call('get_record', { record: '1' })).failed).toBe(false)
})

test('a record is added with its claims, sightings and fetched pictures', async () => {
  const { call, raw, objects, count } = fixture()
  const asked = pictures()
  const added = await call('add_record', {
    ids: ['⿰山東', '⿰山⿻日木'], description: 'On a shop sign.',
    meanings: [{ text: 'mountain pass', evidence: [2] }],
    readings: [{ text: 'tōge', doculect: 'ja', meanings: [1], evidence: [1, 2] }],
    creators: [{ name: '陸貫一', evidence: [2] }],
    encodings: [{ charset: 'unicode', code: 'U+5D20' }],
    documents: [{ doc: 'l2/25-056', page: '12' }],
    related: [{ character: '峠', relationship: 'variant', difference: 'right side', readings: [1] }],
    categories: ['kokuji'], tags: ['han', 'signage'],
    sightings: [
      { ...sighting, pictures: [{ url: 'https://img.example/sign.png', marks: [[1, 1, 6, 6]] }] },
      { place: 'A dictionary', title: 'Book', author: 'Someone', report_date: '1936', page: '12', types: ['definition', 'reading'], contexts: ['running_text', 'heading'], vias: [{ url: 'https://example.test/post/1', author: '@poster', publisher: 'X', report_date: '2026-11-14', container: null, source_kind: null, publication_kind: null, volume: null, number: null, quote: '書影 p. 3' }] },
    ],
  })
  expect(added).toEqual({ failed: false, value: { id: 1, code: 'R+0001', url: `${ORIGIN}/R+0001`, warnings: [expect.stringContaining('could not be read')] } })
  expect(asked).toEqual(['https://img.example/sign.png'])
  // Some image hosts refuse a request without one.
  expect(agents.at(-1)).toBe(`GlyphAtlasRare/1.0 (+${ORIGIN}/mcp)`)
  expect(objects.size).toBe(1)
  expect(raw.query('SELECT ids, status, sightings, first_year FROM entries').get()).toEqual({ ids: '⿰山東', status: 'encoded', sightings: 2, first_year: '1936' })
  expect(raw.query('SELECT box, image_w FROM sighting_media').get()).toEqual({ box: '[[1,1,6,6]]', image_w: 10 })
  const claims = raw.query('SELECT key, kind, value, sightings, under FROM claims ORDER BY position').all() as { key: string; kind: string; value: string; sightings: string; under: string }[]
  expect(claims.map(claim => [claim.kind, claim.value])).toEqual([['ids', '⿰山東'], ['ids', '⿰山⿻日木'], ['reading', 'tōge'], ['meaning', 'mountain pass'], ['encoding', 'U+5D20'], ['document', 'L2/25-056'], ['relation', '峠'], ['tag', 'kokuji'], ['tag', 'han'], ['tag', 'signage'], ['creator', '陸貫一']])
  const of = (kind: string) => claims.find(claim => claim.kind === kind)!
  expect(JSON.parse(of('meaning').sightings)).toEqual([2])
  expect(JSON.parse(of('reading').sightings)).toEqual([1, 2])
  expect(JSON.parse(of('reading').under)).toEqual([of('meaning').key])
  expect(JSON.parse(of('relation').under)).toEqual([of('reading').key])
  expect(count('sighting_vias')).toBe(1)
  expect(raw.query('SELECT quote FROM sighting_vias').get()).toEqual({ quote: '書影 p. 3' })
  expect(raw.query("SELECT kind FROM revisions ORDER BY id").all()).toEqual([{ kind: 'create' }, { kind: 'sighting' }, { kind: 'sighting' }])

  const read = await call('get_record', { record: 'R+0001' })
  expect(read.value).toMatchObject({
    id: 1, status: 'encoded', description: 'On a shop sign.',
    sightings: [
      { id: 1, place: 'A shop sign', pictures: [{ url: expect.stringMatching(/^https:\/\/example\.test\/media\/v2\/[a-f0-9]{64}\.png$/), width: 10, height: 10, marks: [[1, 1, 6, 6]] }] },
      { id: 2, title: 'Book', contexts: ['running_text', 'heading'], types: ['definition', 'reading'], vias: [{ url: 'https://example.test/post/1', author: '@poster', quote: '書影 p. 3' }] },
    ],
  })
  expect(read.value.claims.find((claim: { kind: string }) => claim.kind === 'reading')).toMatchObject({ value: 'tōge', data: { doculect: 'ja' }, evidence: [1, 2] })
  expect(read.value.claims.find((claim: { kind: string }) => claim.kind === 'document')).toMatchObject({ value: 'L2/25-056', data: { page: '12' } })
})

test('a form that cannot be described is added without ids', async () => {
  const { call, raw } = fixture()
  const added = await call('add_record', { tags: ['sawndip'], sightings: [sighting] })
  expect(added.failed).toBe(false)
  expect(raw.query('SELECT ids FROM entries').all()).toEqual([{ ids: null }])
  expect(raw.query("SELECT count(*) AS n FROM claims WHERE kind = 'ids'").get()).toEqual({ n: 0 })
  expect((await call('get_record', { record: 1 })).value.claims.map((c: { kind: string; value: string }) => [c.kind, c.value])).toEqual([['tag', 'sawndip']])
  expect(await call('add_record', { ids: [], sightings: [sighting] })).toMatchObject({ failed: true })
})

test('a new record is filed under its script tag, and under han when it names none', async () => {
  const { call } = fixture()
  const tagsOf = async (record: number) => (await call('get_record', { record })).value.claims.filter((c: { kind: string }) => c.kind === 'tag').map((c: { value: string }) => c.value)
  await call('add_record', { ids: ['⿰山東'], sightings: [sighting] })
  expect(await tagsOf(1)).toEqual(['han'])
  await call('add_record', { ids: ['⿰山西'], tags: ['#nom'], sightings: [sighting] })
  expect(await tagsOf(2)).toEqual(['nom'])
  await call('add_record', { ids: ['⿰山南'], tags: ['大陸'], sightings: [sighting] })
  expect(await tagsOf(3)).toEqual(['大陸', 'han'])
  expect(await call('add_record', { ids: ['⿰山北'], script: 'nom', sightings: [sighting] })).toMatchObject({ failed: true, value: expect.stringContaining('script is a tag now') })
})

test('write tools require OAuth bearer authentication, while read tools stay open', async () => {
  const { send, count, connect } = fixture()
  const session = await connect()
  const add = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'add_record', arguments: { ids: ['⿰山東'], sightings: [sighting] } } }
  for (const headers of [{}, { 'mcp-session-id': session }] as Record<string, string>[]) {
    const refused = await send(add, headers)
    expect(refused.status).toBe(401)
    expect(refused.headers.get('www-authenticate')).toBe(`Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`)
  }
  expect(count('entries')).toBe(0)
  expect(count('people')).toBe(0)
  expect(count('sessions')).toBe(0)
  // Read-only tools remain callable without authentication.
  expect((await send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'search_records', arguments: {} } })).status).toBe(200)
  expect((await send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_tags', arguments: {} } })).status).toBe(200)
})

test('what cannot be saved is refused whole', async () => {
  const { call, count, objects } = fixture()
  const asked = pictures(url => url.endsWith('.txt') ? new Response('not a picture') : url.endsWith('.gone') ? new Response('', { status: 404 }) : new Response(png))
  const refused = async (args: Record<string, unknown>) => { const answer = await call('add_record', { ids: ['⿰山東'], sightings: [sighting], ...args }); expect(answer.failed).toBe(true); return answer.value as string }
  expect(await refused({ sightings: [] })).toContain('at least one sighting')
  expect(await refused({ sightings: [{ place: 'A sign' }] })).toContain('Sighting 1')
  expect(await refused({ sightings: Array(6).fill(sighting) })).toContain('up to 5')
  expect(await refused({ ids: ['⿰山'] })).toContain('Not an ideographic description sequence')
  expect(await refused({ ids: ['峠'] })).toContain('Not an ideographic description sequence')
  expect(await refused({ sightings: [{ ...sighting, url: 'javascript:alert(1)' }] })).toContain('http')
  expect(await refused({ sightings: [{ ...sighting, contexts: ['billboard'] }] })).toContain('contexts is one of')
  expect(await refused({ sightings: [{ ...sighting, types: ['proof'] }] })).toContain('types is one of')
  expect(await refused({ meanings: [{ text: 'pass', evidence: [2] }] })).toContain('from 1 to 1')
  expect(await refused({ readings: [{ text: 'tōge', meanings: [1] }] })).toContain('from 1 to 0')
  expect(await refused({ related: [{ character: '峠', relationship: 'cousin' }] })).toContain('relationship is one of')
  expect(await refused({ categories: ['poetry'] })).toContain('categories is one of')
  expect(await refused({ encodings: [{ charset: '', code: 'U+5D20' }] })).toContain('character set')
  expect(await refused({ documents: [{ doc: 'not-a-doc' }] })).toContain('L2')
  expect(await refused({ ivd: 'U+4E00' })).toContain('IVD')
  // A picture that fails after another was fetched leaves neither behind.
  expect(await refused({ sightings: [{ ...sighting, pictures: [{ url: 'https://img.example/a.png' }, { url: 'https://img.example/b.txt' }] }] })).toContain('b.txt')
  expect(await refused({ sightings: [{ ...sighting, pictures: [{ url: 'https://img.example/c.gone' }] }] })).toContain('404')
  expect(await refused({ sightings: [{ ...sighting, pictures: [{ url: 'ftp://img.example/a.png' }] }] })).toContain('http')
  expect(await refused({ sightings: [{ ...sighting, pictures: [{ url: 'https://img.example/a.png', marks: [[0, 0, 2, 2]] }] }] })).toContain('10 × 10')
  expect(asked).not.toContain('ftp://img.example/a.png')
  expect(count('entries')).toBe(0)
  expect(count('people')).toBe(1)
  expect(objects.size).toBe(0)
})

test('a PDF address is kept as a picture of the page asked for', async () => {
  const { call, objects } = fixture()
  const pdf = pdfOf([[600, 300], [200, 400]])
  const asked = pictures(url => url.includes('.pdf') ? new Response(pdf, { headers: { 'content-type': 'application/pdf' } }) : new Response(png))
  const added = await call('add_record', { ids: ['⿰山東'], sightings: [{ place: 'A leaflet', pictures: [
    { url: 'https://img.example/leaflet.pdf', marks: [[100, 100, 200, 200]] },
    { url: 'https://img.example/leaflet.pdf', page: 2 },
  ] }] })
  expect(added.failed).toBe(false)
  // Each page is fetched for itself, and neither keeps the PDF.
  expect(asked).toHaveLength(2)
  expect([...objects.keys()].every(key => key.endsWith('.webp'))).toBe(true)
  expect((await call('get_record', { record: 1 })).value.sightings[0].pictures).toMatchObject([
    { url: expect.stringMatching(/\.webp$/), width: PDF_SIDE, height: PDF_SIDE / 2, marks: [[100, 100, 200, 200]] },
    { url: expect.stringMatching(/\.webp$/), width: PDF_SIDE / 2, height: PDF_SIDE },
  ])
  const refused = async (picture: Record<string, unknown>) => (await call('add_sighting', { record: 1, pictures: [picture] })).value as string
  expect(await refused({ url: 'https://img.example/leaflet.pdf', page: 3 })).toContain('Page 3')
  expect(await refused({ url: 'https://img.example/leaflet.pdf', page: 0 })).toContain('counted from 1')
  expect(await refused({ url: 'https://img.example/sign.png', page: 1 })).toContain('not one')
  // An address ending like a page mark is its own address, and a call draws a bounded number of pages.
  const both = await call('add_sighting', { record: 1, pictures: [{ url: 'https://img.example/leaflet.pdf#page=2' }, { url: 'https://img.example/leaflet.pdf', page: 2 }] })
  expect(both.failed).toBe(false)
  expect((await call('get_record', { record: 1 })).value.sightings[1].pictures).toMatchObject([{ width: PDF_SIDE }, { height: PDF_SIDE }])
  const many = Array.from({ length: PDF_PAGES_MAX + 1 }, (_, index) => ({ url: `https://img.example/${index}.pdf` }))
  expect((await call('add_sighting', { record: 1, pictures: many })).value).toContain(`up to ${PDF_PAGES_MAX} PDF pages`)
  expect(await refused({ url: 'https://img.example/leaflet.pdf', marks: [[0, 0, 2, 2]] })).toContain(`${PDF_SIDE} × ${PDF_SIDE / 2}`)
  // A range of pages is one picture a page.
  const ranged = await call('add_sighting', { record: 1, pictures: [{ url: 'https://img.example/leaflet.pdf', pages: '1-2' }] })
  expect(ranged.failed).toBe(false)
  expect((await call('get_record', { record: 1 })).value.sightings[2].pictures).toMatchObject([{ width: PDF_SIDE, height: PDF_SIDE / 2 }, { width: PDF_SIDE / 2, height: PDF_SIDE }])
  expect(await refused({ url: 'https://img.example/leaflet.pdf', pages: '2-3' })).toContain('Page 3')
  expect(await refused({ url: 'https://img.example/leaflet.pdf', pages: 'all' })).toContain('counted from 1')
  expect(await refused({ url: 'https://img.example/leaflet.pdf', pages: '1-2', page: 1 })).toContain('not both')
  expect(await refused({ url: 'https://img.example/leaflet.pdf', pages: '1-2', marks: [[100, 100, 200, 200]] })).toContain('one page')
  // A page scanned to a large JPEG 2000 image is refused before it is drawn.
  pictures(() => new Response(pdfOf([[600, 300]], [imageObject(3433, 2706, '/JPXDecode')]), { headers: { 'content-type': 'application/pdf' } }))
  expect(await refused({ url: 'https://img.example/scan.pdf' })).toContain('JPEG 2000 image of 3433 × 2706 pixels')
}, 60_000)

test('a picture larger than the limit is not read to its end', async () => {
  const { call, count, objects } = fixture()
  const add = () => call('add_record', { ids: ['⿰山東'], sightings: [{ place: 'A sign', pictures: [{ url: 'https://img.example/huge.png' }] }] })
  pictures(() => new Response(png, { headers: { 'content-length': String(17 * 1024 * 1024) } }))
  expect(await add()).toMatchObject({ failed: true, value: expect.stringContaining('too large') })
  // With no length stated, the body is counted as it arrives and dropped once it passes the limit.
  let sent = 0, cancelled = false
  pictures(() => new Response(new ReadableStream<Uint8Array>({
    pull(controller) { sent++; controller.enqueue(new Uint8Array(1024 * 1024)) },
    cancel() { cancelled = true },
  })))
  expect(await add()).toMatchObject({ failed: true, value: expect.stringContaining('too large') })
  expect(sent).toBeGreaterThan(16)
  expect(sent).toBeLessThan(20)
  expect(cancelled).toBe(true)
  expect(count('entries')).toBe(0)
  expect(objects.size).toBe(0)
})

test('one call fetches a bounded number of pictures and follows a few redirects', async () => {
  const { call, count } = fixture()
  let from = 0
  const remote = (n: number) => Array.from({ length: n }, () => ({ url: `https://img.example/${from++}.png` }))
  let asked = pictures()
  expect(await call('add_record', { ids: ['⿰山東'], sightings: [{ place: 'A', pictures: remote(6) }, { place: 'B', pictures: remote(FETCHES_MAX - 5) }] })).toMatchObject({ failed: true, value: expect.stringContaining(`up to ${FETCHES_MAX}`) })
  expect(asked).toHaveLength(FETCHES_MAX)
  expect(await call('add_sighting', { record: 1, pictures: remote(FETCHES_MAX + 1) })).toMatchObject({ failed: true })
  expect(count('entries')).toBe(0)

  const hop = (to: string) => new Response(null, { status: 302, headers: { location: to } })
  asked = pictures(url => url.endsWith('/a') ? hop('/b') : url.endsWith('/b') ? hop('https://cdn.example/c.png') : new Response(png))
  expect((await call('add_record', { ids: ['⿰山東'], sightings: [{ place: 'A', pictures: [{ url: 'https://img.example/a' }] }] })).failed).toBe(false)
  expect(asked).toEqual(['https://img.example/a', 'https://img.example/b', 'https://cdn.example/c.png'])
  asked = pictures(url => hop(`${url}x`))
  expect(await call('add_sighting', { record: 1, pictures: [{ url: 'https://img.example/loop' }] })).toMatchObject({ failed: true, value: expect.stringContaining('302') })
  expect(asked).toHaveLength(4)
  asked = pictures(() => hop('file:///etc/passwd'))
  expect((await call('add_sighting', { record: 1, pictures: [{ url: 'https://img.example/a' }] })).failed).toBe(true)
  expect(asked).toEqual(['https://img.example/a'])
  expect(count('sightings')).toBe(1)
})

test('a sighting is added to a record, with a picture the site already shows', async () => {
  const { call, db, raw, count, store } = fixture()
  const asked = pictures()
  await call('add_record', { ids: ['⿰山東'], sightings: [{ place: 'A sign', pictures: [{ url: 'https://img.example/sign.png' }] }] })
  await call('add_record', { ids: ['⿰山西'], sightings: [sighting] })
  const shown = (await call('get_record', { record: 1 })).value.sightings[0].pictures[0].url as string
  const added = await call('add_sighting', { record: 'R+0002', place: 'The same sign', pictures: [{ url: shown }], original_date: '1920' })
  expect(added).toEqual({ failed: false, value: { record: { id: 2, code: 'R+0002', url: `${ORIGIN}/R+0002` }, sighting: 3 } })
  expect(asked).toEqual(['https://img.example/sign.png'])
  expect(raw.query('SELECT sightings, first_year, cover_key IS NOT NULL AS covered FROM entries WHERE id = 2').get()).toEqual({ sightings: 2, first_year: '1920', covered: 1 })

  expect(await call('add_sighting', { record: 2, place: 'Nowhere' })).toMatchObject({ failed: true, value: expect.stringContaining('picture or a link') })
  expect(await call('add_sighting', { record: 9, url: 'https://example.test/x' })).toMatchObject({ failed: true, value: expect.stringContaining('does not exist') })
  expect(await call('add_sighting', { record: 2, url: 'https://example.test/x', pictures: [{ url: `${ORIGIN}/media/v2/${'0'.repeat(64)}.png` }] })).toMatchObject({ failed: true, value: expect.stringContaining('No picture') })
  // A picture of the site's own that would not fit the call is refused before it is read.
  const before = store.opened
  store.weighs = 40 * 1024 * 1024
  expect(await call('add_sighting', { record: 2, pictures: [{ url: shown }] })).toMatchObject({ failed: true, value: expect.stringContaining('too large') })
  expect(store.opened).toBe(before)
  store.weighs = null
  const moderator = (raw.query('SELECT id FROM people LIMIT 1').get() as { id: string }).id
  await mergeEntry(db, 2, 1, { actor: moderator, ip: null }, null)
  expect(await call('add_sighting', { record: 2, url: 'https://example.test/x' })).toMatchObject({ failed: true, value: expect.stringContaining('R+0001') })
  expect((await call('get_record', { record: 2 })).value).toEqual({ id: 2, code: 'R+0002', url: `${ORIGIN}/R+0002`, merged_into: { id: 1, code: 'R+0001', url: `${ORIGIN}/R+0001` } })
  expect(count('sightings')).toBe(3)
})

test('a single character finds one encoded form across source-specific abbreviations', async () => {
  const { call } = fixture()
  const added = await call('add_record', {
    encodings: [{ charset: 'unicode', code: 'U+5E7F' }],
    related: [
      { character: '廉', relationship: 'variant', evidence: [1] },
      { character: '廣', relationship: 'variant', evidence: [2] },
    ],
    sightings: [sighting, { ...sighting, url: 'https://example.test/second' }],
  })
  expect(added.failed).toBe(false)
  await call('add_record', { ids: ['⿸广農'], sightings: [sighting] })
  const { claims, sightings } = (await call('get_record', { record: added.value.id })).value
  expect(claims.filter((claim: { kind: string }) => claim.kind === 'relation')).toMatchObject([
    { value: '廉', evidence: [sightings[0].id] },
    { value: '廣', evidence: [sightings[1].id] },
  ])
  expect((await call('find_similar_records', { ids: '广' })).value).toMatchObject({
    same: [{ id: 1, ids: null }],
    similar: [{ id: 2, ids: '⿸广農' }],
  })
  expect((await call('find_similar_records', { ids: '廉' })).value.same).toEqual([])
})

test('a supplementary compatibility character keeps its own Unicode code in a lookup', async () => {
  const { call } = fixture()
  const ids = String.fromCodePoint(0x2f800)
  await call('add_record', { encodings: [{ charset: 'unicode', code: 'U+2f800' }], sightings: [sighting] })
  expect((await call('find_similar_records', { ids })).value.same).toMatchObject([{ id: 1 }])
  expect((await call('find_similar_records', { ids: ids.normalize('NFC') })).value.same).toEqual([])
})

test('records are found by description, by word and by parts', async () => {
  const { call } = fixture()
  await call('add_record', { ids: ['⿰山東'], readings: [{ text: 'tōge' }], sightings: [sighting] })
  await call('add_record', { ids: ['⿱山東'], sightings: [{ ...sighting, title: 'Gazetteer' }] })
  await call('add_record', { ids: ['⿰氵西'], sightings: [sighting] })
  expect((await call('find_similar_records', { ids: '⿰山東' })).value).toEqual({
    same: [{ id: 1, code: 'R+0001', url: `${ORIGIN}/R+0001`, ids: '⿰山東' }],
    similar: [{ id: 2, code: 'R+0002', url: `${ORIGIN}/R+0002`, ids: '⿱山東' }],
  })
  expect((await call('find_similar_records', { ids: '⿰木木' })).value).toEqual({ same: [], similar: [] })
  expect((await call('find_similar_records', {})).failed).toBe(true)
  const ids = async (args: Record<string, unknown>) => ((await call('search_records', args)).value.records as { id: number }[]).map(found => found.id)
  expect(await ids({ query: 'gazetteer' })).toEqual([2])
  expect(await ids({ query: 'tōge' })).toEqual([1])
  expect(await ids({ query: '⿰氵西' })).toEqual([3])
  expect((await ids({})).sort()).toEqual([1, 2, 3])
  const first = (await call('search_records', { limit: 2 })).value
  expect(first.records).toHaveLength(2)
  expect((await call('search_records', { limit: 2, after: first.next })).value.records).toHaveLength(1)
  expect((await call('search_records', { query: Array.from({ length: 21 }, (_, i) => `w${i}`).join(' ') })).failed).toBe(true)
})

test('writes keep to the rate limit and to a pause, and reads go on', async () => {
  let allowed = 2
  const limited = fixture({ ADDS: { limit: async () => ({ success: allowed-- > 0 }) } })
  // Three sightings take three adds, and the window has two. Nothing is fetched for a call that is turned away.
  const asked = pictures()
  const pictured = { place: 'A sign', pictures: [{ url: 'https://img.example/sign.png' }] }
  expect(await limited.call('add_record', { ids: ['⿰山東'], sightings: [pictured, pictured, pictured] })).toMatchObject({ failed: true, value: expect.stringContaining('Wait a moment') })
  expect(asked).toEqual([])
  expect(limited.count('entries')).toBe(0)
  expect((await limited.call('add_record', { ids: ['⿰山東'], sightings: [sighting] })).failed).toBe(true)
  expect((await limited.call('search_records', {})).failed).toBe(false)

  const paused = fixture({ WRITES_PAUSED: '1' })
  expect(await paused.call('add_record', { ids: ['⿰山東'], sightings: [sighting] })).toMatchObject({ failed: true, value: expect.stringContaining('paused') })
  expect(await paused.call('add_sighting', { record: 1, url: 'https://example.test/x' })).toMatchObject({ failed: true, value: expect.stringContaining('paused') })
  expect((await paused.call('search_records', {})).failed).toBe(false)
})

test('a banned name cannot write through its connection', async () => {
  const { call, raw, count, connect } = fixture()
  const token = await connect()
  await call('add_record', { ids: ['⿰山東'], sightings: [sighting] }, token)
  raw.exec("UPDATE people SET banned_at = '2026-11-16T00:00:00.000Z'")
  const asked = pictures()
  expect(await call('add_record', { ids: ['⿰山西'], sightings: [{ place: 'A sign', pictures: [{ url: 'https://img.example/sign.png' }] }] }, token)).toMatchObject({ failed: true, value: expect.stringContaining('no longer save') })
  expect(asked).toEqual([])
  expect(count('entries')).toBe(1)
})

test('a record is edited field by field, against the revision read', async () => {
  const { call, raw } = fixture()
  pictures()
  await call('add_record', {
    ids: ['⿰身花'], meanings: [{ text: 'manners', evidence: [1] }], readings: [{ text: 'しつけ', doculect: 'ja', meanings: [1], evidence: [1] }],
    categories: ['kokuji'], sightings: [sighting],
  })
  const read = (await call('get_record', { record: 1 })).value
  expect(read.rev).toBe(1)
  const meaning = read.claims.find((claim: { kind: string }) => claim.kind === 'meaning')
  // Only the codes change; the readings, meanings and their evidence stay.
  expect(await call('edit_record', { record: 'R+0001', rev: 1, encodings: [{ charset: 'unicode', code: 'U+2C9E7' }], summary: 'Encoded as U+2C9E7.' })).toEqual({ failed: false, value: { record: { id: 1, code: 'R+0001', url: `${ORIGIN}/R+0001` }, rev: 2 } })
  const after = (await call('get_record', { record: 1 })).value
  expect(after.rev).toBe(2)
  expect(after.claims.filter((claim: { kind: string }) => claim.kind !== 'encoding')).toEqual(read.claims)
  expect(after.claims.find((claim: { kind: string }) => claim.kind === 'encoding')).toMatchObject({ value: 'U+2C9E7', data: { charset: 'unicode' } })
  expect(raw.query("SELECT summary FROM revisions WHERE kind = 'edit'").get()).toEqual({ summary: 'Encoded as U+2C9E7.' })
  // An edit against the revision before is refused and names the one to read.
  expect(await call('edit_record', { record: 1, rev: 1, description: 'Stale.' })).toMatchObject({ failed: true, value: expect.stringContaining('rev 2') })
  // A list replaces the record's: a row that repeats one keeps its evidence, a changed row continues one by its key.
  expect((await call('edit_record', { record: 1, rev: 2, meanings: [{ key: meaning.key, text: 'discipline' }, { text: 'upbringing' }], readings: [{ text: 'しつけ', doculect: 'ja' }] })).failed).toBe(false)
  const claims = (await call('get_record', { record: 1 })).value.claims as { key: string; kind: string; value: string; evidence: number[]; under?: string[] }[]
  const sightingId = read.sightings[0].id
  expect(claims.filter(claim => claim.kind === 'meaning').map(claim => [claim.key === meaning.key, claim.value, claim.evidence])).toEqual([[true, 'discipline', [sightingId]], [false, 'upbringing', []]])
  expect(claims.find(claim => claim.kind === 'reading')).toMatchObject({ value: 'しつけ', evidence: [sightingId], under: [meaning.key] })
  expect(claims.some(claim => claim.kind === 'tag' && claim.value === 'kokuji')).toBe(true)
  // Evidence names the record's own sightings by id.
  expect(await call('edit_record', { record: 1, rev: 3, meanings: [{ text: 'x', evidence: [999] }] })).toMatchObject({ failed: true, value: expect.stringContaining(`by id: ${sightingId}`) })
  expect(await call('edit_record', { record: 1, rev: 3, ids: [] })).toMatchObject({ failed: true })
  expect(await call('edit_record', { record: 9, rev: 1, description: 'x' })).toMatchObject({ failed: true, value: expect.stringContaining('does not exist') })
})

test('a sighting is edited field by field, keeping or replacing its pictures', async () => {
  const { call, objects } = fixture()
  const asked = pictures()
  await call('add_record', { ids: ['⿰舟覽'], sightings: [{ place: 'A page', title: 'Book', report_date: '1816', quotes: [{ text: '⿰舟覽を解' }], vias: [{ url: 'https://x.example/1', author: '@poster' }], pictures: [{ url: 'https://img.example/page.png', marks: [[1, 1, 6, 6]] }] }] })
  const read = (await call('get_record', { record: 1 })).value.sightings[0]
  expect(read.rev).toBe(1)
  // Fields left out stay, the picture is untouched and nothing more is fetched.
  expect(await call('edit_sighting', { record: 1, sighting: read.id, rev: 1, note: 'Cursive; the right side is read as 覽.', author: 'Someone' })).toMatchObject({ failed: false, value: { sighting: read.id, rev: 2 } })
  let now = (await call('get_record', { record: 1 })).value.sightings[0]
  expect(now).toMatchObject({ rev: 2, title: 'Book', author: 'Someone', report_date: '1816', note: 'Cursive; the right side is read as 覽.', quotes: read.quotes, vias: read.vias, pictures: read.pictures })
  expect(asked).toHaveLength(1)
  // A held picture is kept by its address with new marks, and a new one is fetched after it.
  expect((await call('edit_sighting', { record: 1, sighting: read.id, rev: 2, pictures: [{ url: read.pictures[0].url, marks: [[2, 2, 5, 5]] }, { url: 'https://img.example/other.png' }] })).failed).toBe(false)
  now = (await call('get_record', { record: 1 })).value.sightings[0]
  expect(now.pictures.map((picture: { marks: number[][] }) => picture.marks)).toEqual([[[2, 2, 5, 5]], []])
  expect(now.pictures[0].url).toBe(read.pictures[0].url)
  expect(asked).toHaveLength(2)
  expect(objects.size).toBe(1)
  // A cleared field is cleared, and a sighting left with no picture, link or place is refused.
  expect((await call('edit_sighting', { record: 1, sighting: read.id, rev: 3, title: '' })).failed).toBe(false)
  expect((await call('get_record', { record: 1 })).value.sightings[0].title).toBeNull()
  expect(await call('edit_sighting', { record: 1, sighting: read.id, rev: 4, pictures: [], vias: [], place: '' })).toMatchObject({ failed: true, value: expect.stringContaining('picture or a link') })
  expect(await call('edit_sighting', { record: 1, sighting: read.id, rev: 1, note: 'Stale.' })).toMatchObject({ failed: true, value: expect.stringContaining('rev 4') })
  expect(await call('edit_sighting', { record: 1, sighting: 999, rev: 1 })).toMatchObject({ failed: true, value: expect.stringContaining(`Its sightings: ${read.id}`) })
})

test('a sighting says how close it is to the original, and an edit keeps it until it is cleared', async () => {
  const { call, raw } = fixture()
  expect((await call('add_record', { ids: ['⿰舟覽'], sightings: [{ ...sighting, closeness: 'primary' }, { place: 'A dictionary', url: 'https://example.test/dict', closeness: 'secondary_uncited' }] })).failed).toBe(false)
  expect(raw.query('SELECT closeness FROM sightings ORDER BY id').all()).toEqual([{ closeness: 'primary' }, { closeness: 'secondary_uncited' }])
  expect((await call('add_sighting', { record: 1, url: 'https://example.test/chat', closeness: 'memory' })).failed).toBe(false)
  const read = (await call('get_record', { record: 1 })).value.sightings
  expect(read.map((item: { closeness: string | null }) => item.closeness)).toEqual(['primary', 'secondary_uncited', 'memory'])
  expect((await call('edit_sighting', { record: 1, sighting: read[1].id, rev: 1, note: 'Checked.' })).failed).toBe(false)
  expect((await call('get_record', { record: 1 })).value.sightings[1].closeness).toBe('secondary_uncited')
  expect((await call('edit_sighting', { record: 1, sighting: read[1].id, rev: 2, closeness: 'secondary_cited' })).failed).toBe(false)
  expect((await call('edit_sighting', { record: 1, sighting: read[0].id, rev: 1, closeness: '' })).failed).toBe(false)
  expect(raw.query('SELECT closeness FROM sightings ORDER BY id').all()).toEqual([{ closeness: null }, { closeness: 'secondary_cited' }, { closeness: 'memory' }])
  expect(await call('add_sighting', { record: 1, url: 'https://example.test/other', closeness: 'tertiary' })).toMatchObject({ failed: true, value: expect.stringContaining('closeness is one of: primary, secondary_cited, secondary_uncited, memory') })
})

test('an agent\'s edit keeps the pictures of the chain, which it cannot send', async () => {
  const { call, raw } = fixture()
  pictures()
  await call('add_record', { ids: ['⿰舟覽'], sightings: [{ ...sighting, vias: [{ author: '甲', container: '某討論羣', publisher: 'QQ', quote: '文' }] }] })
  const read = (await call('get_record', { record: 1 })).value.sightings[0]
  raw.run("INSERT INTO sighting_via_media VALUES (?, 0, 0, 'shot.png', 'image/png', 10, 10, 'shot-t.png')", [read.id])
  const held = async () => (await call('get_record', { record: 1 })).value.sightings[0].vias.map((via: { author: string; pictures: { url: string }[] }) => [via.author, via.pictures.map(picture => picture.url.split('/').pop())])
  expect(await held()).toEqual([['甲', ['shot.png']]])
  expect((await call('edit_sighting', { record: 1, sighting: read.id, rev: 1, note: 'Checked.' })).failed).toBe(false)
  expect(await held()).toEqual([['甲', ['shot.png']]])
  // A via given anew is the agent's text; the one with the picture stays beside it.
  expect((await call('edit_sighting', { record: 1, sighting: read.id, rev: 2, vias: [{ author: '乙', publisher: 'QQ' }] })).failed).toBe(false)
  expect(await held()).toEqual([['乙', []], ['甲', ['shot.png']]])
})

test('an edit matches rows as the claims store them, and keeps the one of two equal pictures its marks name', async () => {
  const { call } = fixture()
  pictures()
  await call('add_record', {
    ids: ['⿰山東'], meanings: [{ text: 'café', evidence: [1] }], readings: [{ text: 'x', meanings: [1] }],
    sightings: [{ place: 'A page', pictures: [{ url: 'https://img.example/a.png', marks: [[1, 1, 4, 4]] }, { url: 'https://img.example/a.png', marks: [[2, 2, 5, 5]] }] }],
  })
  const read = (await call('get_record', { record: 1 })).value
  const meaning = read.claims.find((claim: { kind: string }) => claim.kind === 'meaning')
  expect((await call('edit_record', { record: 1, rev: 1, meanings: [{ text: 'café' }] })).failed).toBe(false)
  const claims = (await call('get_record', { record: 1 })).value.claims
  expect(claims.find((claim: { kind: string }) => claim.kind === 'meaning')).toMatchObject({ key: meaning.key, evidence: meaning.evidence })
  expect(claims.find((claim: { kind: string }) => claim.kind === 'reading').under).toEqual([meaning.key])
  const [, second] = read.sightings[0].pictures
  expect((await call('edit_sighting', { record: 1, sighting: read.sightings[0].id, rev: 1, pictures: [{ url: second.url, marks: second.marks }] })).failed).toBe(false)
  expect((await call('get_record', { record: 1 })).value.sightings[0].pictures.map((picture: { marks: number[][] }) => picture.marks)).toEqual([[[2, 2, 5, 5]]])
})

test('a creator named again without a key keeps its claim and evidence, whatever its spacing', async () => {
  const { call } = fixture()
  pictures()
  await call('add_record', { ids: ['⿻十〇'], creators: [{ name: 'Lu  Guanyi', evidence: [1] }], sightings: [sighting] })
  const before = (await call('get_record', { record: 1 })).value.claims.find((claim: { kind: string }) => claim.kind === 'creator')
  expect(before).toMatchObject({ value: 'Lu Guanyi', evidence: [1] })
  expect(await call('edit_record', { record: 1, rev: 1, creators: ['Lu  Guanyi'], summary: 'Same maker.' })).toMatchObject({ failed: false })
  const after = (await call('get_record', { record: 1 })).value.claims.find((claim: { kind: string }) => claim.kind === 'creator')
  expect(after).toEqual(before)
  // A compatibility spelling of the name is the same maker, written anew.
  expect(await call('edit_record', { record: 1, rev: 2, creators: ['Ｌu Guanyi'], summary: 'Spelling.' })).toMatchObject({ failed: false })
  const respelt = (await call('get_record', { record: 1 })).value.claims.find((claim: { kind: string }) => claim.kind === 'creator')
  expect(respelt).toEqual({ ...before, value: 'Ｌu Guanyi' })
})

// A second picture, taller than the first, so the two keep different keys.
const tall = Uint8Array.from(png, (byte, index) => index === 23 ? 12 : byte)
const wide = Uint8Array.from(png, (byte, index) => index === 19 ? 11 : byte)
const different = (url: string) => new Response(url.includes('tall') ? tall : url.includes('wide') ? wide : png, { headers: { 'content-type': 'image/png' } })
const post = { url: 'https://x.example/1', author: '@poster', container: 'Group', publisher: 'QQ' }
const viaPictures = async (call: Awaited<ReturnType<typeof fixture>>['call']) => (await call('get_record', { record: 1 })).value.sightings[0].vias.map((via: { author: string; pictures: { url: string; height: number }[] }) => [via.author, via.pictures.map(picture => picture.height)])

test('a via sends pictures with add_record and add_sighting, and they are listed by get_record', async () => {
  const { call, raw, objects, count } = fixture()
  const asked = pictures(different)
  expect((await call('add_record', { ids: ['⿰舟覽'], sightings: [{ place: 'A page', vias: [{ ...post, pictures: ['https://img.example/shot.png', 'https://img.example/tall.png'] }] }] })).failed).toBe(false)
  expect(asked).toHaveLength(2)
  expect(objects.size).toBe(2)
  expect(await viaPictures(call)).toEqual([['@poster', [10, 12]]])
  expect(raw.query('SELECT via_position, position FROM sighting_via_media ORDER BY position').all()).toEqual([{ via_position: 0, position: 0 }, { via_position: 0, position: 1 }])
  expect((await call('add_sighting', { record: 1, place: 'Another', vias: [{ ...post, author: '@other', pictures: [{ url: 'https://img.example/tall.png' }] }] })).failed).toBe(false)
  expect(count('sighting_via_media')).toBe(3)
  expect(raw.query('SELECT count(*) AS n FROM sighting_media').get()).toEqual({ n: 0 })
})

test('a via with pictures and nothing else cites no evidence, and one with no citation is refused', async () => {
  const { call, count } = fixture()
  pictures()
  expect(await call('add_sighting', { record: 1, vias: [{ pictures: ['https://img.example/a.png'] }] })).toMatchObject({ failed: true })
  expect(await call('add_record', { ids: ['⿰舟覽'], sightings: [{ place: 'A page', vias: [{ ...post, quote: 'x' }, { pictures: ['https://img.example/a.png'] }] }] })).toMatchObject({ failed: true, value: expect.stringContaining('Source 2') })
  expect(count('entries')).toBe(0)
})

test('the pictures of a sighting and of its vias share one fetch budget and one allowance', async () => {
  const { call, count } = fixture()
  const asked = pictures()
  const remote = (from: number, n: number) => Array.from({ length: n }, (_, index) => `https://img.example/${from + index}.png`)
  expect(await call('add_record', { ids: ['⿰舟覽'], sightings: [{ place: 'A', pictures: remote(0, FETCHES_MAX - 1), vias: [{ ...post, pictures: remote(100, 2) }] }] })).toMatchObject({ failed: true, value: expect.stringContaining(`up to ${FETCHES_MAX}`) })
  expect(asked).toHaveLength(FETCHES_MAX)
  expect(count('entries')).toBe(0)
  const before = asked.length
  // More than the chain holds is refused before anything is fetched, across vias.
  expect(await call('add_record', { ids: ['⿰舟覽'], sightings: [{ place: 'A', vias: [{ ...post, pictures: remote(0, MEDIA_MAX) }, { ...post, author: '@two', pictures: remote(50, 1) }] }] })).toMatchObject({ failed: true, value: expect.stringContaining(`${MEDIA_MAX}`) })
  expect(asked).toHaveLength(before)
})

test('edit_sighting gives a via exactly the pictures it states, and leaves the others as they are', async () => {
  const { call, objects } = fixture()
  const asked = pictures(different)
  await call('add_record', { ids: ['⿰舟覽'], sightings: [{ place: 'A page', vias: [{ ...post, pictures: ['https://img.example/shot.png', 'https://img.example/tall.png'] }, { ...post, author: '@two', pictures: ['https://img.example/wide.png'] }] }] })
  const read = (await call('get_record', { record: 1 })).value.sightings[0]
  const second = read.vias[0].pictures[1], moved = read.vias[1].pictures[0]
  asked.length = 0
  // Naming one held picture keeps it without a fetch and lets the other go; the second via is untouched.
  expect((await call('edit_sighting', { record: 1, sighting: read.id, rev: 1, vias: [{ ...post, pictures: [second.url] }, { ...post, author: '@two' }] })).failed).toBe(false)
  expect(asked).toHaveLength(0)
  expect(await viaPictures(call)).toEqual([['@poster', [12]], ['@two', [10]]])
  expect(objects.size).toBe(3)
  // A new address is fetched and joins the stated ones.
  expect((await call('edit_sighting', { record: 1, sighting: read.id, rev: 2, vias: [{ ...post, pictures: [second.url, 'https://img.example/new.png'] }, { ...post, author: '@two' }] })).failed).toBe(false)
  expect(asked).toEqual(['https://img.example/new.png'])
  expect(await viaPictures(call)).toEqual([['@poster', [12, 10]], ['@two', [10]]])
  // An empty list takes them all away. A picture named by another via moves to it.
  expect((await call('edit_sighting', { record: 1, sighting: read.id, rev: 3, vias: [{ ...post, pictures: [] }, { ...post, author: '@two' }] })).failed).toBe(false)
  expect(await viaPictures(call)).toEqual([['@poster', []], ['@two', [10]]])
  expect((await call('edit_sighting', { record: 1, sighting: read.id, rev: 4, vias: [{ ...post, author: '@three', pictures: [moved.url] }] })).failed).toBe(false)
  expect(await viaPictures(call)).toEqual([['@three', [10]]])
})

test('edit_sighting refuses too many pictures across the chain and pictures on a via with no source', async () => {
  const { call } = fixture()
  const asked = pictures(different)
  await call('add_record', { ids: ['⿰舟覽'], sightings: [{ place: 'A page', vias: [{ ...post, pictures: ['https://img.example/shot.png'] }] }] })
  const read = (await call('get_record', { record: 1 })).value.sightings[0]
  const many = (n: number) => Array.from({ length: n }, (_, index) => `https://img.example/tall${index}.png`)
  asked.length = 0
  expect(await call('edit_sighting', { record: 1, sighting: read.id, rev: 1, vias: [{ ...post, pictures: many(MEDIA_MAX) }, { ...post, author: '@two', pictures: ['https://img.example/other.png'] }] })).toMatchObject({ failed: true, value: expect.stringContaining(`${MEDIA_MAX} pictures in all`) })
  expect(await call('edit_sighting', { record: 1, sighting: read.id, rev: 1, vias: [{ pictures: many(1) }] })).toMatchObject({ failed: true, value: expect.stringContaining('Source 1') })
  expect(asked).toHaveLength(0)
  expect(await viaPictures(call)).toEqual([['@poster', [10]]])
})

test('a call that states pictures on a via declares the chain\'s pictures', async () => {
  const { call } = fixture()
  pictures(different)
  const add = () => call('add_record', { ids: ['⿰舟覽'], sightings: [{ place: 'A page', vias: [{ ...post, author: 'a', pictures: ['https://img.example/shot.png', 'https://img.example/tall.png'] }] }] })
  await add()
  const read = (await call('get_record', { record: 1 })).value.sightings[0]
  const [x] = read.vias[0].pictures
  // Rewording the link and stating some of its pictures: the old link does not come back.
  expect((await call('edit_sighting', { record: 1, sighting: read.id, rev: 1, vias: [{ ...post, author: 'a2', pictures: [x.url] }] })).failed).toBe(false)
  expect(await viaPictures(call)).toEqual([['a2', [10]]])
  // Stating an empty list lets the old ones go as well.
  expect((await call('edit_sighting', { record: 1, sighting: read.id, rev: 2, vias: [{ ...post, author: 'a3', pictures: [] }] })).failed).toBe(false)
  expect(await viaPictures(call)).toEqual([['a3', []]])
})

test('with no via stating pictures, a link the edit drops stays with its own', async () => {
  const { call } = fixture()
  pictures(different)
  await call('add_record', { ids: ['⿰舟覽'], sightings: [{ place: 'A page', vias: [{ ...post, author: 'a', pictures: ['https://img.example/shot.png'] }] }] })
  const read = (await call('get_record', { record: 1 })).value.sightings[0]
  expect((await call('edit_sighting', { record: 1, sighting: read.id, rev: 1, vias: [{ ...post, author: 'a2' }] })).failed).toBe(false)
  expect(await viaPictures(call)).toEqual([['a2', []], ['a', [10]]])
})

test('a picture stands once in a chain, and a refusal spends no fetch', async () => {
  const { call, raw } = fixture()
  const asked = pictures(different)
  const same = 'https://img.example/shot.png'
  expect(await call('add_record', { ids: ['⿰舟覽'], sightings: [{ place: 'A', vias: [{ ...post, pictures: [same] }, { ...post, author: '@two', pictures: [same] }] }] })).toMatchObject({ failed: true, value: expect.stringContaining('one source') })
  expect(asked).toHaveLength(0)
  // A repeat within a via counts once, is fetched once and is stored once, in the revision too.
  expect((await call('add_record', { ids: ['⿰舟覽'], sightings: [{ place: 'A', vias: [{ ...post, pictures: [same, { url: same }, 'https://img.example/copy.png'] }] }] })).failed).toBe(false)
  expect(asked).toEqual([same, 'https://img.example/copy.png'])
  expect(await viaPictures(call)).toEqual([['@poster', [10]]])
  expect(raw.query('SELECT count(*) AS n FROM sighting_via_media').get()).toEqual({ n: 1 })
  expect(JSON.stringify(JSON.parse((raw.query("SELECT snapshot FROM revisions WHERE kind LIKE 'sighting%' ORDER BY rowid DESC").get() as { snapshot: string }).snapshot).vias[0].pictures)).not.toContain('},{')
  // An edit that would pass the chain's allowance is refused before it fetches.
  const read = (await call('get_record', { record: 1 })).value.sightings[0]
  asked.length = 0
  const held = read.vias[0].pictures[0].url
  const many = Array.from({ length: MEDIA_MAX }, (_, index) => `https://img.example/n${index}.png`)
  expect(await call('edit_sighting', { record: 1, sighting: read.id, rev: 1, pictures: ['https://img.example/s.png'], vias: [{ ...post, pictures: [held, ...many] }] })).toMatchObject({ failed: true, value: expect.stringContaining('in all') })
  expect(asked).toHaveLength(0)
  expect(await call('edit_sighting', { record: 1, sighting: read.id, rev: 1, vias: [{ ...post, pictures: [{ url: same, marks: [[1, 1, 6, 6]] }] }] })).toMatchObject({ failed: true, value: expect.stringContaining('no marks') })
})

test('every write is an agent\'s, named by the harness and model it says under its commander', async () => {
  const { call, raw } = fixture()
  const actor = (record: number) => raw.query('SELECT p.name, p.agent, p.agent_model, p.merged_into FROM revisions r JOIN people p ON p.id = r.actor WHERE r.entry_id = ? ORDER BY r.id DESC LIMIT 1').get(record) as { name: string; agent: number; agent_model: string; merged_into: string | null }
  // A call that says nothing is an unknown agent under the signed-in commander.
  expect((await call('add_record', { ids: ['⿰山東'], sightings: [sighting] })).failed).toBe(false)
  expect(actor(1)).toMatchObject({ name: 'Unknown', agent: 1, agent_model: '', merged_into: 'testcmd00001' })
  // Saying a harness and model creates a dedicated agent row under the same commander.
  expect((await call('add_record', { ids: ['⿰山西'], sightings: [sighting], agent: { harness: 'Claude Code', model: 'Fable 5.2' } })).failed).toBe(false)
  expect(actor(2)).toMatchObject({ name: 'Claude Code', agent: 1, agent_model: 'Fable 5.2', merged_into: 'testcmd00001' })
  // A harness alone is enough.
  expect((await call('add_record', { ids: ['⿰山南'], sightings: [sighting], agent: { harness: 'Codex' } })).failed).toBe(false)
  expect(actor(3)).toMatchObject({ name: 'Codex', agent: 1, agent_model: '', merged_into: 'testcmd00001' })
  expect((await call('add_sighting', { record: 1, ...sighting, place: 'Elsewhere', agent: { harness: 'x'.repeat(81) } })).value).toContain('agent.harness')
})

test('cites, cited_by, link_sightings, and date-order warnings work across records', async () => {
  const { call } = fixture()
  const r1 = await call('add_record', {
    ids: ['⿰山東'],
    sightings: [{ place: 'Zihui Bu p. 5', title: '字彙補', report_date: '1666', url: 'https://example.test/zihui' }],
  })
  expect(r1.failed).toBe(false)
  const s1 = (await call('get_record', { record: r1.value.id })).value.sightings[0].id

  const r2 = await call('add_record', {
    ids: ['⿰山柬'],
    sightings: [{
      place: 'Kangxi p. 12', title: '康熙字典', report_date: '1716', url: 'https://example.test/kx',
      cites: [
        { kind: 'quotes', sighting: s1, title: '字彙補', quote: '《字彙補》音東' },
        { kind: 'quotes', title: '現代論文', report_date: '2024' },
      ],
      vias: [{ title: '古本', report_date: '1600' }],
    }],
  })
  expect(r2.failed).toBe(false)
  expect(r2.value.warnings).toHaveLength(2)

  // Cross-record cited_by appears on record 1.
  const got1 = (await call('get_record', { record: r1.value.id })).value
  expect(got1.sightings[0].cited_by).toHaveLength(1)
  expect(got1.sightings[0].cited_by[0]).toMatchObject({ kind: 'quotes', entry_id: r2.value.id, title: '康熙字典' })

  // link_sightings adds a derived edge (requiring note) and refuses direct 2-cycles.
  const s2 = (await call('get_record', { record: r2.value.id })).value.sightings[0].id
  expect((await call('link_sightings', { sighting: s2, kind: 'derived', source: { title: '龍龕手鑑' } })).failed).toBe(true)
  const linked = await call('link_sightings', { sighting: s2, kind: 'derived', source: { title: '龍龕手鑑', report_date: '997' }, note: 'same gloss', summary: 'link older gloss' })
  expect(linked.failed).toBe(false)
  expect(linked.value.rev).toBe(2)

  const twoCycle = await call('link_sightings', { sighting: s1, kind: 'quotes', cited_sighting: s2 })
  expect(twoCycle.failed).toBe(true)

  // add_record accepts 1-based draft_sighting intra-batch cites and refuses draft_sighting outside add_record or in cycles.
  const batch = await call('add_record', {
    ids: ['⿰木東'],
    sightings: [
      { place: '字彙補 p. 1', title: '字彙補', report_date: '1666', url: 'https://example.test/b-zhb' },
      { place: '康熙字典 p. 9', title: '康熙字典', report_date: '1716', url: 'https://example.test/b-kx', cites: [{ kind: 'quotes', draft_sighting: 1, title: '字彙補', quote: '《字彙補》音某' }] },
    ],
  })
  expect(batch.failed).toBe(false)
  const batchRec = (await call('get_record', { record: batch.value.id })).value
  expect(batchRec.sightings).toHaveLength(2)
  expect(batchRec.sightings[1].cites[0]).toMatchObject({ status: 'witness', sighting: batchRec.sightings[0].id, quote: '《字彙補》音某' })
  expect(batchRec.sightings[0].cited_by[0]).toMatchObject({ sighting: batchRec.sightings[1].id, kind: 'quotes' })

  // Rejects draft_sighting in add_sighting, both sighting+draft_sighting, and intra-batch cycles.
  expect((await call('add_sighting', { record: batch.value.id, place: 'X', url: 'https://example.test/x', cites: [{ kind: 'quotes', draft_sighting: 1 }] })).failed).toBe(true)
  expect((await call('add_record', {
    ids: ['⿰水東'],
    sightings: [
      { place: 'A', url: 'https://example.test/ca', cites: [{ kind: 'quotes', draft_sighting: 2 }] },
      { place: 'B', url: 'https://example.test/cb', cites: [{ kind: 'quotes', draft_sighting: 1 }] },
    ],
  })).failed).toBe(true)
})

test('GET /mcp redirects browsers to the localized setup page and answers 405 to MCP clients', async () => {
  const send = (method: 'GET' | 'HEAD', headers: Record<string, string> = {}, cookie?: string) => {
    const request = new Request(`${ORIGIN}/mcp`, { method, headers })
    const event = {
      request,
      url: new URL(request.url),
      route: { id: '/mcp' },
      params: {},
      locals: {},
      cookies: { get: (name: string) => name === LOCALE_COOKIE ? cookie : undefined },
      platform: undefined,
      getClientAddress: () => '127.0.0.1',
    }
    return handle({ event, resolve: (resolved: any) => GET(resolved) } as any)
  }

  const browser = await send('GET', { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'accept-language': 'ja,en;q=0.8' })
  expect(browser.status).toBe(302)
  expect(browser.headers.get('location')).toBe('/ja/mcp')
  expect(browser.headers.get('cache-control')).toBe('private, no-store')
  expect(browser.headers.get('vary')).toBe('Accept, Accept-Language, Cookie')

  const head = await send('HEAD', { accept: 'text/html', 'accept-language': 'ja' })
  expect(head.status).toBe(302)
  expect(head.headers.get('location')).toBe('/ja/mcp')

  const preferred = await send('GET', { accept: 'text/html', 'accept-language': 'ja' }, 'zh-Hant')
  expect(preferred.status).toBe(302)
  expect(preferred.headers.get('location')).toBe('/zh-Hant/mcp')

  const invalidCookie = await send('GET', { accept: 'text/html', 'accept-language': 'ko' }, 'xx-Invalid')
  expect(invalidCookie.status).toBe(302)
  expect(invalidCookie.headers.get('location')).toBe('/ko/mcp')

  const zeroSse = await send('GET', { accept: 'text/html, text/event-stream;q=0', 'accept-language': 'en' })
  expect(zeroSse.status).toBe(302)
  expect(zeroSse.headers.get('location')).toBe('/en/mcp')

  const nonHtml: Record<string, string>[] = [
    {},
    { accept: 'text/event-stream' },
    { accept: 'text/html, text/event-stream' },
    { accept: 'text/event-stream;q=0.5, text/html' },
    { accept: 'text/html, text/event-stream;q=0.5' },
    { accept: 'application/json' },
    { accept: '*/*' },
    { accept: 'text/html;q=0' },
    { accept: 'text/html;q=2' },
    { accept: 'text/html;q=0x1' },
  ]
  for (const headers of nonHtml) {
    const response = await send('GET', headers)
    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('POST')
    expect(response.headers.get('vary')).toBe('Accept')
  }
})

test('list_tags, add_comment, and edit_source_alias work via MCP', async () => {
  const { call, raw } = fixture()
  const tags = await call('list_tags', {})
  expect(tags.failed).toBe(false)
  expect(tags.value.tags.some((tag: { name: string }) => tag.name === 'kokuji')).toBe(true)

  await call('add_record', { ids: ['⿰山東'], sightings: [{ place: 'p. 1', title: 'Kangxi Dictionary', url: 'https://example.test/1' }] })
  const initial = (await call('get_record', { record: 1 })).value
  expect(initial.sightings[0].source_id).toBeGreaterThan(0)
  expect(initial.comments).toEqual([])

  const commented = await call('add_comment', { record: 1, sighting: initial.sightings[0].id, body: 'Matches block print.', agent: { harness: 'Test' } })
  expect(commented.failed).toBe(false)
  expect(commented.value.comment).toBeGreaterThan(0)
  expect(await call('add_comment', { record: 1, sighting: 999, body: 'bad', agent: { harness: 'Test' } })).toMatchObject({ failed: true })
  expect(await call('add_comment', { record: 1, body: '   ', agent: { harness: 'Test' } })).toMatchObject({ failed: true })

  const afterComment = (await call('get_record', { record: 1 })).value
  expect(afterComment.comments).toHaveLength(1)
  expect(afterComment.comments[0]).toMatchObject({ sighting: initial.sightings[0].id, body: 'Matches block print.' })

  const sourceId = initial.sightings[0].source_id
  expect(await call('edit_source_alias', { source: sourceId, alias: 'KXZD', action: 'add', agent: { harness: 'Test' } })).toEqual({
    failed: false,
    value: { source: sourceId, alias: 'KXZD', action: 'add' },
  })
  expect(raw.query('SELECT spelling FROM source_aliases WHERE source_id = ?').all(sourceId)).toEqual([{ spelling: 'KXZD' }])
  expect((await call('edit_source_alias', { source: sourceId, alias: 'KXZD', action: 'remove', agent: { harness: 'Test' } })).failed).toBe(false)
  expect(raw.query('SELECT spelling FROM source_aliases WHERE source_id = ?').all(sourceId)).toEqual([])
})

test('create_tag creates typed, grouped, and implying tags idempotently via MCP', async () => {
  const { call, raw } = fixture()
  raw.query("INSERT INTO tag_groups(type, label, position) VALUES ('form', '構形', 0)").run()
  const before = (await call('list_tags', {})).value
  const formGroup = before.groups.find((group: { type: string }) => group.type === 'form')
  expect(formGroup).toBeDefined()

  const created = await call('create_tag', {
    name: '雙聲',
    group: formGroup.id,
    implies: ['kokuji'],
    agent: { harness: 'FishBot', model: 'TestModel' },
  })
  expect(created.failed).toBe(false)
  expect(created.value).toMatchObject({
    name: '雙聲',
    label: '雙聲',
    type: 'form',
    group: formGroup.id,
    implies: ['kokuji'],
    created: true,
    url: 'https://example.test/tags',
  })

  // Calling again returns the existing tag without creating a duplicate.
  const again = await call('create_tag', { name: '雙聲', agent: { harness: 'FishBot', model: 'TestModel' } })
  expect(again.failed).toBe(false)
  expect(again.value).toMatchObject({ name: '雙聲', type: 'form', group: formGroup.id, created: false })

  // Recorded in tag_changes with agent attribution and visible in list_tags.
  const change = raw.query("SELECT c.kind, p.agent, p.name, p.agent_model FROM tag_changes c JOIN people p ON p.id = c.actor WHERE c.name = '雙聲'").get() as { kind: string; agent: number; name: string; agent_model: string }
  expect(change).toEqual({ kind: 'create', agent: 1, name: 'FishBot', agent_model: 'TestModel' })
  const after = (await call('list_tags', {})).value
  expect(after.tags.some((tag: { name: string; type: string; group: number | null }) => tag.name === '雙聲' && tag.type === 'form' && tag.group === formGroup.id)).toBe(true)

  // Validation refusals, including malformed non-string inputs.
  expect(await call('create_tag', { name: 'bad tag', agent: { harness: 'Test' } })).toMatchObject({ failed: true })
  expect(await call('create_tag', { name: 123, agent: { harness: 'Test' } })).toMatchObject({ failed: true })
  expect(await call('create_tag', { name: '形訓', type: 'not-a-type', agent: { harness: 'Test' } })).toMatchObject({ failed: true })
  expect(await call('create_tag', { name: '形訓', type: { bad: true }, agent: { harness: 'Test' } })).toMatchObject({ failed: true })
  expect(await call('create_tag', { name: '形訓', group: 999999, agent: { harness: 'Test' } })).toMatchObject({ failed: true })
  expect(await call('create_tag', { name: '形訓', implies: ['nonexistent-tag'], agent: { harness: 'Test' } })).toMatchObject({ failed: true })
  expect(await call('create_tag', { name: '形訓', implies: [{ name: 'kokuji' }], agent: { harness: 'Test' } })).toMatchObject({ failed: true })
  expect(await call('create_tag', { name: '形訓', implies: false, agent: { harness: 'Test' } })).toMatchObject({ failed: true })
  expect(await call('create_tag', { name: '形訓', type: 'domain', group: formGroup.id, agent: { harness: 'Test' } })).toMatchObject({ failed: true })
})

test('edit_tag renames, moves, and updates implies/parent tags via MCP', async () => {
  const { call, raw } = fixture()
  raw.query("INSERT INTO tag_groups(type, label, position) VALUES ('form', '構形', 0)").run()
  const before = (await call('list_tags', {})).value
  const formGroup = before.groups.find((group: { type: string }) => group.type === 'form')
  expect(formGroup).toBeDefined()

  const agent = { harness: 'FishBot', model: 'TestModel' }
  await call('create_tag', { name: '訛俗字', type: 'form', agent })
  await call('create_tag', { name: '俗字', type: 'form', implies: ['訛俗字'], agent })
  await call('create_tag', { name: '建國後俗字', type: 'form', implies: ['訛俗字'], agent })

  // Move under 俗字 (replacing 訛俗字 with 俗字), assign group, and rename label
  const edited = await call('edit_tag', {
    name: '建國後俗字',
    label: '建国后俗字',
    group: formGroup.id,
    implies: ['俗字'],
    agent,
  })
  expect(edited.failed).toBe(false)
  expect(edited.value).toMatchObject({
    name: '建國後俗字',
    label: '建国后俗字',
    type: 'form',
    group: formGroup.id,
    implies: ['俗字'],
    url: 'https://example.test/tags',
  })

  // Incremental add_implies / remove_implies and clearing group
  const added = await call('edit_tag', { name: '建國後俗字', add_implies: ['kokuji'], group: null, agent })
  expect(added.failed).toBe(false)
  expect(added.value.group).toBeNull()
  expect(added.value.implies).toEqual(expect.arrayContaining(['俗字', 'kokuji']))

  const removed = await call('edit_tag', { name: '建國後俗字', remove_implies: ['kokuji'], agent })
  expect(removed.failed).toBe(false)
  expect(removed.value.implies).toEqual(['俗字'])

  // Validation refusals
  expect(await call('edit_tag', { name: '建國後俗字', agent })).toMatchObject({ failed: true })
  expect(await call('edit_tag', { name: 'nonexistent', label: 'X', agent })).toMatchObject({ failed: true })
  expect(await call('edit_tag', { name: '建國後俗字', implies: ['俗字'], add_implies: ['kokuji'], agent })).toMatchObject({ failed: true })
  expect(await call('edit_tag', { name: '建國後俗字', implies: ['建國後俗字'], agent })).toMatchObject({ failed: true })
  expect(await call('edit_tag', { name: '建國後俗字', group: 999999, agent })).toMatchObject({ failed: true })
})

test('create_tag and edit_tag say what a tag means, by language', async () => {
  const { call, raw } = fixture()
  const agent = { harness: 'FishBot', model: 'TestModel' }
  const listed = async (name: string) => (await call('list_tags', {})).value.tags.find((tag: { name: string }) => tag.name === name)

  const created = await call('create_tag', { name: '證據薄弱', type: 'meta', notes: { 'zh-Hant': ' 尚未見到書頁。 ' }, agent })
  expect(created.value).toMatchObject({ created: true, notes: { 'zh-Hant': '尚未見到書頁。' } })

  // A language given is set, one left out stays, and an empty text removes the note.
  const both = await call('edit_tag', { name: '證據薄弱', notes: { en: 'No page seen yet.' }, agent })
  expect(both.value.notes).toEqual({ 'zh-Hant': '尚未見到書頁。', en: 'No page seen yet.' })
  await call('edit_tag', { name: '證據薄弱', label: '證據不足', notes: { en: '' }, agent })
  expect(await listed('證據薄弱')).toMatchObject({ label: '證據不足', notes: { 'zh-Hant': '尚未見到書頁。' } })
  expect((await listed('證據薄弱')).notes.en).toBeUndefined()
  expect((raw.query("SELECT count(*) AS n FROM tag_changes WHERE name = '證據薄弱' AND kind = 'note'").get() as { n: number }).n).toBe(3)

  // A tag that is already there keeps its notes.
  const again = await call('create_tag', { name: '證據薄弱', notes: { 'zh-Hant': '別的說明' }, agent })
  expect(again.value).toMatchObject({ created: false, notes: { 'zh-Hant': '尚未見到書頁。' } })

  // A bad note is refused before anything is written.
  for (const notes of [{ fr: 'x' }, { en: 1 }, { en: 'x'.repeat(501) }, ['x'], 'x']) {
    expect(await call('edit_tag', { name: '證據薄弱', label: '改名', notes, agent })).toMatchObject({ failed: true })
  }
  expect(await call('edit_tag', { name: '證據薄弱', notes: {}, agent })).toMatchObject({ failed: true })
  expect(await call('create_tag', { name: '新標籤', notes: { fr: 'x' }, agent })).toMatchObject({ failed: true })
  expect(await listed('新標籤')).toBeUndefined()
  expect((await listed('證據薄弱')).label).toBe('證據不足')
})

test('remove_sighting, merge_records, unmerge_record, get_history, and restore_revision work via MCP', async () => {
  const { raw, call } = fixture()
  await call('add_record', { ids: ['⿰山東'], description: 'First', sightings: [{ place: 'p. 1', url: 'https://example.test/1' }] })
  const added = await call('add_sighting', { record: 1, place: 'p. 2', url: 'https://example.test/2' })
  const secondId = added.value.sighting as number

  // Remove the second sighting, refuse removing the last remaining one, then put it back.
  expect(await call('remove_sighting', { record: 1, sighting: secondId, rev: 1, summary: 'Duplicate scan', agent: { harness: 'Test' } })).toMatchObject({
    failed: false,
    value: { sighting: secondId, removed: true },
  })
  const firstId = (await call('get_record', { record: 1 })).value.sightings[0].id as number
  expect(await call('remove_sighting', { record: 1, sighting: firstId, rev: 1, agent: { harness: 'Test' } })).toMatchObject({
    failed: true,
    value: expect.stringContaining('only remaining'),
  })

  const hist = (await call('get_history', { record: 1 })).value
  expect(hist.removed).toHaveLength(1)
  expect(hist.removed[0].id).toBe(secondId)
  expect(await call('restore_revision', { record: 1, sighting: secondId, put_back: true, agent: { harness: 'Test' } })).toMatchObject({
    failed: false,
    value: { sighting: secondId, restored: true },
  })
  expect((await call('get_record', { record: 1 })).value.sightings).toHaveLength(2)

  // Edit record + sighting, then restore both from history.
  await call('edit_record', { record: 1, rev: 1, description: 'Second', agent: { harness: 'Test' } })
  await call('edit_sighting', { record: 1, sighting: firstId, rev: 1, place: 'p. 1 corrected', agent: { harness: 'Test' } })
  const histAfter = (await call('get_history', { record: 1 })).value
  const createRow = histAfter.rows.find((row: { sighting: number | null; rev: number }) => row.sighting === null && row.rev === 1)
  const sightingRow = histAfter.rows.find((row: { sighting: number | null; rev: number }) => row.sighting === firstId && row.rev === 1)
  expect(createRow.fields?.description).toBe('First')
  expect(sightingRow.sighting_fields?.place).toBe('p. 1')

  expect(await call('restore_revision', { record: 1, revision: String(createRow.id), rev: 2, agent: { harness: 'Test' } })).toMatchObject({ failed: false, value: { rev: 3 } })
  expect((await call('get_record', { record: 1 })).value.description).toBe('First')
  expect(await call('restore_revision', { record: 1, sighting: firstId, revision: sightingRow.id, rev: 2, agent: { harness: 'Test' } })).toMatchObject({ failed: false, value: { sighting: firstId, rev: 3 } })
  expect((await call('get_record', { record: 1 })).value.sightings.find((s: { id: number }) => s.id === firstId).place).toBe('p. 1')

  // Merge two records (always higher into lower) and undo the merge.
  await call('add_record', { ids: ['⿰山東'], sightings: [{ place: 'p. 3', url: 'https://example.test/3' }] })
  expect(await call('merge_records', { record: 2, duplicate_of: 1, agent: { harness: 'Test' } })).toMatchObject({ failed: true, value: expect.stringContaining('more than 100') })
  raw.run("UPDATE people SET changes = 101 WHERE id = 'testcmd00001'")
  expect(await call('merge_records', { record: 1, duplicate_of: 2, summary: 'Same glyph', agent: { harness: 'Test' } })).toMatchObject({
    failed: false,
    value: { merged: { id: 2 }, into: { id: 1 } },
  })
  expect((await call('get_record', { record: 2 })).value.merged_into.id).toBe(1)
  expect((await call('get_history', { record: 1 })).value.duplicates).toHaveLength(1)
  expect(await call('unmerge_record', { record: 2, agent: { harness: 'Test' } })).toMatchObject({
    failed: false,
    value: { record: { id: 2 }, from: { id: 1 }, unmerged: true },
  })

  // Remove a whole record and put it back via restore_revision.
  raw.run("UPDATE people SET changes = 100 WHERE id = 'testcmd00001'")
  expect(await call('remove_record', { record: 2, rev: 1, summary: 'Unsourced screenshot', agent: { harness: 'Test' } })).toMatchObject({ failed: true, value: expect.stringContaining('This account has 100') })
  raw.run("UPDATE people SET changes = 101 WHERE id = 'testcmd00001'")
  expect(await call('remove_record', { record: 2, rev: 1, agent: { harness: 'Test' } })).toMatchObject({ failed: true, value: expect.stringContaining('summary') })
  expect(await call('remove_record', { record: 2, rev: 1, reason: 'weak', summary: 'x', agent: { harness: 'Test' } })).toMatchObject({ failed: true, value: expect.stringContaining('reason') })
  expect(await call('remove_record', { record: 2, rev: 1, reason: 'none', summary: 'Unsourced screenshot', agent: { harness: 'Test' } })).toMatchObject({
    failed: false,
    value: { record: { id: 2 }, removed: true },
  })
  expect(await call('get_record', { record: 2 })).toMatchObject({ failed: false, value: { id: 2, removed: true, removed_by: 'Test Commander', reason: 'none', summary: 'Unsourced screenshot' } })
  const removedHist = (await call('get_history', { record: 2 })).value
  expect(removedHist.record_removed).toBe(true)
  expect(removedHist.rows[0]).toMatchObject({ kind: 'remove_record', summary: 'Unsourced screenshot' })
  expect(await call('restore_revision', { record: 2, put_back: true, agent: { harness: 'Test' } })).toMatchObject({
    failed: false,
    value: { record: { id: 2 }, restored: true },
  })
  expect((await call('get_record', { record: 2 })).value.sightings).toHaveLength(1)
  expect((await call('get_record', { record: 2 })).value.merged_into).toBeUndefined()
  expect(await call('unmerge_record', { record: 2, agent: { harness: 'Test' } })).toMatchObject({ failed: true })
})

test('move_sighting and split_sighting check as their pages do and stand under the agent', async () => {
  const { call, raw, count } = fixture()
  const agent = { harness: 'Test', model: 'M 1' }
  await call('add_record', { ids: ['⿰山東'], sightings: [{ place: 'p. 1', url: 'https://example.test/1' }], agent })
  await call('add_record', { ids: ['⿱山東'], sightings: [{ place: 'p. 2', url: 'https://example.test/2' }], agent })
  const first = (await call('get_record', { record: 1 })).value.sightings[0].id as number
  const other = (await call('add_sighting', { record: 1, place: 'p. 3', url: 'https://example.test/3', agent })).value.sighting as number
  // An agent not seen before gets no row from a call that is refused.
  const fresh = { harness: 'Other', model: 'M 2' }
  const people = count('people'), revisions = count('revisions')

  const move = { record: 1, sighting: other, rev: 1, to: 'R+0002', summary: 'Shows ⿱', agent: fresh }
  expect(await call('move_sighting', { ...move, rev: 2 })).toMatchObject({ failed: true, value: expect.stringContaining('rev 1') })
  expect(await call('move_sighting', { ...move, rev: undefined })).toMatchObject({ failed: true })
  expect(await call('move_sighting', { ...move, to: 1 })).toMatchObject({ failed: true, value: 'This evidence is on that record already.' })
  expect(await call('move_sighting', { ...move, to: 9 })).toMatchObject({ failed: true, value: 'That record does not exist.' })
  expect(await call('move_sighting', { ...move, record: 2 })).toMatchObject({ failed: true, value: expect.stringContaining('no sighting') })
  const split = { record: 1, sighting: other, rev: 1, ids: ['⿺辶東'], summary: 'Another form', agent: fresh }
  expect(await call('split_sighting', { ...split, rev: 2 })).toMatchObject({ failed: true, value: expect.stringContaining('rev 1') })
  expect(await call('split_sighting', { ...split, ids: undefined })).toMatchObject({ failed: true, value: expect.stringContaining('undescribed') })
  expect(await call('split_sighting', { ...split, ids: ['⿱木'] })).toMatchObject({ failed: true })
  expect(await call('split_sighting', { ...split, ids: ['⿰山東'] })).toMatchObject({ failed: true, value: expect.stringContaining('describes this form already') })
  expect(await call('split_sighting', { ...split, ids: ['⿱山東'] })).toMatchObject({ failed: true, value: expect.stringMatching(/R\+0002.*move_sighting/) })
  expect(await call('split_sighting', { ...split, tags: ['nom'] })).toMatchObject({ failed: true, value: expect.stringContaining('edit_record') })
  expect(await call('split_sighting', { ...split, meanings: [{ text: 'a fish', evidence: [other] }] })).toMatchObject({ failed: true, value: expect.stringContaining('edit_record') })
  const lone = (await call('get_record', { record: 2 })).value.sightings[0].id as number
  expect(await call('move_sighting', { ...move, record: 2, sighting: lone, to: 1 })).toMatchObject({ failed: true, value: expect.stringContaining('only evidence') })
  expect(await call('split_sighting', { ...split, record: 2, sighting: lone })).toMatchObject({ failed: true, value: expect.stringContaining('only evidence') })
  expect([count('people'), count('revisions'), count('entries')]).toEqual([people, revisions, 2])

  expect(await call('move_sighting', move)).toMatchObject({ failed: false, value: { sighting: other, from: { id: 1 }, to: { id: 2 }, moved: true } })
  expect((await call('get_record', { record: 2 })).value.sightings.map((s: { id: number }) => s.id)).toContain(other)
  expect(await call('move_sighting', { ...move, record: 2, to: 1 })).toMatchObject({ failed: false })

  expect(await call('split_sighting', { ...split, meanings: [{ text: 'a fish' }] })).toMatchObject({ failed: false, value: { sighting: other, from: { id: 1 }, record: { id: 3, code: 'R+0003' }, split: true } })
  const made = (await call('get_record', { record: 3 })).value
  expect(made.sightings.map((s: { id: number }) => s.id)).toEqual([other])
  expect(made.claims.map((claim: { kind: string; value: string }) => [claim.kind, claim.value])).toEqual([['ids', '⿺辶東'], ['meaning', 'a fish']])
  const plain = (await call('add_sighting', { record: 1, place: 'p. 5', url: 'https://example.test/5', agent })).value.sighting as number
  expect(await call('split_sighting', { ...split, sighting: plain, ids: undefined, undescribed: true })).toMatchObject({ failed: false, value: { record: { id: 4 } } })
  const bare = (await call('get_record', { record: 4 })).value
  expect([bare.claims, bare.sightings.map((s: { id: number }) => s.id)]).toEqual([[], [plain]])
  const written = raw.query("SELECT r.entry_id, r.agent, r.summary, p.agent AS person, p.agent_model, p.merged_into FROM revisions r JOIN people p ON p.id = r.actor WHERE json_extract(r.snapshot, '$.moved') IS NOT NULL ORDER BY r.id").all() as Record<string, unknown>[]
  expect(written).toHaveLength(8)
  for (const row of written) expect(row).toMatchObject({ agent: 1, person: 1, agent_model: 'M 2', merged_into: 'testcmd00001' })
  expect(written.filter(row => row.entry_id === 3)).toMatchObject([{ summary: 'Another form' }])

  raw.run("UPDATE people SET changes = 200 WHERE id = 'testcmd00001'")
  expect(await call('merge_records', { record: 3, duplicate_of: 1, agent })).toMatchObject({ failed: false })
  // Evidence that came with the merged record is all that record had.
  expect(await call('move_sighting', { ...move, to: 2 })).toMatchObject({ failed: true, value: expect.stringContaining('merged record') })
  const spare = (await call('add_sighting', { record: 2, place: 'p. 4', url: 'https://example.test/4', agent })).value.sighting as number
  expect(await call('move_sighting', { ...move, record: 2, sighting: spare, to: 3 })).toMatchObject({ failed: true, value: expect.stringContaining('Write to R+0001') })
  expect((await call('get_record', { record: 1 })).value.sightings.map((s: { id: number }) => s.id)).toEqual([first, other])
})

test('moderator MCP tools are advertised and callable only by unbanned moderators, even when writes are paused', async () => {
  const { db, raw, send, call } = fixture({ WRITES_PAUSED: '1' })
  const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')
  const at = new Date().toISOString()
  raw.run("INSERT INTO people(id, name, role, created_at) VALUES('mod1', 'ModBot', 'moderator', ?)", [at])
  raw.run("INSERT INTO people(id, name, role, created_at) VALUES('mem1', 'MemberBot', 'member', ?)", [at])
  raw.run("INSERT INTO agent_clients(id, name, redirect_uris, created_at, used_at) VALUES('c1', 'Bot', '[]', ?, ?)", [at, at])
  const modToken = 'a'.repeat(64)
  const memToken = 'b'.repeat(64)
  raw.run('INSERT INTO agent_tokens(token_hash, client, person, created_at) VALUES(?, ?, ?, ?)', [tokenHash(modToken), 'c1', 'mod1', at])
  raw.run('INSERT INTO agent_tokens(token_hash, client, person, created_at) VALUES(?, ?, ?, ?)', [tokenHash(memToken), 'c1', 'mem1', at])

  const modAuth = { authorization: `Bearer ${modToken}` }
  const memAuth = { authorization: `Bearer ${memToken}` }

  // Anonymous and regular members do not see moderator tools and are refused when calling them.
  const anonTools = (await (await send({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).json() as any).result.tools.map((t: { name: string }) => t.name)
  const memTools = (await (await send({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, memAuth)).json() as any).result.tools.map((t: { name: string }) => t.name)
  const modTools = (await (await send({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, modAuth)).json() as any).result.tools.map((t: { name: string }) => t.name)
  for (const name of ['set_hidden', 'list_reports', 'resolve_report', 'set_comment_hidden', 'redact_revision']) {
    expect(anonTools).not.toContain(name)
    expect(memTools).not.toContain(name)
    expect(modTools).toContain(name)
  }

  const callAs = async (name: string, args: Record<string, unknown>, headers: Record<string, string>) => {
    const body = await (await send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, headers)).json() as any
    const text = body.result.content[0].text
    return { failed: Boolean(body.result.isError), value: body.result.isError ? text : JSON.parse(text) }
  }

  expect(await callAs('list_reports', {}, memAuth)).toMatchObject({ failed: true, value: expect.stringContaining('moderator') })
  expect(await callAs('set_hidden', { record: 1, hidden: true, agent: { harness: 'Test' } }, memAuth)).toMatchObject({ failed: true, value: expect.stringContaining('moderator') })

  // Full end-to-end moderation lifecycle on an unpaused database.
  const unpaused = fixture()
  unpaused.raw.run("INSERT INTO people(id, name, role, created_at) VALUES('mod1', 'ModBot', 'moderator', ?)", [at])
  unpaused.raw.run("INSERT INTO agent_clients(id, name, redirect_uris, created_at, used_at) VALUES('c1', 'Bot', '[]', ?, ?)", [at, at])
  unpaused.raw.run('INSERT INTO agent_tokens(token_hash, client, person, created_at) VALUES(?, ?, ?, ?)', [tokenHash(modToken), 'c1', 'mod1', at])
  const callMod = async (name: string, args: Record<string, unknown>) => {
    const body = await (await unpaused.send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, modAuth)).json() as any
    const text = body.result.content[0].text
    return { failed: Boolean(body.result.isError), value: body.result.isError ? text : JSON.parse(text) }
  }

  await unpaused.call('add_record', { ids: ['⿰山東'], description: 'Secret PII', sightings: [{ place: 'p. 1', url: 'https://example.test/1' }] })
  await unpaused.call('edit_record', { record: 1, rev: 1, description: 'Clean', agent: { harness: 'Test' } })
  const sightingId = (await unpaused.call('get_record', { record: 1 })).value.sightings[0].id as number
  const commentId = (await unpaused.call('add_comment', { record: 1, body: 'Spam link', agent: { harness: 'Test' } })).value.comment as number
  await report(unpaused.db, { entry: 1, sighting: sightingId }, 'Spam sighting', 'mod1')

  // List & resolve reports.
  const listed = await callMod('list_reports', {})
  expect(listed.failed).toBe(false)
  expect(listed.value.reports).toHaveLength(1)
  const reportId = listed.value.reports[0].id as number
  expect(await callMod('resolve_report', { report: reportId, agent: { harness: 'Mod' } })).toEqual({ failed: false, value: { report: reportId, resolved: true } })
  expect((await callMod('list_reports', {})).value.reports).toEqual([])

  // Hide comment: hidden from public and default moderator get_record; visible only with include_hidden: true.
  expect(await callMod('set_comment_hidden', { record: 1, comment: commentId, hidden: true, agent: { harness: 'Mod' } })).toMatchObject({ failed: false, value: { comment: commentId, hidden: true } })
  expect((await unpaused.call('get_record', { record: 1, include_hidden: true })).value.comments).toEqual([])
  expect((await callMod('get_record', { record: 1 })).value.comments).toEqual([])
  expect((await callMod('get_record', { record: 1, include_hidden: true })).value.comments).toMatchObject([{ id: commentId, hidden: true }])

  // Hide sighting & record: hidden by default even for moderators; visible when include_hidden: true.
  expect(await callMod('set_hidden', { record: 1, sighting: sightingId, hidden: true, summary: 'Bad scan', agent: { harness: 'Mod' } })).toMatchObject({ failed: false, value: { sighting: sightingId, hidden: true } })
  expect((await unpaused.call('get_record', { record: 1, include_hidden: true })).value.sightings).toEqual([])
  expect((await callMod('get_record', { record: 1 })).value.sightings).toEqual([])
  expect((await callMod('get_record', { record: 1, include_hidden: true })).value.sightings).toMatchObject([{ id: sightingId, hidden: true }])
  const hiddenHist = (await callMod('get_history', { record: 1, include_hidden: true })).value.rows as { sighting: number | null; hidden?: boolean }[]
  expect(hiddenHist.some(row => row.sighting === sightingId && row.hidden === true)).toBe(true)

  expect(await callMod('set_hidden', { record: 1, hidden: true, summary: 'Spam', agent: { harness: 'Mod' } })).toMatchObject({ failed: false, value: { hidden: true } })
  expect((await unpaused.call('get_record', { record: 1, include_hidden: true })).failed).toBe(true)
  expect((await callMod('get_record', { record: 1 })).failed).toBe(true)
  expect((await callMod('get_record', { record: 1, include_hidden: true })).value.hidden).toBe(true)
  expect(await callMod('set_hidden', { record: 1, hidden: false, agent: { harness: 'Mod' } })).toMatchObject({ failed: false, value: { hidden: false } })

  // Redact past revision (rev 1) succeeds; redacting current revision (rev 2) is refused.
  const hist = (await callMod('get_history', { record: 1 })).value.rows as { id: number; sighting: number | null; rev: number }[]
  const rev1 = hist.find(r => r.sighting === null && r.rev === 1)!
  const rev2 = hist.find(r => r.sighting === null && r.rev === 2)!
  expect(await callMod('redact_revision', { record: 1, revision: rev1.id, summary: 'Remove PII', agent: { harness: 'Mod' } })).toMatchObject({ failed: false, value: { revision: rev1.id, redacted: true } })
  expect(await callMod('redact_revision', { record: 1, revision: rev2.id, agent: { harness: 'Mod' } })).toMatchObject({ failed: true })

  // Merged records are refused by set_hidden so duplicates stay reachable for unmerge.
  await unpaused.call('add_record', { ids: ['⿰山東'], sightings: [{ place: 'p. 2', url: 'https://example.test/2' }] })
  unpaused.raw.run("UPDATE people SET changes = 200 WHERE id = 'testcmd00001'")
  expect((await unpaused.call('merge_records', { record: 1, duplicate_of: 2, agent: { harness: 'Test' } })).failed).toBe(false)
  expect(await callMod('set_hidden', { record: 2, hidden: true, agent: { harness: 'Mod' } })).toMatchObject({ failed: true, value: expect.stringContaining('merged') })

  // Moderator tools still work under WRITES_PAUSED=1.
  raw.run("INSERT INTO entries(id, rev, created_by, created_at, updated_at) VALUES(1, 1, 'mod1', ?, ?)", [at, at])
  await report(db, { entry: 1, sighting: null }, 'Paused test', 'mod1')
  expect((await callAs('resolve_report', { report: 1, agent: { harness: 'Mod' } }, modAuth)).failed).toBe(false)

  // A banned moderator loses moderator tool visibility and access.
  raw.run("UPDATE people SET banned_at = ? WHERE id = 'mod1'", [at])
  const bannedTools = (await (await send({ jsonrpc: '2.0', id: 4, method: 'tools/list' }, modAuth)).json() as any).result.tools.map((t: { name: string }) => t.name)
  expect(bannedTools).not.toContain('set_hidden')
  expect(await callAs('list_reports', {}, modAuth)).toMatchObject({ failed: true })
  expect(await callAs('set_hidden', { record: 1, hidden: true, agent: { harness: 'Mod' } }, modAuth)).toMatchObject({ failed: true })
})

test('add_record and edit_record set, preserve, update, and clear composition claims', async () => {
  const { call } = fixture()
  const added = await call('add_record', {
    agent: { harness: 'Antigravity', model: 'Gemini 4 Neon' },
    ids: ['⿰亻汝'],
    composition: {
      parts: [
        { part: '亻', role: 'semantic', function: '提示白讀或訓讀（福州方言字）' },
        { part: '汝', role: 'phonetic' },
      ],
    },
    sightings: [{ place: 'Lexicon p. 1', url: 'https://example.test/1' }],
  })
  expect(added.failed).toBe(false)
  const id = added.value.id as number

  const first = (await call('get_record', { record: id })).value
  expect(first.claims.find((c: { kind: string }) => c.kind === 'composition')).toMatchObject({
    kind: 'composition',
    value: '⿰亻汝',
    data: {
      parts: ['亻', '汝'],
      roles: ['semantic', 'phonetic'],
      functions: ['提示白讀或訓讀（福州方言字）', ''],
      formation: null,
    },
  })

  // Omitting composition preserves it.
  const keep = await call('edit_record', {
    agent: { harness: 'Antigravity', model: 'Gemini 4 Neon' },
    record: id,
    rev: first.rev,
    description: 'Updated note',
  })
  expect(keep.failed).toBe(false)
  expect((await call('get_record', { record: id })).value.claims.find((c: { kind: string }) => c.kind === 'composition')?.data).toMatchObject({
    functions: ['提示白讀或訓讀（福州方言字）', ''],
  })

  // Updating composition replaces roles/functions/formation.
  const updated = await call('edit_record', {
    agent: { harness: 'Antigravity', model: 'Gemini 4 Neon' },
    record: id,
    rev: keep.value.rev,
    composition: {
      formation: 'phonoSemantic',
      parts: [
        { part: '亻', role: 'semantic', function: '表示民族名' },
        { part: '汝', role: 'phonetic' },
      ],
    },
  })
  expect(updated.failed).toBe(false)
  expect((await call('get_record', { record: id })).value.claims.find((c: { kind: string }) => c.kind === 'composition')?.data).toEqual({
    parts: ['亻', '汝'],
    roles: ['semantic', 'phonetic'],
    functions: ['表示民族名', ''],
    formation: 'phonoSemantic',
  })

  // Passing null clears composition.
  const cleared = await call('edit_record', {
    agent: { harness: 'Antigravity', model: 'Gemini 4 Neon' },
    record: id,
    rev: updated.value.rev,
    composition: null,
  })
  expect(cleared.failed).toBe(false)
  expect((await call('get_record', { record: id })).value.claims.find((c: { kind: string }) => c.kind === 'composition')).toBeUndefined()

  // Formation-only composition keeps the parsed IDS parts rather than wiping them to [].
  const formOnly = await call('edit_record', {
    agent: { harness: 'Antigravity', model: 'Gemini 4 Neon' },
    record: id,
    rev: cleared.value.rev,
    composition: { formation: 'ideographic' },
  })
  expect(formOnly.failed).toBe(false)
  expect((await call('get_record', { record: id })).value.claims.find((c: { kind: string }) => c.kind === 'composition')?.data).toEqual({
    parts: ['亻', '汝'],
    roles: ['', ''],
    formation: 'ideographic',
  })

  // Changing ids and composition together with custom role and formation text.
  const swapped = await call('edit_record', {
    agent: { harness: 'Antigravity', model: 'Gemini 4 Neon' },
    record: id,
    rev: formOnly.value.rev,
    ids: ['⿰亻米'],
    composition: {
      formation: '會意兼形聲',
      parts: [
        { part: '亻', role: '亦聲', function: '度量衡「倍」字省略' },
        { part: '米', role: 'semantic' },
      ],
    },
  })
  expect(swapped.failed).toBe(false)
  expect((await call('get_record', { record: id })).value.claims.find((c: { kind: string }) => c.kind === 'composition')).toMatchObject({
    value: '⿰亻米',
    data: { parts: ['亻', '米'], roles: ['亦聲', 'semantic'], functions: ['度量衡「倍」字省略', ''], formation: '會意兼形聲' },
  })

  // Empty object, non-array parts, overlong function, and missing ids are explicitly refused.
  expect(await call('edit_record', {
    agent: { harness: 'Antigravity', model: 'Gemini 4 Neon' },
    record: id,
    rev: swapped.value.rev,
    composition: {},
  })).toMatchObject({ failed: true, value: expect.stringContaining('pass null to clear') })
  expect(await call('edit_record', {
    agent: { harness: 'Antigravity', model: 'Gemini 4 Neon' },
    record: id,
    rev: swapped.value.rev,
    composition: { parts: { part: '亻', role: 'semantic' } },
  })).toMatchObject({ failed: true, value: expect.stringContaining('must be an array') })
  expect(await call('edit_record', {
    agent: { harness: 'Antigravity', model: 'Gemini 4 Neon' },
    record: id,
    rev: swapped.value.rev,
    composition: { parts: [{ part: '亻', role: 'semantic', function: 'a'.repeat(61) }] },
  })).toMatchObject({ failed: true, value: expect.stringContaining('at most 60') })
  expect(await call('add_record', {
    agent: { harness: 'Antigravity', model: 'Gemini 4 Neon' },
    composition: { parts: [{ part: '亻', role: 'semantic' }] },
    sightings: [{ place: 'Lexicon p. 2', url: 'https://example.test/2' }],
  })).toMatchObject({ failed: true, value: expect.stringContaining('requires ids') })
})

test('add_record accepts inline base64 data:image URLs without fetching', async () => {
  const { call, raw } = fixture()
  const dataUrl = `data:image/png;base64,${Buffer.from(png).toString('base64')}`
  const added = await call('add_record', {
    ids: ['⿰立咸'],
    sightings: [{ place: '東臨江俞氏宗系表', pictures: [{ url: dataUrl, marks: [[1, 1, 6, 6]] }] }],
  })
  expect(added.failed).toBe(false)
  expect(raw.query('SELECT box, image_w FROM sighting_media').get()).toEqual({ box: '[[1,1,6,6]]', image_w: 10 })

  // Non-image data URL and invalid base64 are refused.
  expect(await call('add_record', {
    ids: ['⿰立咸'],
    sightings: [{ place: 'Bad mime', pictures: [{ url: 'data:text/plain;base64,SGVsbG8=' }] }],
  })).toMatchObject({ failed: true, value: expect.stringContaining('JPEG, PNG, or WebP') })
  expect(await call('add_record', {
    ids: ['⿰立咸'],
    sightings: [{ place: 'Bad base64', pictures: [{ url: 'data:image/png;base64,A=BC' }] }],
  })).toMatchObject({ failed: true, value: expect.stringContaining('not valid base64') })
  expect(await call('add_record', {
    ids: ['⿰立咸'],
    sightings: [{ place: 'Not png bytes', pictures: [{ url: 'data:image/png;base64,SGVsbG8=' }] }],
  })).toMatchObject({ failed: true, value: expect.stringContaining('inline picture') })
})

test('from_sighting reuses shared evidence with per-character marks, and sync_linked / edit_source update all linked entries', async () => {
  const { call, raw } = fixture()
  const dataUrl = `data:image/png;base64,${Buffer.from(png).toString('base64')}`

  // First record with an image and citation.
  const first = await call('add_record', {
    ids: ['⿰亻上'],
    sightings: [{
      place: '1959 document',
      title: '百色气象台资料',
      report_date: '1959',
      note: '仩',
      pictures: [{ url: dataUrl, marks: [[1, 1, 4, 4]] }],
    }],
  })
  expect(first.failed).toBe(false)
  const firstRec = await call('get_record', { record: first.value.code })
  const firstSighting = firstRec.value.sightings[0]

  // Second record reuses sighting 1 via from_sighting with its own crop marks and note.
  const second = await call('add_record', {
    ids: ['⿱艹𫠆'],
    sightings: [{
      from_sighting: firstSighting.id,
      marks: [[5, 5, 4, 4]],
      note: '𦭒',
    }],
  })
  expect(second.failed).toBe(false)
  const secondRec = await call('get_record', { record: second.value.code })
  const secondSighting = secondRec.value.sightings[0]
  expect(secondSighting.title).toBe('百色气象台资料')
  expect(secondSighting.note).toBe('𦭒')
  expect(secondSighting.source_id).toBe(firstSighting.source_id)
  expect(raw.query('SELECT sighting_id, box FROM sighting_media ORDER BY sighting_id').all()).toEqual([
    { sighting_id: firstSighting.id, box: '[[1,1,4,4]]' },
    { sighting_id: secondSighting.id, box: '[[5,5,4,4]]' },
  ])

  // edit_sighting with sync_linked propagates citation change to secondSighting without touching its note or box.
  const edited = await call('edit_sighting', {
    record: first.value.code,
    sighting: firstSighting.id,
    rev: firstSighting.rev,
    title: '广西仩族自治区百色气象台资料',
    publisher: '百色气象台',
    sync_linked: true,
    summary: 'sync full title',
  })
  expect(edited.failed).toBe(false)
  expect(edited.value.synced).toHaveLength(1)
  expect(edited.value.synced[0].sighting).toBe(secondSighting.id)

  const secondAfterSync = (await call('get_record', { record: second.value.code })).value.sightings[0]
  expect(secondAfterSync.title).toBe('广西仩族自治区百色气象台资料')
  expect(secondAfterSync.publisher).toBe('百色气象台')
  expect(secondAfterSync.note).toBe('𦭒')

  // edit_source updates both sightings at once by source_id.
  const sourceEdit = await call('edit_source', {
    source: secondAfterSync.source_id,
    report_date: '1960',
    summary: 'fix publication year',
  })
  expect(sourceEdit.failed).toBe(false)
  expect(sourceEdit.value.updated).toHaveLength(2)
  expect((await call('get_record', { record: first.value.code })).value.sightings[0].report_date).toBe('1960')
  expect((await call('get_record', { record: second.value.code })).value.sightings[0].report_date).toBe('1960')
})

test('a simplification distinguishes the source character from the model record', async () => {
  const { call } = fixture()
  const { value: model } = await call('add_record', {
    encodings: [{ charset: 'unicode', code: 'U+5E7F' }],
    related: [{ character: '廣', relationship: 'simplified', evidence: [1] }, { character: '摩', relationship: 'variant', evidence: [2] }],
    sightings: [sighting, { ...sighting, title: '類聚名義抄' }],
  })
  expect(model.code).toBe('R+0001')
  const { value: derived } = await call('add_record', {
    encodings: [{ charset: 'unicode', code: 'U+77FF' }],
    related: [{ character: '礦', relationship: 'simplified', evidence: [1] }, { character: model.code, relationship: 'analogical', evidence: [2] }],
    sightings: [sighting, { ...sighting, title: '简化字总表第三表' }],
  })
  for (const [record, expected] of [[model.code, [['廣', 'simplified'], ['摩', 'variant']]], [derived.code, [['礦', 'simplified'], [model.code, 'analogical']]]] as const) {
    const { value } = await call('get_record', { record })
    expect(value.status).toBe('encoded')
    expect(value.claims.filter((claim: { kind: string }) => claim.kind === 'relation')).toMatchObject(
      expected.map(([character, relationship], index) => ({ value: character, data: { relationship }, evidence: [value.sightings[index].id] })),
    )
  }
})

/** A page of box-shaped characters, 40 pixels a side and 60 apart, from (20, 20). `size` makes another picture of the same page. */
function inkPage(size = 260) {
  const data = new Uint8Array(size * size).fill(235)
  for (let v = 0; v < size; v++) for (let u = 0; u < size; u++) {
    const x = (u + 40) % 60, y = (v + 40) % 60
    if (u >= 20 && v >= 20 && x < 40 && y < 40 && (x % 18 < 4 || y % 18 < 4) && u < 200 && v < 200) data[v * size + u] = 30
  }
  return encode({ width: size, height: size, data, channels: 1 })
}
const page = 'https://img.example/page.png'
const inked = () => pictures(url => new Response(inkPage(url.includes('other') ? 270 : 260) as BodyInit, { headers: { 'content-type': 'image/png' } }))
const marked = (box: number[], url = page) => ({ place: 'A book', title: 'Book', pictures: [{ url, marks: [box] }] })

test('a box on blank paper is refused before anything is stored, and one through strokes is stored with a warning', async () => {
  const { call, count, objects } = fixture()
  inked()
  const blank = await call('add_record', { ids: ['⿰山東'], sightings: [marked([206, 150, 40, 40])] })
  expect(blank).toMatchObject({ failed: true, value: expect.stringContaining('blank paper') })
  expect([count('entries'), count('sightings'), objects.size]).toEqual([0, 0, 0])
  const cut = await call('add_record', { ids: ['⿰山東'], sightings: [marked([98, 77, 46, 46])] })
  expect(cut.failed).toBe(false)
  expect(cut.value.warnings).toEqual([expect.stringContaining('[98, 77, 46, 46] cuts through strokes')])
  const whole = await call('add_record', { ids: ['⿰山西'], sightings: [marked([77, 77, 46, 46])] })
  expect(whole.value.warnings).toBeUndefined()
})

test('the same picture and box twice is refused on one record and told on another', async () => {
  const { call, count } = fixture()
  inked()
  const box = [77, 77, 46, 46], next = [17, 77, 46, 46]
  expect(await call('add_record', { ids: ['⿰山東'], sightings: [marked(box), { ...marked(box), title: 'Other title' }] })).toMatchObject({ failed: true, value: expect.stringContaining('twice') })
  expect(count('entries')).toBe(0)
  await call('add_record', { ids: ['⿰山東'], sightings: [marked(box)] })
  expect(await call('add_sighting', { record: 1, ...marked(box) })).toMatchObject({ failed: true, value: expect.stringContaining('R+0001, sighting 1, already shows') })
  expect(await call('add_sighting', { record: 1, from_sighting: 1, marks: [box] })).toMatchObject({ failed: true, value: expect.stringContaining('sighting 1') })
  expect((await call('add_sighting', { record: 1, ...marked(next) })).value.warnings).toBeUndefined()
  // One box of several repeated is the same evidence too, and the answer names it.
  const several = { place: 'A book', pictures: [{ url: page, marks: [[137, 137, 46, 46], box] }] }
  expect((await call('add_sighting', { record: 1, ...several })).value).toContain('[77, 77, 46, 46]')
  // Another file of the same page is another picture.
  expect((await call('add_sighting', { record: 1, ...marked(box, 'https://img.example/other.png') })).value.warnings).toBeUndefined()
  const second = await call('add_record', { ids: ['⿰山西'], sightings: [marked([78, 77, 46, 46])] })
  expect(second.value.warnings).toEqual([expect.stringContaining('R+0001, sighting 1, already marks the place')])
})

test('an edit is held to the marks it changes', async () => {
  const { call, raw } = fixture()
  inked()
  await call('add_record', { ids: ['⿰山東'], sightings: [marked([77, 77, 46, 46]), marked([17, 77, 46, 46])] })
  // A box that came in before the check, such as one drawn by a person on the page.
  raw.run("UPDATE sighting_media SET box = '[[206,150,40,40]]' WHERE sighting_id = 1")
  const [first] = (await call('get_record', { record: 1 })).value.sightings
  const kept = { url: first.pictures[0].url, marks: first.pictures[0].marks }
  expect(await call('edit_sighting', { record: 1, sighting: 1, rev: 1, place: 'Another book', pictures: [kept] })).toMatchObject({ failed: false, value: { rev: 2 } })
  expect((await call('edit_sighting', { record: 1, sighting: 1, rev: 2, pictures: [{ url: kept.url, marks: [[207, 150, 40, 40]] }] })).value).toContain('blank paper')
  expect((await call('edit_sighting', { record: 1, sighting: 1, rev: 2, pictures: [{ url: kept.url, marks: [[17, 77, 46, 46]] }] })).value).toContain('sighting 2, already shows')
  // The old mark stays while another is added beside it, and the same mark twice is refused.
  const both = await call('edit_sighting', { record: 1, sighting: 1, rev: 2, pictures: [{ url: kept.url, marks: [[206, 150, 40, 40], [77, 137, 46, 46]] }] })
  expect(both).toMatchObject({ failed: false, value: { rev: 3 } })
  expect((await call('edit_sighting', { record: 1, sighting: 1, rev: 3, pictures: [{ url: kept.url, marks: [[77, 137, 46, 46]] }, { url: kept.url, marks: [[77, 137, 46, 46]] }] })).value).toContain('twice')
  const moved = await call('edit_sighting', { record: 1, sighting: 1, rev: 3, pictures: [{ url: kept.url, marks: [[137, 77, 46, 46]] }] })
  expect(moved).toMatchObject({ failed: false, value: { rev: 4 } })
  expect(moved.value.warnings).toBeUndefined()
})

test('a description missing from its own quotation is told, on each tool that can bring it in', async () => {
  const { call } = fixture()
  const quoting = (text: string) => ({ ...sighting, quotes: [{ text }] })
  const added = await call('add_record', { ids: ['⿰口杉'], sightings: [quoting('⿰口彬，pin')] })
  expect(added.value.warnings).toEqual([expect.stringMatching(/⿰口彬.*⿰口杉/)])
  expect((await call('add_sighting', { record: 1, ...quoting('⿰口杉') })).value.warnings).toBeUndefined()
  expect((await call('add_sighting', { record: 1, ...quoting('⿱口杉') })).value.warnings).toHaveLength(1)
  expect((await call('edit_sighting', { record: 1, sighting: 2, rev: 1, quotes: [{ text: '⿰口林' }] })).value.warnings).toHaveLength(1)
  expect((await call('edit_sighting', { record: 1, sighting: 2, rev: 2, page: '3' })).value.warnings).toBeUndefined()
  expect((await call('edit_record', { record: 1, rev: 1, description: 'A note.' })).value.warnings).toBeUndefined()
  expect((await call('edit_record', { record: 1, rev: 2, ids: ['⿰口彭'] })).value.warnings).toHaveLength(1)
})

test('a reading with a letter its work uses nowhere else is told', async () => {
  const { call, raw } = fixture()
  const from = { place: 'A page', title: 'Word list', url: 'https://example.test/list' }
  const reading = (text: string, doculect = 'pcc') => ({ text, doculect, evidence: [1] })
  await call('add_record', { ids: ['⿰山東'], readings: [reading('mɯ5')], sightings: [from] })
  // The work's other readings, on records of their own.
  raw.exec('CREATE TEMP TABLE numbers AS WITH RECURSIVE n(value) AS (VALUES(2) UNION ALL SELECT value + 1 FROM n WHERE value < 60) SELECT value FROM n')
  raw.exec(`INSERT INTO entries SELECT ${(raw.query("SELECT name FROM pragma_table_info('entries')").all() as { name: string }[]).map(({ name }) => name === 'id' ? 'n.value' : `e.${name}`).join(', ')} FROM entries e, numbers n WHERE e.id = 1`)
  raw.exec(`INSERT INTO sightings SELECT ${(raw.query("SELECT name FROM pragma_table_info('sightings')").all() as { name: string }[]).map(({ name }) => name === 'id' || name === 'entry_id' || name === 'first_entry' ? 'n.value' : `s.${name}`).join(', ')} FROM sightings s, numbers n WHERE s.id = 1`)
  raw.exec("INSERT INTO claims(entry_id, position, key, kind, value, data, sightings) SELECT n.value, 9, 'reading1', 'reading', 'mɯ5', '{\"doculect\":\"pcc\"}', json_array(n.value) FROM numbers n")
  const strange = await call('add_record', { ids: ['⿰山西'], readings: [reading('mu5')], sightings: [from] })
  expect(strange.value.warnings).toEqual([expect.stringMatching(/mu5 uses u,.*Word list/)])
  expect((await call('add_record', { ids: ['⿰山南'], readings: [reading('mɯ5'), reading('mu5', 'cmn')], sightings: [from] })).value.warnings).toBeUndefined()
  const { rev } = (await call('get_record', { record: strange.value.id })).value
  expect((await call('edit_record', { record: strange.value.id, rev, description: 'A note.' })).value.warnings).toBeUndefined()
})

test('an answer shows each place its call marked, with the box in red and the description to compare it with', async () => {
  const { send, ensureAuth } = fixture()
  inked()
  let id = 0
  const answer = async (name: string, args: unknown) => (await (await send({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }, ensureAuth())).json() as any).result.content as { type: string; text?: string; data?: string; mimeType?: string }[]
  const added = await answer('add_record', { ids: ['⿰山東'], sightings: [{ place: 'A book', pictures: [{ url: page, marks: [[77, 77, 46, 46], [17, 77, 46, 46]] }] }] })
  expect(added.map(part => part.type)).toEqual(['text', 'text', 'text', 'image', 'text', 'image'])
  expect(added[1].text).toContain('compare the character inside the box with the description ⿰山東')
  expect([added[2].text, added[4].text]).toEqual(['Newly marked picture 1, box [77, 77, 46, 46]:', 'Newly marked picture 1, box [17, 77, 46, 46]:'])
  expect(added[3].mimeType).toBe('image/png')
  const view = decode(Buffer.from(added[3].data!, 'base64'))
  expect(Math.max(view.width, view.height)).toBe(320)
  const reds = Array.from({ length: view.width * view.height }, (_, at) => view.data.slice(at * view.channels, at * view.channels + 3)).filter(([r, g, b]) => r > 180 && g < 60 && b < 80)
  expect(reds.length).toBeGreaterThan(200)
  // A refused box is shown where it stands; an edit shows the marks it adds, and none when it adds none.
  expect((await answer('add_sighting', { record: 1, ...marked([206, 150, 40, 40]) })).map(part => part.type)).toEqual(['text', 'text', 'text', 'image'])
  const again = await answer('add_sighting', { record: 1, ...marked([17, 77, 46, 46]) })
  expect(again.map(part => part.type)).toEqual(['text', 'text', 'text', 'image'])
  expect(again[0].text).toMatch(/already shows.*Nothing was saved/)
  const moved = await answer('edit_sighting', { record: 1, sighting: 1, rev: 1, pictures: [{ url: JSON.parse((await answer('get_record', { record: 1 }))[0].text!).sightings[0].pictures[0].url, marks: [[77, 77, 46, 46], [137, 77, 46, 46]] }] })
  expect(moved.filter(part => part.type === 'text').at(-1)?.text).toBe('Newly marked picture 1, box [137, 77, 46, 46]:')
  expect(moved.filter(part => part.type === 'image')).toHaveLength(1)
  expect(await answer('edit_sighting', { record: 1, sighting: 1, rev: 2, page: '4' })).toHaveLength(1)
})

test('a marked place that cannot be shown is told, on a stored entry and on a refused one', async () => {
  const { call } = fixture()
  inked()
  const draw = spyOn(pixels, 'boxView').mockRejectedValue(new Error('no renderer')), log = spyOn(console, 'warn').mockImplementation(() => {})
  try {
    const stored = await call('add_record', { ids: ['⿰山東'], sightings: [marked([77, 77, 46, 46])] })
    expect(stored).toMatchObject({ failed: false, value: { warnings: [expect.stringContaining('One marked place could not be shown')] } })
    expect((await call('add_sighting', { record: 1, ...marked([206, 150, 40, 40]) })).value).toMatch(/blank paper.*could not be shown.*Nothing was saved/)
  } finally { draw.mockRestore(); log.mockRestore() }
})

test('evidence is not moved to a record that shows the same picture and box already', async () => {
  const { call, raw } = fixture()
  inked()
  const box = [77, 77, 46, 46], next = [17, 77, 46, 46]
  await call('add_record', { ids: ['⿰山東'], sightings: [marked(box), marked(next)] })
  await call('add_record', { ids: ['⿰山西'], sightings: [marked(box)] })
  const move = { record: 1, sighting: 1, rev: 1, to: 2, agent: { harness: 'Test' } }
  const same = await call('move_sighting', move)
  expect(same).toMatchObject({ failed: true, value: expect.stringMatching(/R\+0002, sighting 3, already shows .*Nothing was moved.*remove_sighting/) })
  expect(raw.query('SELECT entry_id FROM sightings WHERE id = 1').get()).toEqual({ entry_id: 1 })
  // A box one sighting holds twice, from before the check, does not hold back its move.
  raw.run(`UPDATE sighting_media SET box = '[[17,77,46,46],[17,77,46,46]]' WHERE sighting_id = 2`)
  expect(await call('move_sighting', { ...move, sighting: 2 })).toMatchObject({ failed: false, value: { moved: true } })
  expect(raw.query('SELECT entry_id FROM sightings WHERE id = 2').get()).toEqual({ entry_id: 2 })
})

test('add_record with import_name attaches records to a named import awaiting review', async () => {
  const { call, raw, count } = fixture()
  const first = await call('add_record', { ids: ['⿰山東'], sightings: [sighting], import_name: 'WS2026 list' })
  const second = await call('add_record', { ids: ['⿰山西'], sightings: [sighting], import_name: 'WS2026 list' })
  expect(first.failed).toBe(false)
  expect(second.failed).toBe(false)
  expect(count('imports')).toBe(1)
  expect(raw.query('SELECT name, total, pending FROM imports WHERE id = 1').get()).toEqual({ name: 'WS2026 list', total: 2, pending: 2 })
  expect(raw.query('SELECT id, import_id, reviewed_at FROM entries ORDER BY id').all()).toEqual([
    { id: 1, import_id: 1, reviewed_at: null },
    { id: 2, import_id: 1, reviewed_at: null },
  ])
  expect(raw.query("SELECT n FROM tag_counts WHERE tag = 'n:review'").get()).toEqual({ n: 2 })
  expect((await call('get_record', { record: 1 })).value).toMatchObject({
    id: 1,
    import: { id: 1, name: 'WS2026 list' },
    awaiting_review: true,
  })
  const tooLong = await call('add_record', { ids: ['⿰山南'], sightings: [sighting], import_name: 'a'.repeat(201) })
  expect(tooLong.failed).toBe(true)
  expect(tooLong.value).toContain('import_name')
})

test('add_record refuses a record whose only source is a composition page', async () => {
  const { call, count } = fixture()
  const composed = { place: 'zi.tools', url: 'https://zi.tools/?secondary=ids&seq=%E2%BF%B0%E6%AD%BB%E6%89%81' }
  const agent = { harness: 'Test' }
  expect(await call('add_record', { ids: ['⿰死扁'], sightings: [composed], agent })).toMatchObject({ failed: true, value: expect.stringContaining('composition tool') })
  expect(count('entries')).toBe(0)
  // Words nobody else can find are no publication; a message says the group it was sent to.
  const message = { author: 'Someone', container: 'A group', publisher: 'QQ' }
  expect((await call('add_record', { ids: ['⿰死扁'], sightings: [{ ...composed, author: 'Someone', quotes: [{ text: 'I made it' }] }], agent })).failed).toBe(true)
  expect((await call('add_record', { ids: ['⿰死扁'], sightings: [{ ...composed, ...message }], agent })).failed).toBe(false)
  expect((await call('add_record', { ids: ['⿰虎扁'], sightings: [{ ...composed, vias: [{ ...message, quote: 'seen on a sign' }] }], agent })).failed).toBe(false)
  expect((await call('add_record', { ids: ['⿰山東'], sightings: [composed, sighting], agent })).failed).toBe(false)
  expect((await call('add_sighting', { record: '1', ...composed, agent })).failed).toBe(false)
  expect(count('entries')).toBe(3)
})

test('an agent hears of the warning of the account it acts for, and may confirm it', async () => {
  const { call, count } = fixture()
  const agent = { harness: 'Test' }, tool = { place: 'zi.tools', url: 'https://zi.tools/?secondary=ids' }
  for (const ids of ['⿰死扁', '⿰虎扁']) expect((await call('add_record', { ids: [ids], sightings: [tool], agent })).value).not.toContain('confirm_warning')
  expect(await call('add_record', { ids: ['⿰山東'], sightings: [tool], agent })).toMatchObject({ failed: true, value: expect.stringContaining('confirm_warning: 1') })
  expect(await call('add_record', { ids: ['⿰人人'], sightings: [sighting], agent })).toMatchObject({ failed: true, value: expect.stringContaining('⿰虎扁') })
  expect(count('entries')).toBe(0)
  expect((await call('add_record', { ids: ['⿰人人'], sightings: [sighting], agent, confirm_warning: 1 })).failed).toBe(false)
  expect((await call('add_record', { ids: ['⿰一人'], sightings: [sighting], agent })).failed).toBe(false)
})

test('a merged number says nothing once a moderator has hidden the record at the end of its way', async () => {
  const { call, raw } = fixture()
  const agent = { harness: 'Test' }
  for (const ids of ['⿰死扁', '⿰虎扁', '⿰山東']) expect((await call('add_record', { ids: [ids], sightings: [sighting], agent })).failed).toBe(false)
  raw.exec('UPDATE entries SET merged_into = id - 1 WHERE id > 1')
  expect((await call('get_record', { record: 3 })).value).toMatchObject({ merged_into: { id: 2 } })
  raw.exec("UPDATE entries SET hidden_at = '2026-01-01' WHERE id = 1")
  for (const record of [2, 3]) {
    const missing = { failed: true, value: (await call('get_record', { record: 99 })).value }
    expect(await call('get_record', { record })).toMatchObject(missing)
    expect(await call('get_history', { record })).toMatchObject(missing)
    expect(await call('add_comment', { record, body: 'x', agent })).toMatchObject(missing)
  }
})

test('add_record takes a self-made character with its publication and a response, and no page of this site', async () => {
  const { call, count, raw } = fixture()
  const agent = { harness: 'Test' }, post = { place: 'A post', url: 'https://example.test/post' }
  const made = { ids: ['⿰死扁'], tags: ['自造字'], agent }
  expect(await call('add_record', { ids: ['⿰死扁'], sightings: [{ place: 'R', url: 'https://rare.glyphatlas.org/en/R+0001' }], agent })).toMatchObject({ failed: true })
  expect(await call('add_record', { ...made, sightings: [post] })).toMatchObject({ failed: true })
  expect(count('entries')).toBe(0)
  expect((await call('add_record', { ...made, sightings: [{ ...post, reaction_by: '某讀者', reaction_where: 'a letter in 某刊 3' }] })).failed).toBe(false)
  const { value } = await call('get_record', { record: '1' }) as any
  expect(value.sightings[0]).toMatchObject({ reaction_by: '某讀者', reaction_where: 'a letter in 某刊 3' })
  expect((await call('edit_sighting', { record: 1, sighting: 1, rev: value.sightings[0].rev, page: '2', agent })).failed).toBe(false)
  expect(raw.query('SELECT page, reaction_by, reaction_where FROM sightings').all()).toEqual([{ page: '2', reaction_by: '某讀者', reaction_where: 'a letter in 某刊 3' }])
})

test('out-of-range or invalid strokes are refused without clearing the existing stroke count', async () => {
  const { call, send } = fixture()
  const { result } = await (await send({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).json() as any
  for (const name of ['add_record', 'edit_record', 'split_sighting']) {
    const tool = result.tools.find((t: { name: string }) => t.name === name)
    expect(tool.inputSchema.properties.strokes).toMatchObject({ type: ['integer', 'null'], minimum: 0, maximum: 199 })
  }

  // add_record rejects out-of-range strokes.
  expect(await call('add_record', { ids: ['⿰木木'], strokes: 10000000, sightings: [sighting] })).toMatchObject({
    failed: true,
    value: expect.stringContaining('0 to 199'),
  })

  // Create a record with 199 strokes.
  expect((await call('add_record', { ids: ['⿰木木'], strokes: 199, sightings: [sighting] })).failed).toBe(false)
  expect((await call('get_record', { record: 1 })).value.strokes).toBe(199)

  // Large, negative, fractional, non-numeric, and boolean stroke values are all refused and preserve 199.
  for (const bad of [10000000, 200, -1, 12.5, 'abc', true, {}]) {
    expect(await call('edit_record', { record: 1, rev: 1, strokes: bad })).toMatchObject({
      failed: true,
      value: expect.stringContaining('0 to 199'),
    })
    expect((await call('get_record', { record: 1 })).value).toMatchObject({ rev: 1, strokes: 199 })
  }

  // Omitting strokes preserves 199; explicit null clears it.
  expect((await call('edit_record', { record: 1, rev: 1, description: 'Kept.' })).failed).toBe(false)
  expect((await call('get_record', { record: 1 })).value).toMatchObject({ rev: 2, strokes: 199 })
  expect((await call('edit_record', { record: 1, rev: 2, strokes: null })).failed).toBe(false)
  expect((await call('get_record', { record: 1 })).value).toMatchObject({ rev: 3, strokes: null })
})
