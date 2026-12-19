import { expect, test } from 'bun:test'
import { recordCode } from '$lib/code'
import { MEDIA_MAX } from '$lib/limits'
import { openTestDb } from '$lib/server/testdb'
import { actions as createActions } from '../../../../new/+page.server'
import { actions, load } from './+page.server'

async function fixture() {
  const { db, raw } = openTestDb()
  const event = (form = new FormData(), id = '1', sighting = '1') => ({
    request: { formData: async () => form }, url: new URL(`https://example.test/en/${recordCode(Number(id))}/sighting/${sighting}/edit`),
    params: { locale: 'en', code: recordCode(Number(id)), sighting }, locals: { person: null }, platform: { env: { DB: db } },
    cookies: { set() {} }, getClientAddress: () => '127.0.0.1',
  }) as any
  const create = new FormData(); create.set('place', 'Original'); create.set('url', 'https://example.test/source')
  await expect(createActions.default(event(create))).rejects.toMatchObject({ status: 303 })
  return { raw, event }
}
function form(rev = '1', place = 'Changed') {
  const data = new FormData(); data.set('rev', rev); data.set('place', place); data.set('summary', 'Correction')
  return data
}

const picture = (raw: { prepare(sql: string): { run(...values: unknown[]): unknown } }, position: number, key: string) =>
  raw.prepare("INSERT INTO sighting_media(sighting_id, position, image_key, image_type, image_w, image_h, thumb_key, box) VALUES (1, ?, ?, 'image/png', 100, 80, ?, '[[1,2,10,10]]')").run(position, key, `${key}-thumb`)
const media = (raw: { query(sql: string): { all(): unknown[] } }) => raw.query('SELECT position, image_key, thumb_key, box FROM sighting_media WHERE sighting_id = 1 ORDER BY position').all()
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 20, 0, 0, 0, 20, 8, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0, 0, 0, 0])
const upload = (data: FormData, bytes = png) => data.append('image', new File([bytes], 'new.png', { type: 'image/png' }))
const stored = (event: any) => { event.platform.env.MEDIA = { put: async () => {} }; return event }

test('loads and edits a sighting while retaining its pictures', async () => {
  const { raw, event } = await fixture()
  picture(raw, 0, 'original'); picture(raw, 1, 'second')
  const loaded = await load(event()) as any
  expect(loaded.sighting.place).toBe('Original')
  expect(loaded.sighting.media.map((item: { image_key: string }) => item.image_key)).toEqual(['original', 'second'])
  await expect(actions.default(event(form()))).rejects.toMatchObject({ status: 303, location: '/en/R+0001' })
  expect(raw.query('SELECT place, rev FROM sightings WHERE id = 1').get()).toEqual({ place: 'Changed', rev: 2 })
  expect(media(raw)).toEqual([{ position: 0, image_key: 'original', thumb_key: 'original-thumb', box: '[[1,2,10,10]]' }, { position: 1, image_key: 'second', thumb_key: 'second-thumb', box: '[[1,2,10,10]]' }])
  expect(raw.query("SELECT summary FROM revisions WHERE kind = 'sighting_edit'").get()).toEqual({ summary: 'Correction' })
})

test('removes the named pictures only when explicitly requested', async () => {
  const { raw, event } = await fixture()
  for (const [position, key] of [[0, 'a'], [1, 'b'], [2, 'c']] as const) picture(raw, position, key)
  const remove = form(); remove.append('remove_media', '0'); remove.append('remove_media', '2')
  await expect(actions.default(event(remove))).rejects.toMatchObject({ status: 303 })
  expect(media(raw)).toEqual([{ position: 0, image_key: 'b', thumb_key: 'b-thumb', box: '[[1,2,10,10]]' }])
  expect(raw.query('SELECT place, rev FROM sightings WHERE id = 1').get()).toEqual({ place: 'Changed', rev: 2 })
  expect(JSON.parse((raw.query("SELECT snapshot FROM revisions WHERE kind = 'sighting_edit'").get() as { snapshot: string }).snapshot).media.map((item: { image_key: string }) => item.image_key)).toEqual(['b'])
  const rest = form('2'); rest.set('remove_media', '0')
  await expect(actions.default(event(rest))).rejects.toMatchObject({ status: 303 })
  expect(media(raw)).toEqual([])
  expect((await load(event()) as any).sighting.media).toEqual([])
})

