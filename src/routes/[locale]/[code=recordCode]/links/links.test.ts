import { expect, test } from 'bun:test'
import { newClaim } from '$lib/claims'
import { recordCode } from '$lib/code'
import {
  addSighting,
  createEntry,
  getEntry,
  getSighting,
  history,
  mergeEntry,
  rawCitesOfSightings,
  type Cite,
  type EntryFields,
  type SightingFields,
} from '$lib/server/entries'
import { openTestDb } from '$lib/server/testdb'
import { actions, load } from './+page.server'

const who = { actor: 'p1', ip: null }

const entryFields = (ids = '⿰山東'): EntryFields => ({
  description: null,
  radical: null,
  strokes: null,
  claims: [newClaim('ids', ids)],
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
  title: 'Work',
  author: null,
  publisher: null,
  report_date: null,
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
  const makeEvent = (code: string, form?: FormData, editsLimit?: { calls: number; max: number }) => ({
    request: form ? { formData: async () => form } : new Request(`https://example.test/en/${code}/links`),
    url: new URL(`https://example.test/en/${code}/links`),
    params: { locale: 'en', code },
    locals: { person: { id: 'p1', name: 'Person', role: 'editor', banned_at: null } },
    platform: {
      env: {
        DB: db,
        MEDIA: {},
        ...(editsLimit ? { EDITS: { limit: async () => ({ success: ++editsLimit.calls <= editsLimit.max }) } } : {}),
      },
    },
    getClientAddress: () => '127.0.0.1',
  }) as any
  return { db, raw, makeEvent }
}

test('GET /links loads sightings, redirects merged records, and 404s invalid codes', async () => {
  const { db, makeEvent } = setup()
  const e1 = await createEntry(db, entryFields(), sightingFields({ title: '字彙補', report_date: '1666', url: 'https://example.test/zhb' }), [], who)
  const e2 = await createEntry(db, entryFields('⿱山東'), sightingFields({ title: 'Other', url: 'https://example.test/o' }), [], who)

  const loaded = await load(makeEvent(recordCode(e1))) as any
  expect(loaded.id).toBe(e1)
  expect(loaded.sightings).toHaveLength(1)

  expect((await mergeEntry(db, e2, e1, who, null)).ok).toBe(true)
  await expect(load(makeEvent(recordCode(e2)))).rejects.toMatchObject({ status: 302, location: `/en/${recordCode(e1)}/links` })
  await expect(load(makeEvent('R+9999'))).rejects.toMatchObject({ status: 404 })
})

test('POST /links wires multiple sightings atomically, reverses direction in one submit, preserves unseen stubs, and updates source_citations', async () => {
  const { db, raw, makeEvent } = setup()
  const entryId = await createEntry(db, entryFields(), sightingFields({
    title: '字彙補',
    report_date: '1666',
    url: 'https://example.test/zhb',
    cites: [cite({ title: '龍龕手鑑', report_date: '997', quote: '見《龍龕》' })],
  }), [], who)
  const s1 = (await getEntry(db, entryId))!.sightings[0].id
  const s2 = (await addSighting(db, entryId, sightingFields({ title: '康熙字典', report_date: '1716', url: 'https://example.test/kx' }), [], who))!
  const s3 = (await addSighting(db, entryId, sightingFields({ title: '漢語大字典', report_date: '1990', url: 'https://example.test/hydzd' }), [], who))!
  const stubSourceId = (await getSighting(db, s1))!.cites[0].source_id!

  // Wire s2 -> s1 (quotes) and s3 -> s2 (derived with note) in one submit.
  const form = new FormData()
  form.set(`rev_${s1}`, '1')
  form.set(`rev_${s2}`, '1')
  form.set(`rev_${s3}`, '1')
  form.append(`cite_${s2}`, String(s1))
  form.set(`kind_${s2}_${s1}`, 'quotes')
  form.append(`cite_${s3}`, String(s2))
  form.set(`kind_${s3}_${s2}`, 'derived')
  form.set(`note_${s3}_${s2}`, 'Shared glyph corruption')
  form.set('summary', 'Wire dictionary lineage')
  await expect(actions.default(makeEvent(recordCode(entryId), form))).rejects.toMatchObject({ status: 303, location: `/en/${recordCode(entryId)}` })

  // s1 untouched (no spurious revision) and kept its unseen stub; s2 and s3 bumped to rev 2.
  const after1 = (await getSighting(db, s1))!
  const after2 = (await getSighting(db, s2))!
  const after3 = (await getSighting(db, s3))!
  expect(after1.rev).toBe(1)
  expect(after1.cites[0]).toMatchObject({ status: 'unseen', source_id: stubSourceId, quote: '見《龍龕》' })
  expect(after2.rev).toBe(2)
  expect(after2.cites[0]).toMatchObject({ status: 'witness', sighting: s1, kind: 'quotes' })
  expect(after3.rev).toBe(2)
  expect(after3.cites[0]).toMatchObject({ status: 'witness', sighting: s2, kind: 'derived', note: 'Shared glyph corruption' })

  const edits = (await history(db, entryId)).filter(row => row.kind === 'sighting_edit')
  expect(edits).toHaveLength(2)
  expect(edits.every(row => row.summary === 'Wire dictionary lineage')).toBe(true)

  // source_citations updated for both new pairs.
  const pairs = raw.query('SELECT citing_source_id, cited_source_id, records, quotes_count, derived_count FROM source_citations ORDER BY citing_source_id, cited_source_id').all()
  expect(pairs).toContainEqual({ citing_source_id: after2.source_id!, cited_source_id: after1.source_id!, records: 1, quotes_count: 1, derived_count: 0 })
  expect(pairs).toContainEqual({ citing_source_id: after3.source_id!, cited_source_id: after2.source_id!, records: 1, quotes_count: 0, derived_count: 1 })

  // Reversing s2 -> s1 into s1 -> s2 in a single batch succeeds without false cycle errors!
  const reverseForm = new FormData()
  reverseForm.set(`rev_${s1}`, String(after1.rev))
  reverseForm.set(`rev_${s2}`, String(after2.rev))
  reverseForm.set(`rev_${s3}`, String(after3.rev))
  reverseForm.append(`cite_${s1}`, String(s2))
  reverseForm.set(`kind_${s1}_${s2}`, 'quotes')
  reverseForm.append(`cite_${s3}`, String(s2))
  reverseForm.set(`kind_${s3}_${s2}`, 'derived')
  reverseForm.set(`note_${s3}_${s2}`, 'Shared glyph corruption')
  await expect(actions.default(makeEvent(recordCode(entryId), reverseForm))).rejects.toMatchObject({ status: 303 })

  expect((await getSighting(db, s1))!.cites.map(c => c.sighting)).toEqual([null, s2])
  expect((await getSighting(db, s2))!.cites).toEqual([])
  // s3 unchanged in reverseForm -> rev stays 2!
  expect((await getSighting(db, s3))!.rev).toBe(2)

  // No-op submit writes 0 revisions.
  const beforeRevs = (await history(db, entryId)).length
  const noop = new FormData()
  noop.set(`rev_${s1}`, '2')
  noop.set(`rev_${s2}`, '3')
  noop.set(`rev_${s3}`, '2')
  noop.append(`cite_${s1}`, String(s2))
  noop.set(`kind_${s1}_${s2}`, 'quotes')
  noop.append(`cite_${s3}`, String(s2))
  noop.set(`kind_${s3}_${s2}`, 'derived')
  noop.set(`note_${s3}_${s2}`, 'Shared glyph corruption')
  await expect(actions.default(makeEvent(recordCode(entryId), noop))).rejects.toMatchObject({ status: 303 })
  expect((await history(db, entryId)).length).toBe(beforeRevs)
})

test('POST /links rejects intra-batch cycles, cross-record cycles, missing derived notes, stale rev conflicts, and rate limits without partial writes', async () => {
  const { db, makeEvent } = setup()
  const e1 = await createEntry(db, entryFields(), sightingFields({ title: 'Work A', url: 'https://example.test/a' }), [], who)
  const s1 = (await getEntry(db, e1))!.sightings[0].id
  const s2 = (await addSighting(db, e1, sightingFields({ title: 'Work B', url: 'https://example.test/b' }), [], who))!

  // External record whose sighting cites s1.
  const e2 = await createEntry(db, entryFields('⿱山東'), sightingFields({
    title: 'External',
    url: 'https://example.test/ext',
    cites: [cite({ sighting: s1 })],
  }), [], who)
  const ext = (await getEntry(db, e2))!.sightings[0].id

  // 1. Intra-batch 2-cycle (s1 -> s2 and s2 -> s1) rejected with 400 citeCycle, zero writes.
  const cycleForm = new FormData()
  cycleForm.set(`rev_${s1}`, '1')
  cycleForm.set(`rev_${s2}`, '1')
  cycleForm.append(`cite_${s1}`, String(s2))
  cycleForm.append(`cite_${s2}`, String(s1))
  const cycleRes = await actions.default(makeEvent(recordCode(e1), cycleForm)) as any
  expect(cycleRes.status).toBe(400)
  expect(cycleRes.data.error).toBe('citeCycle')
  expect((await getSighting(db, s1))!.rev).toBe(1)
  expect((await getSighting(db, s2))!.rev).toBe(1)

  // 2. Cross-record cycle (s1 -> ext, where ext already cites s1) rejected with 400 citeCycle.
  const crossCycleForm = new FormData()
  crossCycleForm.set(`rev_${s1}`, '1')
  crossCycleForm.set(`rev_${s2}`, '1')
  crossCycleForm.set(`cross_${s1}`, `#${ext}`)
  const crossCycleRes = await actions.default(makeEvent(recordCode(e1), crossCycleForm)) as any
  expect(crossCycleRes.status).toBe(400)
  expect(crossCycleRes.data.error).toBe('citeCycle')

  // 3. Derived without note rejected with 400 citeNote.
  const noteForm = new FormData()
  noteForm.set(`rev_${s1}`, '1')
  noteForm.set(`rev_${s2}`, '1')
  noteForm.append(`cite_${s2}`, String(s1))
  noteForm.set(`kind_${s2}_${s1}`, 'derived')
  const noteRes = await actions.default(makeEvent(recordCode(e1), noteForm)) as any
  expect(noteRes.status).toBe(400)
  expect(noteRes.data.error).toBe('citeNote')

  // 4. Stale rev returns 409 conflict.
  const staleForm = new FormData()
  staleForm.set(`rev_${s1}`, '1')
  staleForm.set(`rev_${s2}`, '99')
  staleForm.append(`cite_${s2}`, String(s1))
  const staleRes = await actions.default(makeEvent(recordCode(e1), staleForm)) as any
  expect(staleRes.status).toBe(409)
  expect(staleRes.data.error).toBe('conflict')

  // 5. Multi-sighting edit exceeding remaining EDITS rate limit returns 429 without partial writes.
  const limitForm = new FormData()
  limitForm.set(`rev_${s1}`, '1')
  limitForm.set(`rev_${s2}`, '1')
  limitForm.set(`cross_${s1}`, 'https://example.test/en/R+0002#sighting-999999')
  const missingCross = await actions.default(makeEvent(recordCode(e1), limitForm)) as any
  expect(missingCross.status).toBe(400)
  expect(missingCross.data.error).toBe('citeMissing')

  // Create a clean third sighting and edit 2 sightings with a limiter allowing only 1 call.
  const s3 = (await addSighting(db, e1, sightingFields({ title: 'Work C', url: 'https://example.test/c' }), [], who))!
  const twoEditForm = new FormData()
  twoEditForm.set(`rev_${s1}`, '1')
  twoEditForm.set(`rev_${s2}`, '1')
  twoEditForm.set(`rev_${s3}`, '1')
  twoEditForm.append(`cite_${s2}`, String(s1))
  twoEditForm.append(`cite_${s3}`, String(s2))
  const rateLimited = await actions.default(makeEvent(recordCode(e1), twoEditForm, { calls: 0, max: 1 })) as any
  expect(rateLimited.status).toBe(429)
  expect(rateLimited.data.error).toBe('slow')
  expect((await getSighting(db, s2))!.cites).toEqual([])
  expect((await getSighting(db, s3))!.cites).toEqual([])
})

test('EXPLAIN QUERY PLAN verifies rawCitesOfSightings uses sighting_cites primary key with no table scan', async () => {
  const { db, raw } = setup()
  const entryId = await createEntry(db, entryFields(), sightingFields({ title: 'Work A', url: 'https://example.test/a' }), [], who)
  const s1 = (await getEntry(db, entryId))!.sightings[0].id
  const plans: string[] = []
  const traced = {
    prepare(sql: string) {
      const stmt = db.prepare(sql)
      return {
        bind: (...values: unknown[]) => ({
          all: () => {
            plans.push(...(raw.query(`EXPLAIN QUERY PLAN ${sql}`).all(...(values as never[])) as { detail: string }[]).map(r => r.detail))
            return stmt.bind(...values).all()
          },
        }),
      }
    },
  } as unknown as D1Database
  await rawCitesOfSightings(traced, [s1])
  const joined = plans.join('\n')
  expect(joined).not.toMatch(/SCAN (?:sighting_cites|sc|sources|c)\b/)
  expect(joined).toContain('PRIMARY KEY')
})
