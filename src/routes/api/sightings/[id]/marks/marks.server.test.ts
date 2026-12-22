import { expect, test } from 'bun:test'
import { openTestDb } from '$lib/server/testdb'
import { getSighting, sourcePage } from '$lib/server/entries'
import { writeLimitFor } from '$lib/server/guard'
import { POST } from './+server'

// Minimal valid 10x10 PNG header + IHDR
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 10, 0, 0, 0, 10, 8, 6, 0, 0, 0, 0, 0, 0, 0])
const originalKey = `${'a'.repeat(64)}.png`
const originalThumb = `${'b'.repeat(64)}.png`

function setup() {
  const { db, raw } = openTestDb()
  raw.exec("INSERT INTO people(id, name, created_at) VALUES ('p', 'Person', '2026')")
  raw.exec("INSERT INTO entries(id, created_by, created_at, updated_at) VALUES (1, 'p', '2026', '2026')")
  raw.exec("INSERT INTO sources(id, hash, title) VALUES (1, 'h1', 'Test Book')")
  raw.exec("INSERT INTO sightings(id, entry_id, first_entry, source_id, place, page, note, rev, created_by, created_at, updated_at) VALUES (1, 1, 1, 1, 'Ch. 1', 'p. 5', 'Keep this note', 1, 'p', '2026', '2026')")
  raw.prepare("INSERT INTO sighting_media(sighting_id, position, image_key, image_type, image_w, image_h, thumb_key, box) VALUES (1, 0, ?, 'image/png', 200, 100, ?, '[[10,10,20,20]]')").run(originalKey, originalThumb)
  const objects = new Map<string, Uint8Array>()
  const call = (form: FormData, opts?: { id?: string; origin?: string | null }) => POST({
    params: { id: opts?.id ?? '1' },
    url: new URL('https://example.test/api/sightings/1/marks'),
    request: {
      method: 'POST',
      headers: new Headers(opts?.origin !== undefined ? (opts.origin ? { origin: opts.origin } : {}) : { origin: 'https://example.test' }),
      formData: async () => form,
    },
    locals: { person: { id: 'p', name: 'Person', moderator: false, banned: false } },
    platform: { env: { DB: db, MEDIA: { put: async (key: string, bytes: Uint8Array) => objects.set(key, bytes) } } },
    cookies: { set() {} },
    getClientAddress: () => '127.0.0.1',
  } as any)
  return { db, raw, objects, call }
}

test('writeLimitFor guards /api/sightings/[id]/marks as EDITS', () => {
  expect(writeLimitFor({
    request: { method: 'POST' },
    url: new URL('https://example.test/api/sightings/1/marks'),
    route: { id: '/api/sightings/[id]/marks' },
  } as any)).toBe('EDITS')
})

test('sourcePage exposes sighting rev for inline lightbox editing', async () => {
  const { db } = setup()
  const page = await sourcePage(db, 1)
  expect(page?.sightings[0]?.rev).toBe(1)
})

test('updates crop boxes, stores new thumb, increments rev, and preserves sighting fields', async () => {
  const { db, objects, call } = setup()
  const form = new FormData()
  form.set('rev', '1')
  form.set('position', '0')
  form.set('image_key', originalKey)
  form.set('box', '[[15,20,40,30],[60,10,25,25]]')
  form.set('thumb', new File([png], 'thumb.png', { type: 'image/png' }))

  const res = await call(form)
  expect(res.status).toBe(200)
  const body = await res.json() as any
  expect(body.ok).toBe(true)
  expect(body.rev).toBe(2)
  expect(body.picture.box).toBe('[[15,20,40,30],[60,10,25,25]]')
  expect(body.picture.thumb_key).not.toBe(originalThumb)
  expect(objects.size).toBe(1)

  const updated = await getSighting(db, 1)
  expect(updated?.rev).toBe(2)
  expect(updated?.place).toBe('Ch. 1')
  expect(updated?.page).toBe('p. 5')
  expect(updated?.note).toBe('Keep this note')
  expect(updated?.media[0]?.box).toBe('[[15,20,40,30],[60,10,25,25]]')
  expect(updated?.media[0]?.thumb_key).toBe(body.picture.thumb_key)
})

test('clears all crop boxes when box is empty', async () => {
  const { db, objects, call } = setup()
  const form = new FormData()
  form.set('rev', '1')
  form.set('position', '0')
  form.set('image_key', originalKey)
  form.set('box', '')
  form.set('thumb', new File([png], 'thumb.png', { type: 'image/png' }))

  const res = await call(form)
  expect(res.status).toBe(200)
  const body = await res.json() as any
  expect(body.ok).toBe(true)
  expect(body.rev).toBe(2)
  expect(body.picture.box).toBeNull()
  expect(objects.size).toBe(1)
  const updated = await getSighting(db, 1)
  expect(updated?.media[0]?.box).toBeNull()
})

test('no-op box update returns 200 without incrementing rev or writing R2', async () => {
  const { objects, call } = setup()
  const form = new FormData()
  form.set('rev', '1')
  form.set('position', '0')
  form.set('image_key', originalKey)
  form.set('box', '[[10,10,20,20]]')

  const res = await call(form)
  expect(res.status).toBe(200)
  const body = await res.json() as any
  expect(body.ok).toBe(true)
  expect(body.rev).toBe(1)
  expect(objects.size).toBe(0)
})

test('rejects stale rev, mismatched image_key, foreign origin, bad boxes, and missing sightings', async () => {
  const { call } = setup()

  // Stale rev -> 409
  const stale = new FormData()
  stale.set('rev', '99')
  stale.set('position', '0')
  stale.set('image_key', originalKey)
  stale.set('box', '[[1,1,20,20]]')
  stale.set('thumb', new File([png], 'thumb.png', { type: 'image/png' }))
  expect((await call(stale)).status).toBe(409)

  // Mismatched image_key -> 409
  const wrongKey = new FormData()
  wrongKey.set('rev', '1')
  wrongKey.set('position', '0')
  wrongKey.set('image_key', `${'f'.repeat(64)}.png`)
  wrongKey.set('box', '[[1,1,20,20]]')
  wrongKey.set('thumb', new File([png], 'thumb.png', { type: 'image/png' }))
  expect((await call(wrongKey)).status).toBe(409)

  // Foreign origin -> 403
  expect((await call(new FormData(), { origin: 'https://evil.test' })).status).toBe(403)

  // Missing thumb on change -> 400
  const noThumb = new FormData()
  noThumb.set('rev', '1')
  noThumb.set('position', '0')
  noThumb.set('image_key', originalKey)
  noThumb.set('box', '[[1,1,20,20]]')
  expect((await call(noThumb)).status).toBe(400)

  // Invalid box coordinates -> 400
  const badBox = new FormData()
  badBox.set('rev', '1')
  badBox.set('position', '0')
  badBox.set('image_key', originalKey)
  badBox.set('box', '[[999,999,50,50]]')
  badBox.set('thumb', new File([png], 'thumb.png', { type: 'image/png' }))
  expect((await call(badBox)).status).toBe(400)

  // Missing sighting -> 404
  expect((await call(new FormData(), { id: '999' })).status).toBe(404)
})