test('an uploaded picture follows the ones that stay, and replaces one that is removed', async () => {
  const { raw, event } = await fixture()
  picture(raw, 0, 'original')
  const added = form(); upload(added)
  await expect(actions.default(stored(event(added)))).rejects.toMatchObject({ status: 303 })
  let rows = media(raw) as { position: number; image_key: string; thumb_key: string }[]
  expect(rows.map(row => row.image_key)[0]).toBe('original')
  expect(rows).toHaveLength(2)
  expect(rows[1].thumb_key).toBe(rows[1].image_key)
  const replacement = form('2'); replacement.set('remove_media', '0')
  const other = png.slice(); other[19] = 30; upload(replacement, other)
  await expect(actions.default(stored(event(replacement)))).rejects.toMatchObject({ status: 303 })
  rows = media(raw) as typeof rows
  expect(rows.map(row => row.position)).toEqual([0, 1])
  expect(rows.map(row => row.image_key)).not.toContain('original')
})

test('a sighting cannot hold more pictures than the limit', async () => {
  const { raw, event } = await fixture()
  for (let i = 0; i < MEDIA_MAX; i++) picture(raw, i, `p${i}`)
  const over = form(); upload(over)
  const result = await actions.default(stored(event(over))) as any
  expect(result).toMatchObject({ status: 400, data: { error: 'image' } })
  expect(media(raw)).toHaveLength(MEDIA_MAX)
  const swap = form(); swap.set('remove_media', '0'); upload(swap)
  await expect(actions.default(stored(event(swap)))).rejects.toMatchObject({ status: 303 })
  expect(media(raw)).toHaveLength(MEDIA_MAX)
})

test('validates revision, place and image while retaining entered values', async () => {
  const { raw, event } = await fixture()
  picture(raw, 0, 'original')
  for (const rev of ['', '2', '1x']) {
    const result = await actions.default(event(form(rev))) as any
    expect(result.status).toBe(409); expect(result.data.values.place).toBe('Changed')
  }
  const missingPlace = form('1', '  '); missingPlace.set('remove_media', '0')
  const missingResult = await actions.default(event(missingPlace)) as any
  expect(missingResult.status).toBe(400); expect(missingResult.data.removeMedia).toEqual(['0'])
  const invalid = form(); invalid.set('image', new File(['bad'], 'bad.png', { type: 'image/png' }))
  expect((await actions.default(event(invalid)) as any).data.error).toBe('image')
  expect(raw.query('SELECT place, rev FROM sightings WHERE id = 1').get()).toEqual({ place: 'Original', rev: 1 })
  expect(media(raw)).toHaveLength(1)
})

test('rejects invalid, hidden, merged and mismatched targets on load and write', async () => {
  const { raw, event } = await fixture()
  const create = new FormData(); create.set('place', 'Other'); create.set('url', 'https://example.test/other')
  await expect(createActions.default(event(create))).rejects.toMatchObject({ status: 303 })
  for (const [id, sighting] of [['0', '1'], ['1', '0'], ['1', '2'], ['2', '1'], ['1x', '1']]) {
    await expect(load(event(form(), id, sighting))).rejects.toMatchObject({ status: 404 })
    await expect(actions.default(event(form(), id, sighting))).rejects.toMatchObject({ status: 404 })
  }
  for (const sql of ["UPDATE sightings SET hidden_at = 'now' WHERE id = 1", "UPDATE sightings SET hidden_at = NULL WHERE id = 1; UPDATE entries SET hidden_at = 'now' WHERE id = 1"]) {
    raw.exec(sql)
    await expect(load(event())).rejects.toMatchObject({ status: 404 })
    await expect(actions.default(event(form()))).rejects.toMatchObject({ status: 404 })
  }
  raw.exec('UPDATE entries SET hidden_at = NULL WHERE id = 1; UPDATE entries SET merged_into = 1 WHERE id = 2')
  await expect(load(event(form(), '2', '2'))).rejects.toMatchObject({ status: 404 })
  await expect(actions.default(event(form(), '2', '2'))).rejects.toMatchObject({ status: 404 })
})

test('write guard rejects paused and rate-limited edits', async () => {
  const { raw, event } = await fixture()
  const paused = event(form()); paused.platform.env.WRITES_PAUSED = '1'
  await expect(actions.default(paused)).rejects.toMatchObject({ status: 503 })
  const limited = event(form()); limited.platform.env.EDITS = { limit: async () => ({ success: false }) }
  await expect(actions.default(limited)).rejects.toMatchObject({ status: 429 })
  expect(raw.query('SELECT rev FROM sightings WHERE id = 1').get()).toEqual({ rev: 1 })
})

