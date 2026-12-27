import { expect, test } from 'bun:test'
import { createEntry, editSighting, getEntry, sourcePage, type SightingFields, type StoredImage } from '$lib/server/entries'
import { writeLimitFor } from '$lib/server/guard'
import { openTestDb } from '$lib/server/testdb'
import { actions, load } from './+page.server'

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

const picture = (key: string, box: [number, number, number, number] | null): StoredImage => ({
  image_key: key,
  image_type: 'image/png',
  image_w: 1000,
  image_h: 1000,
  thumb_key: `${key}-thumb`,
  box: box ? JSON.stringify([box]) : null,
})

test('source page sort=book orders sightings by original page and crop-box character order using its index', async () => {
  const { db, raw } = openTestDb()
  raw.run("INSERT INTO people(id, name, created_at) VALUES ('p1', 'tester', '2026-01-01T00:00:00Z')")
  const who = { actor: 'p1', ip: null }

  // Insert out of book order: unpaged, p. 10, p. 2 left-column, p. 2 right-column bottom, p. 2 right-column top, p. 2b.
  const eUnpaged = await createEntry(db, entry('⿰木木'), { ...blank, page: null, note: 'unpaged' }, [], who)
  const eP10 = await createEntry(db, entry('⿰火火'), { ...blank, page: 'p. 10', note: 'p10' }, [], who)
  const eP2Left = await createEntry(db, entry('⿰水水'), { ...blank, page: 'p. 2', note: 'p2-left' }, [picture('p2', [150, 100, 40, 40])], who)
  const eP2RightBot = await createEntry(db, entry('⿰土土'), { ...blank, page: 'p. 2', note: 'p2-right-bot' }, [picture('p2', [850, 700, 40, 40])], who)
  const eP2RightTop = await createEntry(db, entry('⿰金金'), { ...blank, page: 'p. 2', note: 'p2-right-top' }, [picture('p2', [850, 100, 40, 40])], who)
  const eP2b = await createEntry(db, entry('⿰日日'), { ...blank, page: '2b', note: 'p2b' }, [], who)
  const sourceId = (await getEntry(db, eUnpaged))!.sightings[0].source_id!

  // Default order preserves insertion order.
  const added = await sourcePage(db, sourceId, 'added')
  expect(added!.sightings.map(s => s.note)).toEqual(['unpaged', 'p10', 'p2-left', 'p2-right-bot', 'p2-right-top', 'p2b'])

  // Book order sorts by (page_order, char_order, id).
  const book = await sourcePage(db, sourceId, 'book')
  expect(book!.sightings.map(s => s.note)).toEqual(['p2-right-top', 'p2-right-bot', 'p2-left', 'p2b', 'p10', 'unpaged'])

  // Editing a sighting's page immediately updates its position in book order.
  const sP10 = (await getEntry(db, eP10))!.sightings[0]
  await editSighting(db, sP10.id, sP10.rev, { ...blank, page: 'p. 1', note: 'p1-edited' }, null, who, null, eP10)
  const afterEdit = await sourcePage(db, sourceId, 'book')
  expect(afterEdit!.sightings.map(s => s.note)).toEqual(['p1-edited', 'p2-right-top', 'p2-right-bot', 'p2-left', 'p2b', 'unpaged'])

  // Route load honors ?sort=book, defaults to added, and rejects unknown ?sort=.
  const loadEvent = (search = '') => ({
    url: new URL(`https://example.test/en/source/${sourceId}${search}`),
    params: { locale: 'en', id: String(sourceId) },
    locals: { person: null, theme: 'system', glyphStyle: 'sans' },
    platform: { env: { DB: db } },
  }) as any
  expect(((await load(loadEvent())) as any).sort).toBe('added')
  const loadedBook = (await load(loadEvent('?sort=book'))) as any
  expect(loadedBook.sort).toBe('book')
  expect(loadedBook.sightings.map((s: { note: string }) => s.note)).toEqual(['p1-edited', 'p2-right-top', 'p2-right-bot', 'p2-left', 'p2b', 'unpaged'])
  await expect(load(loadEvent('?sort=bogus'))).rejects.toMatchObject({ status: 404 })

  // EXPLAIN QUERY PLAN: sort=book reads sightings_by_source_book with no TEMP B-TREE and no unindexed SCAN.
  const plans: { sql: string; details: string }[] = []
  const traced = {
    prepare(sql: string) {
      const statement = db.prepare(sql)
      return {
        bind(...values: unknown[]) {
          const details = (raw.query(`EXPLAIN QUERY PLAN ${sql}`).all(...(values as never[])) as { detail: string }[]).map(row => row.detail).join('\n')
          plans.push({ sql, details })
          return statement.bind(...values)
        },
      }
    },
    batch: (statements: D1PreparedStatement[]) => db.batch(statements),
  } as D1Database
  await sourcePage(traced, sourceId, 'book')
  const directPlans = plans.filter(p => p.sql.includes('sightings_by_source_book'))
  expect(directPlans).toHaveLength(2)
  for (const p of directPlans) {
    expect(p.details).toMatch(/SEARCH s USING INDEX sightings_by_source_book \(source_id=\?\)/)
    expect(p.details).not.toMatch(/TEMP B-TREE|SCAN (?!.*USING)/)
  }

  // Index-drop proof: dropping sightings_by_source_book forces a TEMP B-TREE FOR ORDER BY when INDEXED BY is removed.
  const bareSql = directPlans[0].sql.replace('INDEXED BY sightings_by_source_book ', '')
  const { raw: bare } = openTestDb()
  bare.exec('DROP INDEX sightings_by_source_book')
  const withoutIndex = (bare.query(`EXPLAIN QUERY PLAN ${bareSql}`).all(sourceId) as { detail: string }[]).map(row => row.detail).join('\n')
  expect(withoutIndex).toMatch(/TEMP B-TREE FOR ORDER BY|SCAN s\b/)
  bare.close()
})
