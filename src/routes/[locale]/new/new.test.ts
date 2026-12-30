import { expect, test } from 'bun:test'
import { ADD_SIGHTINGS_MAX } from '$lib/limits'
import { SIGHTING_START } from '$lib/scripts'
import { openTestDb } from '$lib/server/testdb'
import { tagList } from '$lib/server/tags'
import { setHidden } from '$lib/server/entries'
import { actions, load } from './+page.server'

const png = new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,10,0,0,0,10,8,6,0,0,0,0,0,0,0])
const picture = (height = 10) => { const bytes = png.slice(); bytes[23] = height; return new File([bytes], 'page.png', { type: 'image/png' }) }

function fixture(limit?: (key: { key: string }) => Promise<{ success: boolean }>) {
  const { db, raw } = openTestDb()
  const objects = new Map<string, Uint8Array>()
  const event = (form = new FormData(), query = '') => ({
    request: { formData: async () => form }, url: new URL(`https://example.test/en/new${query}`),
    params: { locale: 'en' }, locals: { person: null },
    platform: { env: { DB: db, MEDIA: { put: async (key: string, bytes: Uint8Array) => objects.set(key, bytes) }, ...(limit ? { ADDS: { limit } } : {}) } },
    cookies: { set() {} }, getClientAddress: () => '127.0.0.1',
  }) as any
  const count = (table: string) => (raw.query(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n
  return { db, raw, event, objects, count }
}

type Section = { pictures?: File[]; types?: string[] } & Partial<Record<'place' | 'url' | 'title' | 'author' | 'page' | 'original_date' | 'note' | 'via_url' | 'via_title' | 'self_made' | 'reaction_by' | 'reaction_where', string>>

// The form as the page sends it: the record's fields, then each sighting behind its opening field, its
// pickers sending `image`, `thumb` and `box` together.
function page(sightings: Section[], record: Record<string, string | string[]> = {}) {
  const form = new FormData()
  const put = (name: string, value: string | string[]) => { for (const item of [value].flat()) form.append(name, item) }
  for (const [name, value] of Object.entries(record)) put(name, value)
  for (const { pictures = [], ...fields } of sightings) {
    form.append(SIGHTING_START, '')
    for (const file of pictures.length ? pictures : [new File([], '')]) { form.append('image', file); form.append('thumb', new File([], '')); form.append('box', '') }
    for (const [name, value] of Object.entries(fields)) put(name, value as string | string[])
  }
  return form
}

test('the form starts from a visible sighting', async () => {
  const { db, raw, event } = fixture()
  const form = page([{ place: 'A dictionary', url: 'https://example.test/book', title: 'Book', page: '12', original_date: '1617', note: 'only this character' }])
  await expect(actions.default(event(form))).rejects.toMatchObject({ status: 303 })
  const tags = await tagList(db)
  expect(tags).toHaveLength(59)
  expect(await load(event(undefined, '?sighting=1'))).toEqual({ seed: { id: 1, entry: 1, values: { url: 'https://example.test/book', title: 'Book', author: null, publisher: null, report_date: null, container: null, source_kind: null, publication_kind: 'website', volume: null, number: null, vias: [], place: 'A dictionary', original_date: '1617', page: '12' }, pictures: [] }, atlasPrefill: null, tags, groups: [], warning: null })
  expect(await load(event())).toEqual({ seed: null, atlasPrefill: null, tags, groups: [], warning: null })
  expect(await load(event(undefined, '?sighting=9'))).toEqual({ seed: null, atlasPrefill: null, tags, groups: [], warning: null })
  const moderator = (raw.query('SELECT id FROM people LIMIT 1').get() as { id: string }).id
  await setHidden(db, { entry: 1 }, true, { actor: moderator, ip: null }, null)
  expect(await load(event(undefined, '?sighting=1'))).toEqual({ seed: null, atlasPrefill: null, tags, groups: [], warning: null })
})

test('a via link satisfies the picture or link rule, must be a web link, and is seeded', async () => {
  const { event } = fixture()
  const sighting: Section = { place: 'A page', via_title: 'A post' }
  expect(await actions.default(event(page([sighting])))).toMatchObject({ status: 400, data: { error: 'evidence', sighting: 1 } })
  sighting.via_url = 'javascript:alert(1)'
  expect(await actions.default(event(page([sighting])))).toMatchObject({ status: 400, data: { error: 'evidence', sighting: 1 } })
  sighting.via_url = 'https://example.test/post/1'; sighting.title = 'Book'
  await expect(actions.default(event(page([sighting])))).rejects.toMatchObject({ status: 303 })
  expect((await load(event(undefined, '?sighting=1')) as any).seed.values).toMatchObject({ title: 'Book', vias: [{ url: 'https://example.test/post/1', title: 'A post', author: null, publisher: null, report_date: null }] })
})

test('each description is a value of its own, in the order given', async () => {
  const { event, raw } = fixture()
  const form = page([{ place: 'A shop sign', url: 'https://example.test/sign' }], { ids: ['⿰山東', '⿱山東', ' ', '⿰山東', '⿰山⿻日木'] })
  await expect(actions.default(event(form))).rejects.toMatchObject({ status: 303, location: '/en/R+0001' })
  expect(raw.query("SELECT value FROM claims WHERE kind = 'ids' ORDER BY position").all()).toEqual([{ value: '⿰山東' }, { value: '⿱山東' }, { value: '⿰山⿻日木' }])
  expect(raw.query('SELECT ids FROM entries').get()).toEqual({ ids: '⿰山東' })
})

test('too many descriptions come back as they were typed', async () => {
  const { event, count } = fixture()
  const ids = Array.from({ length: 21 }, (_, index) => `⿰山${String.fromCodePoint(0x4e00 + index)}`)
  const result = await actions.default(event(page([{ place: 'A sign', url: 'https://example.test/sign' }], { ids }))) as any
  expect(result).toMatchObject({ status: 400, data: { error: 'ids', sighting: 0 } })
  expect(result.data.values.claims.map((claim: { value: string }) => claim.value)).toEqual(ids)
  expect(count('entries')).toBe(0)
})

test('a record is saved with every sighting of the form', async () => {
  const { event, raw, count, objects } = fixture()
  const book = { title: 'Zidian', author: 'Mei Yingzuo' }
  const form = page([
    { place: 'Page 12', ...book, types: ['definition', 'reading'], pictures: [picture(10), picture(11)] },
    { place: 'Page 40', ...book, note: 'a second form', pictures: [picture(13)] },
    { place: 'A post', url: 'https://example.test/post' },
  ], { ids: '⿰山東', description: 'Seen three times' })
  await expect(actions.default(event(form))).rejects.toMatchObject({ status: 303, location: '/en/R+0001' })
  expect(count('entries')).toBe(1)
  expect(raw.query('SELECT entry_id, first_entry, place, note, types FROM sightings ORDER BY id').all()).toEqual([
    { entry_id: 1, first_entry: 1, place: 'Page 12', note: null, types: '["definition","reading"]' },
    { entry_id: 1, first_entry: 1, place: 'Page 40', note: 'a second form', types: null },
    { entry_id: 1, first_entry: 1, place: 'A post', note: null, types: null },
  ])
  // The two pages cite one book; the post cites its link.
  expect(raw.query('SELECT title, url FROM sources ORDER BY id').all()).toEqual([{ title: 'Zidian', url: null }, { title: null, url: 'https://example.test/post' }])
  expect(raw.query('SELECT c.title, c.url FROM sightings s JOIN sources c ON c.id = s.source_id ORDER BY s.id').all()).toEqual([{ title: 'Zidian', url: null }, { title: 'Zidian', url: null }, { title: null, url: 'https://example.test/post' }])
  expect(raw.query('SELECT sighting_id, count(*) AS n FROM sighting_media GROUP BY sighting_id ORDER BY sighting_id').all()).toEqual([{ sighting_id: 1, n: 2 }, { sighting_id: 2, n: 1 }])
  expect(objects.size).toBe(3)
  expect(raw.query('SELECT kind, sighting_id FROM revisions ORDER BY id').all()).toEqual([{ kind: 'create', sighting_id: null }, { kind: 'sighting', sighting_id: 1 }, { kind: 'sighting', sighting_id: 2 }, { kind: 'sighting', sighting_id: 3 }])
  expect(raw.query('SELECT sightings, cover_place FROM entries').get()).toEqual({ sightings: 3, cover_place: 'Page 12' })
})

// A meaning, a reading under it and a related character under both, as the rows of the form send them.
const linked = {
  ids: '⿰山東',
  meaning: 'east', meaning_key: 'mean0001',
  reading: 'tung', reading_doculect: 'hak', reading_key: 'read0001', 'under.read0001': 'mean0001',
  related_characters_present: '1', related_character: '東', related_relationship: 'usage', related_difference: '', related_evidence: '', related_key: 'rela0001',
  'under.rela0001': ['mean0001', 'read0001'],
}

test('a claim names the evidence of the form by its place, and is saved with the ids', async () => {
  const { event, raw } = fixture()
  // An earlier record, so that a place and an id are different numbers.
  await expect(actions.default(event(page([{ place: 'Elsewhere', url: 'https://example.test/0' }])))).rejects.toMatchObject({ status: 303 })
  const form = page([{}, { place: 'Page 12', url: 'https://example.test/12' }, { place: 'Page 40', url: 'https://example.test/40' }],
    { ...linked, 'sightings.mean0001': ['2', '3'], 'sightings.read0001': ['1', '3', '9'], 'sightings.rela0001': '2' })
  await expect(actions.default(event(form))).rejects.toMatchObject({ status: 303, location: '/en/R+0002' })
  expect(raw.query('SELECT id, place FROM sightings WHERE entry_id = 2 ORDER BY id').all()).toEqual([{ id: 2, place: 'Page 12' }, { id: 3, place: 'Page 40' }])
  // The first section was left empty and the ninth does not exist, so neither is evidence of anything.
  const stored = [
    { key: 'read0001', kind: 'reading', sightings: '[3]', under: '["mean0001"]' },
    { key: 'mean0001', kind: 'meaning', sightings: '[2,3]', under: '[]' },
    { key: 'rela0001', kind: 'relation', sightings: '[2]', under: '["mean0001","read0001"]' },
  ]
  expect(raw.query("SELECT key, kind, sightings, under FROM claims WHERE entry_id = 2 AND kind != 'ids' ORDER BY position").all()).toEqual(stored)
  const created = JSON.parse((raw.query("SELECT snapshot FROM revisions WHERE entry_id = 2 AND kind = 'create'").get() as { snapshot: string }).snapshot)
  expect(created.claims.slice(1).map((claim: any) => ({ key: claim.key, kind: claim.kind, sightings: JSON.stringify(claim.sightings), under: JSON.stringify(claim.under) }))).toEqual(stored)
})

test('a form that is sent back keeps each claim on the evidence it named', async () => {
  const { event, count } = fixture()
  const form = page([{}, { place: 'Page 12', url: 'https://example.test/12' }, { place: 'Page 40', note: 'no picture' }], { ...linked, 'sightings.mean0001': ['1', '2', '3'], 'sightings.rela0001': '3' })
  const result = await actions.default(event(form)) as any
  expect(result).toMatchObject({ status: 400, data: { error: 'evidence', sighting: 2 } })
  // The page shows the two sections that were filled in, and the claims name them by their new places.
  expect(result.data.values.sightings).toHaveLength(2)
  expect(result.data.values.claims.slice(1).map((claim: any) => [claim.key, claim.sightings, claim.under])).toEqual([['read0001', [], ['mean0001']], ['mean0001', [1, 2], []], ['rela0001', [2], ['mean0001', 'read0001']]])
  expect(count('claims')).toBe(0)
})

test('a claim under something that is not in the form stops it', async () => {
  const { event, count } = fixture()
  const result = await actions.default(event(page([{ place: 'Page 12', url: 'https://example.test/12' }], { ...linked, 'under.rela0001': ['mean0001', 'nosuch00'] }))) as any
  expect(result).toMatchObject({ status: 400, data: { error: 'links', sighting: 0 } })
  expect(count('entries')).toBe(0)
})

test('a later sighting without a picture or a link stops the whole form', async () => {
  const { event, count, objects } = fixture()
  const form = page([{ place: 'Page 12', title: 'Zidian', pictures: [picture()] }, { place: 'Page 40', title: 'Zidian', note: 'no picture' }], { ids: '⿰山東' })
  const result = await actions.default(event(form)) as any
  expect(result).toMatchObject({ status: 400, data: { error: 'evidence', sighting: 2 } })
  // What was typed comes back for every sighting.
  expect(result.data.values.sightings).toMatchObject([{ place: 'Page 12', title: 'Zidian' }, { place: 'Page 40', title: 'Zidian', note: 'no picture' }])
  expect(result.data.values.claims).toMatchObject([{ kind: 'ids', value: '⿰山東' }])
  for (const table of ['entries', 'sightings', 'sighting_media', 'sources', 'revisions', 'claims']) expect(count(table)).toBe(0)
  expect(objects.size).toBe(0)
})

test('a later sighting needs a picture or a link, and readable pictures, before anything is stored', async () => {
  const { event, count, objects } = fixture()
  const bare = page([{ place: 'Page 12', pictures: [picture()] }, { place: 'Page 40', title: 'Zidian' }])
  expect(await actions.default(event(bare))).toMatchObject({ status: 400, data: { error: 'evidence', sighting: 2 } })
  const unreadable = page([{ place: 'Page 12', pictures: [picture()] }, { place: 'Page 40', pictures: [new File(['not a picture'], 'page.png', { type: 'image/png' })] }])
  expect(await actions.default(event(unreadable))).toMatchObject({ status: 400, data: { error: 'image', sighting: 2 } })
  expect(count('entries')).toBe(0)
  expect(objects.size).toBe(0)
})

test('a sighting left empty is passed over, and a form needs one', async () => {
  const { event, count } = fixture()
  const bare = await actions.default(event(page([{}, {}], { ids: '⿰山東' }))) as any
  expect(bare).toMatchObject({ status: 400, data: { error: 'evidence', sighting: 1, values: { sightings: [] } } })
  expect(await actions.default(event(new FormData()))).toMatchObject({ status: 400, data: { error: 'evidence', sighting: 1 } })
  const flat = new FormData(); flat.set('place', 'A sign'); flat.set('url', 'https://example.test/flat')
  await expect(actions.default(event(flat))).rejects.toMatchObject({ status: 303 })
  await expect(actions.default(event(page([{}, { place: 'A sign', url: 'https://example.test/sign' }, {}])))).rejects.toMatchObject({ status: 303 })
  expect(count('sightings')).toBe(2)
})

test('fields outside a sighting are not read as one', async () => {
  const { event, raw } = fixture()
  const form = new FormData()
  form.set('place', 'Before any sighting'); form.set('url', 'https://example.test/stray')
  form.append(SIGHTING_START, ''); form.set('title', 'Book'); form.append('place', 'Page 3'); form.append('url', 'https://example.test/book')
  form.set('description', 'After the sightings')
  await expect(actions.default(event(form))).rejects.toMatchObject({ status: 303 })
  expect(raw.query('SELECT place FROM sightings').all()).toEqual([{ place: 'Page 3' }])
  expect(raw.query('SELECT description FROM entries').get()).toEqual({ description: 'After the sightings' })
})

test('every sighting after the first takes one more add from the rate window', async () => {
  // The request itself takes the first.
  let left = 3
  const { event, count, objects } = fixture(async () => ({ success: left-- > 0 }))
  const sighting = (n: number): Section => ({ place: `Page ${n}`, url: `https://example.test/${n}`, pictures: [picture(10 + n)] })
  const result = await actions.default(event(page([sighting(1), sighting(2), sighting(3), sighting(4)]))) as any
  expect(result).toMatchObject({ status: 429, data: { error: 'slow', sighting: 0 } })
  expect(result.data.values.sightings).toHaveLength(4)
  expect(count('entries')).toBe(0)
  expect(objects.size).toBe(0)
  left = 3
  await expect(actions.default(event(page([sighting(1), sighting(2), sighting(3)])))).rejects.toMatchObject({ status: 303 })
  expect(count('sightings')).toBe(3)
})

test('a form holds a limited number of sightings', async () => {
  const { event, count } = fixture()
  const sightings = Array.from({ length: ADD_SIGHTINGS_MAX + 1 }, (_, n) => ({ place: `Page ${n}`, url: `https://example.test/${n}` }))
  expect(await actions.default(event(page(sightings)))).toMatchObject({ status: 400, data: { error: 'sightingsMax' } })
  expect(count('entries')).toBe(0)
  await expect(actions.default(event(page(sightings.slice(1))))).rejects.toMatchObject({ status: 303 })
  expect(count('sightings')).toBe(ADD_SIGHTINGS_MAX)
})

test('a picture alone is enough for a sighting', async () => {
  const { event, count } = fixture()
  await expect(actions.default(event(page([{ pictures: [picture()] }], { ids: '⿰山東' })))).rejects.toMatchObject({ status: 303 })
  expect(count('sightings')).toBe(1)
  expect(count('sighting_media')).toBe(1)
})

test('intra-batch @place cites resolve across skipped empty sections and reject cycles', async () => {
  const { event, raw, count } = fixture()
  // Create an earlier record so sighting IDs differ from 1-based batch places.
  await expect(actions.default(event(page([{ place: 'Earlier', url: 'https://example.test/0' }])))).rejects.toMatchObject({ status: 303 })

  // Section 1 empty (dropped), section 2 is Zihui Bu (becomes place 1), section 3 is Kangxi citing @2 (remaps to @1 -> sighting id 2).
  const form = page([
    {},
    { place: '字彙補 p. 1', title: '字彙補', url: 'https://example.test/zhb' },
    { place: '康熙字典 p. 12', title: '康熙字典', url: 'https://example.test/kx', cite_kind: 'quotes', cite_sighting: '@2' } as any,
  ], { ids: '⿰山東' })
  await expect(actions.default(event(form))).rejects.toMatchObject({ status: 303, location: '/en/R+0002' })
  expect(raw.query('SELECT sighting_id, cited_id, kind FROM sighting_cites ORDER BY sighting_id').all()).toEqual([
    { sighting_id: 3, cited_id: 2, kind: 'quotes' },
  ])

  // Intra-batch cycle (@2 <-> @1) rejected before writing anything.
  const cycleForm = page([
    { place: 'A', url: 'https://example.test/a', cite_kind: 'quotes', cite_sighting: '@2' } as any,
    { place: 'B', url: 'https://example.test/b', cite_kind: 'quotes', cite_sighting: '@1' } as any,
  ], { ids: '⿱山東' })
  const res = await actions.default(event(cycleForm)) as any
  expect(res).toMatchObject({ status: 400, data: { error: 'citeCycle', sighting: 1 } })
  const selfForm = page([
    { place: 'A', url: 'https://example.test/a' },
    { place: 'B', url: 'https://example.test/b', cite_kind: 'quotes', cite_sighting: '@2' } as any,
  ], { ids: '⿱山東' })
  const selfRes = await actions.default(event(selfForm)) as any
  expect(selfRes).toMatchObject({ status: 400, data: { error: 'citeSelf', sighting: 2 } })
  expect(count('entries')).toBe(2)
})

test('a new record needs more than a link to the composition page of an IDS site', async () => {
  const { event, count } = fixture()
  const composed = 'https://zi.tools/?secondary=ids&seq=%E2%BF%B0%E6%AD%BB%E6%89%81'
  const refused = { status: 400, data: { error: 'compositionLink', sighting: 1 } }
  for (const sighting of [
    { place: '字統網', url: composed }, { place: 'bzd', url: 'https://zi.tools' }, { place: 'A sign', title: 'A drama', url: composed },
    { place: 'A page', via_url: composed }, { place: 'A page', url: composed, author: 'Someone' },
  ] satisfies Section[]) expect(await actions.default(event(page([sighting])))).toMatchObject(refused)
  const quoted = page([{ place: 'A lookup', url: 'https://ids.mkpo.li/%E2%BF%B1%E4%BA%96%E4%BA%96', author: 'Someone' }])
  quoted.append('quote_text', 'a variant of 八')
  expect(await actions.default(event(quoted))).toMatchObject(refused)
  expect(count('entries')).toBe(0)
  // Each of these visitors came without a cookie, so each is a person of their own whose refusal is kept.
  expect(count('people')).toBe(count('refusals'))

  for (const form of [
    page([{ place: 'A sign', url: composed, pictures: [picture()] }]),
    page([{ place: 'A page', url: composed, via_url: 'https://example.test/post/1' }]),
    page([{ place: 'zi.tools', url: 'https://zi.tools/zi/%E6%9D%B1' }]),
    page([{ place: 'zi.tools', url: composed }, { place: 'A book', url: 'https://example.test/book' }]),
  ]) await expect(actions.default(event(form))).rejects.toMatchObject({ status: 303 })
  expect(count('entries')).toBe(4)
})

test('this site is no evidence for a new record', async () => {
  const { event, count } = fixture()
  for (const own of [{ place: 'R', url: 'https://rare.glyphatlas.org/ja/R+0001' }, { place: 'R', url: 'https://mkpo.li/r/1' }, { place: 'R', via_url: 'https://www.rare.glyphatlas.org/en' }] satisfies Section[]) {
    expect(await actions.default(event(page([own])))).toMatchObject({ status: 400, data: { error: 'ownLink', sighting: 1 } })
  }
  // Neither a second source nor quoted words make it one.
  expect(await actions.default(event(page([{ place: 'B', url: 'https://example.test/book' }, { place: 'R', url: 'https://rare.glyphatlas.org/ja/R+0001' }])))).toMatchObject({ status: 400, data: { error: 'ownLink', sighting: 2 } })
  const quoted = page([{ place: 'R', url: 'https://rare.glyphatlas.org/ja/R+0001', author: 'Someone' }])
  quoted.append('quote_text', 'I made it')
  expect(await actions.default(event(quoted))).toMatchObject({ status: 400, data: { error: 'ownLink' } })
  expect(count('entries')).toBe(0)
})

test('a self-made character names where it was published and who responded where, and takes its tag', async () => {
  const { raw, event, count } = fixture()
  const refused = (sighting: number) => ({ status: 400, data: { error: 'selfMade', sighting } })
  const post = { place: 'A post', url: 'https://example.test/post/1' }, answer = { reaction_by: '某讀者', reaction_where: 'https://example.test/post/2' }
  expect(await actions.default(event(page([{ ...post, self_made: '1' }])))).toMatchObject(refused(1))
  expect(await actions.default(event(page([post], { tag: '自造字' })))).toMatchObject(refused(1))
  expect(await actions.default(event(page([post, { ...post, self_made: '1', reaction_by: '某讀者' }])))).toMatchObject(refused(2))
  for (const where of ['https://rare.glyphatlas.org/en/R+0001', 'https://ids.mkpo.li/']) expect(await actions.default(event(page([{ ...post, ...answer, reaction_where: where, self_made: '1' }])))).toMatchObject(refused(1))
  // A picture alone does not say where the character was published.
  expect(await actions.default(event(page([{ place: 'A draft', self_made: '1', ...answer, pictures: [picture()] }])))).toMatchObject(refused(1))
  expect(count('entries')).toBe(0)
  await expect(actions.default(event(page([{ ...post, ...answer, self_made: '1' }])))).rejects.toMatchObject({ status: 303 })
  expect(raw.query('SELECT reaction_by, reaction_where FROM sightings').all()).toEqual([answer])
  expect(raw.query("SELECT value FROM claims WHERE kind = 'tag'").all()).toContainEqual({ value: '自造字' })
})

test('a third character without a source brings a warning that holds back the next record until it is confirmed', async () => {
  const { event, raw, db } = fixture()
  const form = (ids: string, section: Section, more: Record<string, string> = {}) => page([section], { ids, ...more })
  const tool: Section = { via_url: 'https://zi.tools/?secondary=ids' }, book: Section = { url: 'https://example.test/book', title: 'Book' }
  const first = event(form('⿰一一', tool))
  expect(await actions.default(first)).toMatchObject({ status: 400, data: { error: 'compositionLink', warning: null } })
  const person = first.locals.person
  const as = (sent: FormData) => { const next = event(sent); next.locals.person = person; return next }
  expect(await actions.default(as(form('⿰一二', tool)))).toMatchObject({ data: { warning: null } })
  expect(await actions.default(as(form('⿰一三', tool)))).toMatchObject({ data: { error: 'compositionLink', warning: { records: [{}, {}, {}] } } })
  const held = await actions.default(as(form('⿰人人', book))) as { data: { error: string; warning: { id: number } } }
  expect(held).toMatchObject({ status: 400, data: { error: 'warning' } })
  expect(raw.query('SELECT count(*) AS n FROM entries').get()).toEqual({ n: 0 })
  await expect(actions.default(as(form('⿰人人', book, { warning: String(held.data.warning.id) })))).rejects.toMatchObject({ status: 303 })
  await expect(actions.default(as(form('⿰一二', book)))).rejects.toMatchObject({ status: 303 })
  expect(await db.prepare('SELECT count(*) AS n FROM refusals').first<{ n: number }>()).toEqual({ n: 2 })
})