test('a sighting with a picture keeps no place, and one with nothing is refused', async () => {
  const { raw, event } = await fixture()
  picture(raw, 0, 'original')
  await expect(actions.default(event(form('1', '')))).rejects.toMatchObject({ status: 303 })
  expect(raw.query('SELECT place FROM sightings WHERE id = 1').get()).toEqual({ place: '' })
  const bare = form('2', ''); bare.append('remove_media', '0')
  expect(await actions.default(event(bare))).toMatchObject({ status: 400, data: { error: 'evidence' } })
})

const marked = (boxes: string[], thumbs: (typeof png | null)[] = []) => {
  const data = form()
  for (const [index, box] of boxes.entries()) {
    data.append('media_box', box)
    data.append('media_thumb', thumbs[index] ? new File([thumbs[index]!], 'thumb.png', { type: 'image/png' }) : new File([], ''))
  }
  return data
}

test('marks a stored picture again, with a new thumbnail', async () => {
  const { raw, event } = await fixture()
  picture(raw, 0, 'original'); picture(raw, 1, 'second')
  const keys: string[] = []
  const withMedia = event(marked(['[[1,2,10,10]]', '[[20,30,40,20],[5,5,8,8]]'], [null, png]))
  withMedia.platform.env.MEDIA = { put: async (key: string) => { keys.push(key) } }
  await expect(actions.default(withMedia)).rejects.toMatchObject({ status: 303 })
  const [first, second] = media(raw) as { position: number; image_key: string; thumb_key: string; box: string }[]
  expect(first).toEqual({ position: 0, image_key: 'original', thumb_key: 'original-thumb', box: '[[1,2,10,10]]' })
  expect(second).toMatchObject({ position: 1, image_key: 'second', box: '[[20,30,40,20],[5,5,8,8]]' })
  expect(second.thumb_key).not.toBe('second-thumb')
  expect(keys).toEqual([second.thumb_key])
})

test('clears the marks of a stored picture, and leaves unchanged ones alone', async () => {
  const { raw, event } = await fixture()
  picture(raw, 0, 'original')
  await expect(actions.default(event(marked(['[[1,2,10,10]]'])))).rejects.toMatchObject({ status: 303 })
  expect(media(raw)).toEqual([{ position: 0, image_key: 'original', thumb_key: 'original-thumb', box: '[[1,2,10,10]]' }])
  const data = marked([''], [png]); data.set('rev', '2')
  await expect(actions.default(stored(event(data)))).rejects.toMatchObject({ status: 303 })
  expect(media(raw)).toMatchObject([{ position: 0, image_key: 'original', box: null }])
})

test('refuses marks that do not fit the stored pictures, and stores nothing for a removed one', async () => {
  const { raw, event } = await fixture()
  picture(raw, 0, 'original'); picture(raw, 1, 'second')
  expect(await actions.default(event(marked(['[[1,2,10,10]]'])))).toMatchObject({ status: 400, data: { error: 'image' } })
  expect(await actions.default(event(marked(['[[1,2,10,10]]', 'not json'])))).toMatchObject({ status: 400, data: { error: 'image' } })
  const keys: string[] = []
  const data = marked(['[[1,2,10,10]]', '[[20,30,40,20]]'], [null, png]); data.append('remove_media', '1')
  const removing = event(data); removing.platform.env.MEDIA = { put: async (key: string) => { keys.push(key) } }
  await expect(actions.default(removing)).rejects.toMatchObject({ status: 303 })
  expect(keys).toEqual([])
  expect(media(raw)).toEqual([{ position: 0, image_key: 'original', thumb_key: 'original-thumb', box: '[[1,2,10,10]]' }])
})

test('changed marks need their thumbnail, and come back with a refused form', async () => {
  const { raw, event } = await fixture()
  picture(raw, 0, 'original')
  expect(await actions.default(stored(event(marked(['[[3,4,10,10]]']))))).toMatchObject({ status: 400, data: { error: 'image', marks: ['[[3,4,10,10]]'] } })
  const unreadable = marked(['[[3,4,10,10]]'], [png]); upload(unreadable, new Uint8Array([1, 2, 3]))
  expect(await actions.default(stored(event(unreadable)))).toMatchObject({ status: 400, data: { error: 'image', marks: ['[[3,4,10,10]]'] } })
  expect(media(raw)).toEqual([{ position: 0, image_key: 'original', thumb_key: 'original-thumb', box: '[[1,2,10,10]]' }])
})

