import { expect, test } from 'bun:test'
import { newClaim } from '$lib/claims'
import { recordCode } from '$lib/code'
import { createEntry, getEntry, getSighting, type Cite, type EntryFields, type SightingFields } from '$lib/server/entries'
import { openTestDb } from '$lib/server/testdb'
import { actions, load } from './[locale]/[code=recordCode]/sighting/new/+page.server'

const who = { actor: 'p1', ip: null }

const entryFields = (): EntryFields => ({
  description: null,
  radical: null,
  strokes: null,
  claims: [newClaim('ids', '⿰山東')],
})

const cite = (overrides: Partial<Cite> = {}): Cite => ({
  kind: 'quotes',
  sighting: null,
  url: null,
  title: null,
  author: null,
  publisher: null,
  report_date: null,
  container: null,
  source_kind: null, publication_kind: null, volume: null, number: null,
  quote: null,
  note: null,
  ...overrides,
})

const sightingFields = (overrides: Partial<SightingFields> = {}): SightingFields => ({
  place: 'Dictionary',
  url: 'https://example.test/source',
  title: '康熙字典',
  author: null,
  publisher: null,
  report_date: '1716',
  container: null,
  source_kind: null, publication_kind: null, volume: null, number: null,
  vias: [],
  cites: [],
  original_date: null,
  page: null,
  contexts: null,
  style: null,
  closeness: null,
  types: null,
  note: null,
  quotes: null,
  ...overrides,
})

function setup() {
  const { db, raw } = openTestDb()
  raw.exec("INSERT INTO people(id, name, created_at) VALUES ('p1', 'Person', '2026')")
  const makeEvent = (code: string, options: { search?: string; form?: FormData } = {}) => ({
    request: options.form ? { formData: async () => options.form } : new Request(`https://example.test/en/${code}/sighting/new${options.search ?? ''}`),
    url: new URL(`https://example.test/en/${code}/sighting/new${options.search ?? ''}`),
    params: { locale: 'en', code },
    locals: { person: { id: 'p1', name: 'Person', role: 'editor', banned_at: null } },
    platform: { env: { DB: db, MEDIA: {} } },
    getClientAddress: () => '127.0.0.1',
  }) as any
  return { db, raw, makeEvent }
}

test('GET ?fulfills=<source_id> loads matching unseen target and ignores unrelated or malformed ids', async () => {
  const { db, makeEvent } = setup()
  const entryId = await createEntry(db, entryFields(), sightingFields({
    cites: [cite({ title: '龍龕手鑑', report_date: '997', quote: '《龍龕》音某' })],
  }), [], who)
  const otherId = await createEntry(db, entryFields(), sightingFields({
    title: '廣韻',
    url: 'https://example.test/gy',
    cites: [cite({ title: '切韻', report_date: '601' })],
  }), [], who)
  const entry = (await getEntry(db, entryId))!
  const other = (await getEntry(db, otherId))!
  const stubSourceId = entry.sightings[0].cites[0].source_id!
  const unrelatedSourceId = other.sightings[0].cites[0].source_id!

  const loaded = await load(makeEvent(recordCode(entryId), { search: `?fulfills=${stubSourceId}` })) as any
  expect(loaded.fulfill).toEqual({
    sourceId: stubSourceId,
    source: {
      url: null,
      title: '龍龕手鑑',
      author: null,
      publisher: null,
      report_date: '997',
      container: null,
      source_kind: null, publication_kind: null, volume: null, number: null,
    },
    citers: [{
      sighting_id: entry.sightings[0].id,
      title: '康熙字典',
      place: 'Dictionary',
      kind: 'quotes',
      quote: '《龍龕》音某',
      note: null,
    }],
  })

  // Unrelated source (named only on another record) or malformed param yields null.
  expect((await load(makeEvent(recordCode(entryId), { search: `?fulfills=${unrelatedSourceId}` })) as any).fulfill).toBeNull()
  expect((await load(makeEvent(recordCode(entryId), { search: '?fulfills=abc' })) as any).fulfill).toBeNull()
})

test('POST sighting/new fulfills unseen stub when checked, skips when unchecked, and preserves checkbox on validation failure', async () => {
  const { db, makeEvent } = setup()
  const entryId = await createEntry(db, entryFields(), sightingFields({
    cites: [cite({ title: '龍龕手鑑', report_date: '997', quote: '《龍龕》音某' })],
  }), [], who)
  const citerId = (await getEntry(db, entryId))!.sightings[0].id
  const stubSourceId = (await getSighting(db, citerId))!.cites[0].source_id!

  // Validation failure (missing image/url) preserves unchecked state.
  const invalidForm = new FormData()
  invalidForm.set('title', '龍龕手鑑')
  invalidForm.set('fulfills_source', String(stubSourceId))
  const failed = await actions.default(makeEvent(recordCode(entryId), { form: invalidForm })) as any
  expect(failed.status).toBe(400)
  expect(failed.data.error).toBe('evidence')
  expect(failed.data.fulfillChecked).toBe(false)

  // Unchecked submission adds the sighting without touching the unseen stub.
  const uncheckedForm = new FormData()
  uncheckedForm.set('title', '玉篇')
  uncheckedForm.set('url', 'https://example.test/yp')
  uncheckedForm.set('fulfills_source', String(stubSourceId))
  await expect(actions.default(makeEvent(recordCode(entryId), { form: uncheckedForm }))).rejects.toMatchObject({ status: 303 })
  expect((await getSighting(db, citerId))!.cites[0]).toMatchObject({ status: 'unseen', sighting: null, source_id: stubSourceId })

  // Checked submission adds the sighting and atomically upgrades the unseen stub.
  const checkedForm = new FormData()
  checkedForm.set('title', '龍龕手鑑')
  checkedForm.set('report_date', '997')
  checkedForm.set('url', 'https://example.test/lk')
  checkedForm.set('fulfills_source', String(stubSourceId))
  checkedForm.set('fulfill', String(stubSourceId))
  await expect(actions.default(makeEvent(recordCode(entryId), { form: checkedForm }))).rejects.toMatchObject({ status: 303 })

  const afterEntry = (await getEntry(db, entryId))!
  expect(afterEntry.sightings).toHaveLength(3)
  const newSighting = afterEntry.sightings.at(-1)!
  const upgraded = (await getSighting(db, citerId))!
  expect(upgraded.cites[0]).toMatchObject({ status: 'witness', sighting: newSighting.id, source_id: stubSourceId, quote: '《龍龕》音某' })
})
