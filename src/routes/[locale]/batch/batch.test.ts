import { expect, test } from 'bun:test'
import { CLAIM_LIMITS } from '$lib/claims'
import { BATCH_ROWS_MAX } from '$lib/limits'
import { getEntry } from '$lib/server/entries'
import { openTestDb } from '$lib/server/testdb'
import { actions, load } from './+page.server'

const png = new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,10,0,0,0,10,8,6,0,0,0,0,0,0,0])
const picture = () => new File([png], 'page.png', { type: 'image/png' })

function fixture(limit?: (key: { key: string }) => Promise<{ success: boolean }>) {
  const { db, raw } = openTestDb()
  const objects = new Map<string, Uint8Array>()
  const event = (form: FormData) => ({
    request: { formData: async () => form }, url: new URL('https://example.test/en/batch'),
    params: { locale: 'en' }, locals: { person: null, theme: 'system' },
    platform: { env: { DB: db, MEDIA: { put: async (key: string, bytes: Uint8Array) => objects.set(key, bytes) }, ...(limit ? { ADDS: { limit } } : {}) } },
    cookies: { set() {} }, getClientAddress: () => '127.0.0.1',
  }) as any
  const count = (table: string) => (raw.query(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n
  return { event, count, raw }
}

function form(rows: { ids?: string; note?: string; related?: string; relationship?: string; picture?: boolean }[], shared: Record<string, string> = { place: 'A shop sign' }) {
  const data = new FormData()
  for (const [name, value] of Object.entries(shared)) data.set(name, value)
  for (const row of rows) {
    data.append('ids', row.ids ?? '')
    data.append('row_note', row.note ?? '')
    data.append('row_related_character', row.related ?? '')
    data.append('row_related_relationship', row.relationship ?? 'uncertain')
    data.append('image', row.picture ? picture() : new File([], ''))
    data.append('thumb', new File([], ''))
    data.append('box', '')
  }
  return data
}

test('saves each row as its own record under one source and attaches shared tags', async () => {
  const { event, count, raw } = fixture()
  await expect(actions.default(event(form([{ ids: '⿰山東', picture: true }, { ids: '⿱木木', note: 'second', picture: true }, {}], { place: 'A book', title: 'Zidian', tag: 'sawndip' })))).rejects.toMatchObject({ status: 303, location: '/en/R+0001' })
  expect(count('entries')).toBe(2)
  expect(count('sightings')).toBe(2)
  expect(count('sources')).toBe(1)
  expect(count('sighting_media')).toBe(2)
  expect(raw.query('SELECT count(*) AS n FROM revisions WHERE kind = ?').get('create')).toEqual({ n: 2 })
  expect(raw.query("SELECT ids FROM entries ORDER BY id").all()).toEqual([{ ids: '⿰山東' }, { ids: '⿱木木' }])
  expect(raw.query("SELECT entry_id, value FROM claims WHERE kind = 'tag' ORDER BY entry_id").all()).toEqual([{ entry_id: 1, value: 'sawndip' }, { entry_id: 2, value: 'sawndip' }])
  expect(raw.query('SELECT note FROM sightings ORDER BY id').all()).toEqual([{ note: null }, { note: 'second' }])
})

test('a link in the source lets rows go without pictures', async () => {
  const { event, count } = fixture()
  await expect(actions.default(event(form([{ ids: '⿰山東' }, { ids: '⿱木木' }], { place: 'A post', url: 'https://example.test/post' })))).rejects.toMatchObject({ status: 303 })
  expect(count('entries')).toBe(2)
})

test('a rejected batch returns the typed rows and saves nothing', async () => {
  const { event, count } = fixture()
  const result = await actions.default(event(form([{ ids: '⿰山東', picture: true }, { ids: '⿱木木' }]))) as any
  expect(result.status).toBe(400)
  expect(result.data).toMatchObject({ error: 'evidence', row: 2, values: { place: 'A shop sign', rows: [{ ids: '⿰山東' }, { ids: '⿱木木' }] } })
  expect(count('entries')).toBe(0)
  const bare = await actions.default(event(form([{}, {}]))) as any
  expect(bare.data.error).toBe('batchRows')
})

test('a row with a picture needs no place', async () => {
  const { event, count } = fixture()
  await expect(actions.default(event(form([{ ids: '⿰山東', picture: true }], {})))).rejects.toMatchObject({ status: 303 })
  expect(count('sightings')).toBe(1)
})

test('caps the rows', async () => {
  const { event, count } = fixture()
  const result = await actions.default(event(form(Array.from({ length: BATCH_ROWS_MAX + 1 }, () => ({ ids: '⿰山東', picture: true }))))) as any
  expect(result.data.error).toBe('batchTooMany')
  expect(result.data.values.rows).toHaveLength(BATCH_ROWS_MAX)
  expect(count('entries')).toBe(0)
})

test('every row is charged to the add allowance before anything is saved', async () => {
  let calls = 0
  const { event, count } = fixture(async () => ({ success: ++calls <= 2 }))
  const rows = [{ ids: '⿰山東', picture: true }, { ids: '⿱木木', picture: true }, { ids: '⿰木木', picture: true }]
  const result = await actions.default(event(form(rows))) as any
  expect(result.status).toBe(429)
  expect(result.data.error).toBe('slow')
  expect(result.data.values.rows).toHaveLength(3)
  expect(count('entries')).toBe(0)
})

test('validates each row ids independently even when combined rows exceed IDS_MAX', async () => {
  const { event, count } = fixture()
  const rows = Array.from({ length: 7 }, () => ({ ids: '⿰山東\n⿱木木\n⿰木木', picture: true }))
  await expect(actions.default(event(form(rows, { place: 'A book', tag: 'han' })))).rejects.toMatchObject({ status: 303, location: '/en/R+0001' })
  expect(count('entries')).toBe(7)
})

test('shares one uploaded evidence image across multiple rows with per-row crop marks', async () => {
  const { event, count, raw } = fixture()
  const data = new FormData()
  data.set('place', '1959 document')
  data.set('title', '百色气象台资料')
  data.set('report_date', '1959')
  data.set('shared_image', picture())
  data.append('ids', '⿰亻上')
  data.append('row_record', '')
  data.append('row_note', '仩')
  data.append('row_shared_box', '[[1,1,4,4]]')
  data.append('row_shared_thumb', new File([], ''))
  data.append('ids', '⿱艹𫠆')
  data.append('row_record', '')
  data.append('row_note', '𦭒')
  data.append('row_shared_box', '[[5,5,4,4]]')
  data.append('row_shared_thumb', new File([], ''))

  await expect(actions.default(event(data))).rejects.toMatchObject({ status: 303, location: '/en/R+0001' })
  expect(count('entries')).toBe(2)
  expect(count('sightings')).toBe(2)
  expect(count('sources')).toBe(1)
  const media = raw.query('SELECT sighting_id, image_key, box FROM sighting_media ORDER BY sighting_id').all() as { sighting_id: number; image_key: string; box: string }[]
  expect(media).toHaveLength(2)
  expect(media[0].image_key).toBe(media[1].image_key)
  expect(media[0].box).toBe('[[1,1,4,4]]')
  expect(media[1].box).toBe('[[5,5,4,4]]')
})

test('seeds from an existing sighting and mixes new characters with existing records without re-uploading the image', async () => {
  const { db, raw } = openTestDb()
  const objects = new Map<string, Uint8Array>()
  const makeEvent = (data?: FormData, query = '') => ({
    request: { formData: async () => data ?? new FormData() },
    url: new URL(`https://example.test/en/batch${query}`),
    params: { locale: 'en' },
    locals: { person: null, theme: 'system' },
    platform: { env: { DB: db, MEDIA: { put: async (key: string, bytes: Uint8Array) => objects.set(key, bytes) } } },
    cookies: { set() {} },
    getClientAddress: () => '127.0.0.1',
  }) as any

  // Seed first entry with one image.
  const first = new FormData()
  first.set('place', '1959 document')
  first.set('title', '百色气象台资料')
  first.set('shared_image', picture())
  first.append('ids', '⿰亻上')
  first.append('row_record', '')
  first.append('row_note', '仩')
  first.append('row_shared_box', '[[1,1,4,4]]')
  first.append('row_shared_thumb', new File([], ''))
  await expect(actions.default(makeEvent(first))).rejects.toMatchObject({ status: 303, location: '/en/R+0001' })
  const savedKey = (raw.query('SELECT image_key FROM sighting_media WHERE sighting_id = 1').get() as { image_key: string }).image_key
  objects.clear()

  // Load with ?sighting=1 returns seed with stored media; ?source=1 returns sourceSeed.
  const loaded = await load(makeEvent(undefined, '?sighting=1')) as any
  expect(loaded.seed?.id).toBe(1)
  expect(loaded.seed?.media).toHaveLength(1)
  expect(loaded.seed?.media[0].image_key).toBe(savedKey)
  const loadedSource = await load(makeEvent(undefined, '?source=1')) as any
  expect(loadedSource.sourceSeed?.id).toBe(1)
  expect(loadedSource.sourceSeed?.values.title).toBe('百色气象台资料')

  // Submit batch reusing seed_media_key: Row 1 attaches to existing R+0001, Row 2 creates new entry.
  const next = new FormData()
  next.set('seed', '1')
  next.set('seed_media_key', savedKey)
  next.set('place', '1959 document')
  next.set('title', '百色气象台资料')
  next.append('ids', '')
  next.append('row_record', 'R+0001')
  next.append('row_note', 'second occurrence on R+0001')
  next.append('row_shared_box', '[[2,2,4,4]]')
  next.append('row_shared_thumb', new File([], ''))
  next.append('ids', '⿱艹𫠆')
  next.append('row_record', '')
  next.append('row_note', '𦭒')
  next.append('row_shared_box', '[[5,5,4,4]]')
  next.append('row_shared_thumb', new File([], ''))
  await expect(actions.default(makeEvent(next))).rejects.toMatchObject({ status: 303, location: '/en/R+0001' })
  // No full image was re-uploaded to R2!
  expect(objects.size).toBe(0)
  const e1 = (await getEntry(db, 1))!
  const e2 = (await getEntry(db, 2))!
  expect(e1.sightings).toHaveLength(2)
  expect(e2.sightings).toHaveLength(1)
  expect(e2.sightings[0].media[0].image_key).toBe(savedKey)
  expect(e2.sightings[0].media[0].box).toBe('[[5,5,4,4]]')

  // Rejects unknown row_record cleanly without creating anything.
  const bad = new FormData()
  bad.set('seed', '1')
  bad.set('seed_media_key', savedKey)
  bad.set('place', '1959 document')
  bad.append('ids', '')
  bad.append('row_record', 'R+9999')
  bad.append('row_note', '')
  bad.append('row_shared_box', '')
  bad.append('row_shared_thumb', new File([], ''))
  const failed = await actions.default(makeEvent(bad)) as any
  expect(failed.status).toBe(400)
  expect(failed.data.error).toBe('batchRecord')
})

test('reports partial commit when an existing target disappears after an earlier row commits', async () => {
  const { db, raw } = openTestDb()
  const baseEvent = (data: FormData, customDb = db) => ({
    request: { formData: async () => data },
    url: new URL('https://example.test/en/batch'),
    params: { locale: 'en' },
    locals: { person: null, theme: 'system' },
    platform: { env: { DB: customDb, MEDIA: { put: async () => {} } } },
    cookies: { set() {} },
    getClientAddress: () => '127.0.0.1',
  }) as any

  // Create target R+0001.
  await expect(actions.default(baseEvent(form([{ ids: '⿰亻上', picture: true }], { place: 'Doc', url: 'https://example.test/doc' })))).rejects.toMatchObject({ status: 303 })

  // Hide R+0001 right after the first createEntry commits, simulating a concurrent hide mid-batch.
  let hid = false
  const racingDb = new Proxy(db, {
    get(target, prop, receiver) {
      if (prop === 'batch') {
        return async (statements: any[]) => {
          const result = await target.batch(statements)
          if (!hid && raw.query('SELECT count(*) AS n FROM entries').get() && (raw.query('SELECT count(*) AS n FROM entries').get() as { n: number }).n >= 2) {
            hid = true
            raw.run("UPDATE entries SET hidden_at = '2026-12-08T00:00:00Z' WHERE id = 1")
          }
          return result
        }
      }
      return Reflect.get(target, prop, receiver)
    },
  })

  const mixed = new FormData()
  mixed.set('place', 'Doc')
  mixed.set('url', 'https://example.test/doc')
  mixed.append('ids', '⿱艹𫠆')
  mixed.append('row_record', '')
  mixed.append('row_note', 'new row')
  mixed.append('ids', '')
  mixed.append('row_record', 'R+0001')
  mixed.append('row_note', 'existing row')

  const result = await actions.default(baseEvent(mixed, racingDb)) as any
  expect(result.status).toBe(409)
  expect(result.data.partial).toEqual({
    saved: [{ id: 2, code: 'R+0002' }],
    failed: [{ row: 2, error: 'batchRecord' }],
  })
  expect(result.data.values.rows).toEqual([{ ids: '', record: 'R+0001', note: 'existing row', related: '', relationship: 'uncertain' }])
})

test('saves related characters with their relationships, derived status, and canonical record codes', async () => {
  const { event, count, raw } = fixture()
  await expect(actions.default(event(form([
    { ids: '⿰山東', related: '棟', relationship: 'variant', picture: true },
    { ids: '⿱木木', related: '林', relationship: 'homograph', picture: true },
    { related: 'r+0001', relationship: 'similar', picture: true },
  ])))).rejects.toMatchObject({ status: 303, location: '/en/R+0001' })

  expect(count('entries')).toBe(3)
  expect(raw.query('SELECT status FROM entries ORDER BY id').all()).toEqual([{ status: 'variant' }, { status: 'homograph' }, { status: null }])
  const relations = (raw.query("SELECT entry_id, value, data FROM claims WHERE kind = 'relation' ORDER BY entry_id, position").all() as { entry_id: number; value: string; data: string }[])
    .map(row => ({ entry_id: row.entry_id, value: row.value, data: JSON.parse(row.data) }))
  expect(relations).toEqual([
    { entry_id: 1, value: '棟', data: { relationship: 'variant' } },
    { entry_id: 2, value: '林', data: { relationship: 'homograph' } },
    { entry_id: 3, value: 'R+0001', data: { relationship: 'similar' } },
  ])
})

test('handles a mixed batch where only some rows have related characters', async () => {
  const { event, count, raw } = fixture()
  await expect(actions.default(event(form([
    { ids: '⿰山東', related: '東', relationship: 'unifiable', picture: true },
    { ids: '⿱木木', picture: true },
  ])))).rejects.toMatchObject({ status: 303, location: '/en/R+0001' })

  expect(count('entries')).toBe(2)
  expect(raw.query('SELECT status FROM entries ORDER BY id').all()).toEqual([{ status: 'unifiable' }, { status: null }])
  const relations = (raw.query("SELECT entry_id, value, data FROM claims WHERE kind = 'relation' ORDER BY entry_id, position").all() as { entry_id: number; value: string; data: string }[])
    .map(row => ({ entry_id: row.entry_id, value: row.value, data: JSON.parse(row.data) }))
  expect(relations).toEqual([
    { entry_id: 1, value: '東', data: { relationship: 'unifiable' } },
  ])
})

test('rejects invalid relationship or overlong related character with row number and preserves typed values', async () => {
  const { event, count } = fixture()
  const badKind = await actions.default(event(form([
    { ids: '⿰山東', note: 'first', related: '棟', relationship: 'variant', picture: true },
    { ids: '⿱木木', note: 'second', related: '林', relationship: 'bogus', picture: true },
  ]))) as any
  expect(badKind.status).toBe(400)
  expect(badKind.data).toMatchObject({
    error: 'relatedCharacters',
    row: 2,
    values: {
      rows: [
        { ids: '⿰山東', note: 'first', related: '棟', relationship: 'variant' },
        { ids: '⿱木木', note: 'second', related: '林', relationship: 'bogus' },
      ],
    },
  })
  expect(count('entries')).toBe(0)

  const overlong = '木'.repeat(CLAIM_LIMITS.relation.length + 1)
  const tooLong = await actions.default(event(form([
    { ids: '⿰山東', note: 'first', related: overlong, relationship: 'similar', picture: true },
  ]))) as any
  expect(tooLong.status).toBe(400)
  expect(tooLong.data).toMatchObject({
    error: 'relatedCharacters',
    row: 1,
    values: {
      rows: [{ ids: '⿰山東', note: 'first', related: overlong, relationship: 'similar' }],
    },
  })
  expect(count('entries')).toBe(0)
})

test('skips spare rows that only have a relationship with a blank related character', async () => {
  const { event, count } = fixture()
  await expect(actions.default(event(form([
    { ids: '⿰山東', picture: true },
    { relationship: 'variant' },
    { related: '   ', relationship: 'homograph' },
  ])))).rejects.toMatchObject({ status: 303, location: '/en/R+0001' })
  expect(count('entries')).toBe(1)

  const onlySpare = await actions.default(event(form([{ relationship: 'variant' }, { related: '  ', relationship: 'similar' }]))) as any
  expect(onlySpare.status).toBe(400)
  expect(onlySpare.data.error).toBe('batchRows')
})

test('rejects misaligned related-character and relationship arrays without saving', async () => {
  const { event, count } = fixture()
  const data = new FormData()
  data.set('url', 'https://example.test/source')
  data.append('ids', '⿰山東')
  data.append('ids', '⿱木木')
  data.append('row_related_character', '棟')
  data.append('row_related_character', '林')
  data.append('row_related_relationship', 'homograph')
  const result = await actions.default(event(data)) as any
  expect(result.status).toBe(400)
  expect(result.data.error).toBe('relatedCharacters')
  expect(count('entries')).toBe(0)
})

test('rejects a related character sent for some rows only', async () => {
  const { event, count } = fixture()
  const data = new FormData()
  data.set('url', 'https://example.test/source')
  data.append('ids', '⿰山東')
  data.append('ids', '⿱木木')
  data.append('row_related_character', '林')
  data.append('row_related_relationship', 'homograph')
  const result = await actions.default(event(data)) as any
  expect(result.status).toBe(400)
  expect(result.data.error).toBe('relatedCharacters')
  expect(count('entries')).toBe(0)
})

test('rejects a related character on a row that names an existing record', async () => {
  const { event, count } = fixture()
  await expect(actions.default(event(form([{ ids: '⿰山東', picture: true }])))).rejects.toMatchObject({ status: 303 })
  const data = form([{ related: '東', relationship: 'variant', picture: true }])
  data.append('row_record', 'R+0001')
  const result = await actions.default(event(data)) as any
  expect(result.status).toBe(400)
  expect(result.data).toMatchObject({ error: 'relatedCharacters', row: 1 })
  expect(count('sightings')).toBe(1)
})

test('an import name groups batch records, marks them awaiting review, and is reused across batches', async () => {
  const { event, count, raw } = fixture()
  await expect(actions.default(event(form(
    [{ ids: '⿰山東', picture: true }, { ids: '⿱木木', picture: true }],
    { place: 'A list', import_name: '  2026-11-26 bulk list  ' },
  )))).rejects.toMatchObject({ status: 303, location: '/en/imports/1' })
  expect(count('imports')).toBe(1)
  expect(raw.query('SELECT id, name, total, pending FROM imports').get()).toEqual({ id: 1, name: '2026-11-26 bulk list', total: 2, pending: 2 })
  expect(raw.query('SELECT id, import_id, reviewed_at FROM entries ORDER BY id').all()).toEqual([
    { id: 1, import_id: 1, reviewed_at: null },
    { id: 2, import_id: 1, reviewed_at: null },
  ])
  expect(raw.query("SELECT n FROM tag_counts WHERE tag = 'n:review'").get()).toEqual({ n: 2 })

  // A second batch with the same import name attaches to the existing import.
  await expect(actions.default(event(form(
    [{ ids: '⿰木木', picture: true }],
    { place: 'A list', import_name: '2026-11-26 bulk list' },
  )))).rejects.toMatchObject({ status: 303, location: '/en/imports/1' })
  expect(count('imports')).toBe(1)
  expect(raw.query('SELECT total, pending FROM imports WHERE id = 1').get()).toEqual({ total: 3, pending: 3 })

  // A rejected batch preserves the typed import_name without creating an import row.
  const rejected = await actions.default(event(form([{ ids: '⿰水木' }], { place: 'No link', import_name: 'Uncreated import' }))) as any
  expect(rejected.status).toBe(400)
  expect(rejected.data.values.import_name).toBe('Uncreated import')
  expect(count('imports')).toBe(1)
})

test('a row for a new record needs more than a composition page; a row for an existing record does not', async () => {
  const { event, count } = fixture()
  const shared = { place: 'zi.tools', url: 'https://zi.tools/?secondary=ids' }
  await expect(actions.default(event(form([{ ids: '⿰山東', picture: true }], shared)))).rejects.toMatchObject({ status: 303 })
  expect(await actions.default(event(form([{ ids: '⿱木木', picture: true }, { ids: '⿰死扁' }], shared)))).toMatchObject({ status: 400, data: { error: 'compositionLink', row: 2 } })
  expect(count('entries')).toBe(1)
  const existing = form([{ note: 'existing' }], shared)
  existing.append('row_record', 'R+0001')
  await expect(actions.default(event(existing))).rejects.toMatchObject({ status: 303 })
  expect(count('entries')).toBe(1)
  expect(count('sightings')).toBe(2)
})