test('retains, marks and removes duplicate image_key pictures by position', async () => {
  const { raw, event } = await fixture()
  raw.prepare("INSERT INTO sighting_media(sighting_id, position, image_key, image_type, image_w, image_h, thumb_key, box) VALUES (1, 0, 'same.webp', 'image/webp', 100, 80, 'crop-thumb.webp', '[[1,2,10,10]]'), (1, 1, 'same.webp', 'image/webp', 100, 80, 'full-thumb.webp', NULL)").run()
  const loaded = await load(event()) as any
  expect(loaded.sighting.media).toHaveLength(2)
  expect(loaded.sighting.media.map((item: { image_key: string }) => item.image_key)).toEqual(['same.webp', 'same.webp'])
  const keys: string[] = []
  const reMark = event(marked(['[[1,2,10,10]]', '[[20,30,40,20]]'], [null, png]))
  reMark.platform.env.MEDIA = { put: async (key: string) => { keys.push(key) } }
  await expect(actions.default(reMark)).rejects.toMatchObject({ status: 303 })
  const [first, second] = media(raw) as { position: number; image_key: string; thumb_key: string; box: string }[]
  expect(first).toEqual({ position: 0, image_key: 'same.webp', thumb_key: 'crop-thumb.webp', box: '[[1,2,10,10]]' })
  expect(second).toMatchObject({ position: 1, image_key: 'same.webp', box: '[[20,30,40,20]]' })
  expect(keys).toEqual([second.thumb_key])
  const removeFirst = form('2'); removeFirst.append('remove_media', '0')
  await expect(actions.default(event(removeFirst))).rejects.toMatchObject({ status: 303 })
  expect(media(raw)).toEqual([{ position: 0, image_key: 'same.webp', thumb_key: second.thumb_key, box: '[[20,30,40,20]]' }])
})

test('loads linked sightings and syncs shared citation when sync_linked is checked', async () => {
  const { raw, event } = await fixture()
  const db = event().platform.env.DB
  // Add a second entry sharing the same source title and image_key.
  const { createEntry, getEntry } = await import('$lib/server/entries')
  raw.prepare("INSERT INTO sighting_media(sighting_id, position, image_key, image_type, image_w, image_h, thumb_key, box) VALUES (1, 0, 'shared.webp', 'image/webp', 100, 80, 't1.webp', '[[1,1,10,10]]')").run()
  const first = (await getEntry(db, 1))!.sightings[0]
  const secondEntry = await createEntry(
    db,
    { description: null, radical: null, strokes: null, glyph: null, claims: [{ key: 'ids:⿱艹𫠆', kind: 'ids', value: '⿱艹𫠆', data: null, sightings: [], under: [] }] },
    { place: first.place, url: first.url, title: first.title, author: first.author, publisher: first.publisher, report_date: first.report_date, container: first.container, source_kind: first.source_kind, publication_kind: first.publication_kind, volume: first.volume, number: first.number, vias: [], original_date: first.original_date, page: first.page, contexts: null, style: null, types: null, note: 'keep my note', quotes: null, closeness: null, location: null, lat: null, lng: null },
    [{ image_key: 'shared.webp', image_type: 'image/webp', image_w: 100, image_h: 80, thumb_key: 't2.webp', box: '[[40,10,10,10]]' }],
    { actor: 'p1', ip: null },
  )

  const loaded = await load(event()) as any
  expect(loaded.linked.items).toHaveLength(1)
  expect(loaded.linked.items[0].entry_id).toBe(secondEntry)
  expect(loaded.linked.items[0].viaImage).toBe(true)

  const data = form('1')
  data.set('title', 'Updated Shared Title')
  data.set('report_date', '1959')
  data.set('sync_linked', '1')
  data.set('summary', 'sync citation')
  await expect(actions.default(event(data))).rejects.toMatchObject({ status: 303 })

  const afterSecond = (await getEntry(db, secondEntry))!
  expect(afterSecond.sightings[0].title).toBe('Updated Shared Title')
  expect(afterSecond.sightings[0].report_date).toBe('1959')
  expect(afterSecond.sightings[0].note).toBe('keep my note')
  expect(afterSecond.sightings[0].media[0].box).toBe('[[40,10,10,10]]')
})
