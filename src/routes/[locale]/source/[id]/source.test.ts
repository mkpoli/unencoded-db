import { expect, test } from 'bun:test'
import { createEntry, getEntry, type SightingFields } from '$lib/server/entries'
import { writeLimitFor } from '$lib/server/guard'
import { openTestDb } from '$lib/server/testdb'
import { actions } from './+page.server'

const blank: SightingFields = {
  place: 'Book', url: null, title: 'Old Title', author: null, publisher: null, report_date: '1959',
  container: null, source_kind: null, publication_kind: null, volume: null, number: null,
  vias: [], original_date: null, page: null, contexts: null, style: null, types: null,
  note: null, quotes: null, closeness: null, location: null, lat: null, lng: null,
}
const entry = (ids: string) => ({ description: null, radical: null, strokes: null, glyph: null, claims: [{ key: `ids:${ids}`, kind: 'ids' as const, value: ids, data: null, sightings: [], under: [] }] })

test('editCitation updates all direct sightings of a source and redirects to the new source page', async () => {
  const { db, raw } = openTestDb()
  raw.run("INSERT INTO people(id, name, created_at) VALUES ('p1', 'tester', '2026-01-01T00:00:00Z')")
  const who = { actor: 'p1', ip: null }
  const e1 = await createEntry(db, entry('⿰亻上'), { ...blank, note: 'first' }, [], who)
  const e2 = await createEntry(db, entry('⿱艹𫠆'), { ...blank, note: 'second' }, [], who)
  const sourceId = (await getEntry(db, e1))!.sightings[0].source_id!

  const makeEvent = (form: FormData) => ({
    request: { formData: async () => form },
    url: new URL(`https://example.test/en/source/${sourceId}`),
    params: { locale: 'en', id: String(sourceId) },
    locals: { person: null, theme: 'system' },
    platform: { env: { DB: db } },
    cookies: { set() {} },
    getClientAddress: () => '127.0.0.1',
  }) as any

  const blankForm = new FormData()
  expect(await actions.editCitation(makeEvent(blankForm))).toMatchObject({ status: 400, data: { citationError: 'blank' } })

  const updated = new FormData()
  updated.set('title', 'New Shared Title')
  updated.set('publisher', '百色气象台')
  updated.set('report_date', '1960')
  updated.set('summary', 'correct title')
  await expect(actions.editCitation(makeEvent(updated))).rejects.toMatchObject({ status: 303 })

  expect((await getEntry(db, e1))!.sightings[0].title).toBe('New Shared Title')
  expect((await getEntry(db, e2))!.sightings[0].title).toBe('New Shared Title')
  expect((await getEntry(db, e1))!.sightings[0].note).toBe('first')
  expect((await getEntry(db, e2))!.sightings[0].note).toBe('second')
  expect(writeLimitFor({ request: { method: 'POST' }, url: new URL('https://example.test/en/source/1?/editCitation'), route: { id: '/[locale]/source/[id]' } } as any)).toBe('EDITS')
})
