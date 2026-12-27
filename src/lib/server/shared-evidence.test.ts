import { expect, test } from 'bun:test'
import { addSighting, createEntry, editSource, getEntry, getSighting, linkedSightings, SHARED_SYNC_MAX, syncLinkedSightings, type Citation, type SightingFields, type StoredImage } from './entries'
import { openTestDb } from './testdb'

const who = { actor: 'p1', ip: null }
const blank: SightingFields = {
  place: '', url: null, title: null, author: null, publisher: null, report_date: null,
  container: null, source_kind: null, publication_kind: null, volume: null, number: null,
  vias: [], original_date: null, page: null, contexts: null, style: null, types: null,
  note: null, quotes: null, closeness: null, location: null, lat: null, lng: null,
}
const entry = (ids: string) => ({ description: null, radical: null, strokes: null, glyph: null, claims: [{ key: `ids:${ids}`, kind: 'ids' as const, value: ids, data: null, sightings: [], under: [] }] })
const img = (key: string, box: string | null = null): StoredImage => ({
  image_key: key, image_type: 'image/webp', image_w: 200, image_h: 200, thumb_key: `${key}-thumb`, box,
})
const setup = () => {
  const { db, raw } = openTestDb()
  raw.run("INSERT INTO people(id, name, created_at) VALUES ('p1', 'tester', '2026-01-01T00:00:00Z')")
  return { db, raw }
}

test('linkedSightings finds sightings sharing source_id or image_key and uses indexes without table scans', async () => {
  const { db, raw } = setup()
  const sharedDoc: SightingFields = { ...blank, place: '1959 weather report', title: '百色气象台资料', report_date: '1959', original_date: '1959' }
  const e1 = await createEntry(db, entry('⿰亻上'), { ...sharedDoc, note: '仩' }, [img('doc1959.webp', '[[10,10,20,20]]')], who)
  const e2 = await createEntry(db, entry('⿱艹𫠆'), { ...sharedDoc, note: '𦭒' }, [img('doc1959.webp', '[[80,10,20,20]]')], who)
  // Third entry shares only source_id (different page image)
  const e3 = await createEntry(db, entry('⿰木木'), { ...sharedDoc, page: 'p.2', note: 'third' }, [img('page2.webp')], who)
  // Fourth entry shares only image_key (different source title)
  const e4 = await createEntry(db, entry('⿰水水'), { ...blank, place: '1959 weather report', title: 'Old typo title' }, [img('doc1959.webp', '[[40,40,20,20]]')], who)

  const s1 = (await getEntry(db, e1))!.sightings[0]
  const found = await linkedSightings(db, s1)
  expect(found.more).toBe(false)
  expect(found.items.map(i => ({ entry_id: i.entry_id, viaSource: i.viaSource, viaImage: i.viaImage }))).toEqual([
    { entry_id: e2, viaSource: true, viaImage: true },
    { entry_id: e3, viaSource: true, viaImage: false },
    { entry_id: e4, viaSource: false, viaImage: true },
  ])

  // Verify EXPLAIN QUERY PLAN for both indexed lookups (no SCAN, no TEMP B-TREE)
  const bySourcePlan = raw.query(`EXPLAIN QUERY PLAN
    SELECT s.id, s.entry_id, s.rev, e.ids
    FROM sightings s INDEXED BY sightings_by_source
    CROSS JOIN entries e ON e.id = s.entry_id
    WHERE s.source_id = ?1 AND s.id != ?2 AND s.hidden_at IS NULL AND e.merged_into IS NULL AND e.hidden_at IS NULL
    ORDER BY s.id LIMIT 51`).all(s1.source_id, s1.id).map((r: any) => r.detail).join('\n')
  expect(bySourcePlan).toMatch(/SEARCH s USING INDEX sightings_by_source/)
  expect(bySourcePlan).not.toMatch(/SCAN|TEMP B-TREE/)

  const byImagePlan = raw.query(`EXPLAIN QUERY PLAN
    SELECT s.id, s.entry_id, s.rev, e.ids
    FROM sighting_media x INDEXED BY sighting_media_by_image
    JOIN sightings s ON s.id = x.sighting_id
    JOIN entries e ON e.id = s.entry_id
    WHERE x.image_key = ?1 AND s.id != ?2 AND s.hidden_at IS NULL AND e.merged_into IS NULL AND e.hidden_at IS NULL
    LIMIT 51`).all('doc1959.webp', s1.id).map((r: any) => r.detail).join('\n')
  expect(byImagePlan).toMatch(/SEARCH x USING (COVERING )?INDEX sighting_media_by_image/)
  expect(byImagePlan).not.toMatch(/SCAN|TEMP B-TREE/)
})

test('syncLinkedSightings propagates changed citation and matching image-level fields while preserving per-character fields', async () => {
  const { db } = setup()
  const prev: SightingFields = { ...blank, place: '百色气象台', title: '旧标题', report_date: '1959', original_date: '1959', page: '1' }
  const e1 = await createEntry(db, entry('⿰亻上'), { ...prev, note: '仩（壮）' }, [img('doc.webp', '[[10,10,20,20]]')], who)
  const e2 = await createEntry(db, entry('⿱艹𫠆'), { ...prev, note: '𦭒（蒸）' }, [img('doc.webp', '[[80,10,20,20]]')], who)
  // Same source, different page/image: should get citation update, NOT page override.
  const e3 = await createEntry(db, entry('⿰木木'), { ...prev, page: '5', note: 'keep page 5' }, [img('other.webp')], who)

  const s1 = (await getEntry(db, e1))!.sightings[0]
  const next: SightingFields = { ...prev, title: '广西仩族自治区百色气象台资料', publisher: '百色气象台', report_date: '1960', original_date: '1959-07', page: '1a' }

  const synced = await syncLinkedSightings(db, s1, prev, next, who, 'fix citation')
  expect(synced.skipped).toBe(0)
  expect(synced.updated).toHaveLength(2)

  const after2 = (await getEntry(db, e2))!
  expect(after2.sightings[0].title).toBe('广西仩族自治区百色气象台资料')
  expect(after2.sightings[0].publisher).toBe('百色气象台')
  expect(after2.sightings[0].report_date).toBe('1960')
  expect(after2.sightings[0].original_date).toBe('1959-07')
  expect(after2.sightings[0].page).toBe('1a')
  expect(after2.sightings[0].note).toBe('𦭒（蒸）')
  expect(after2.sightings[0].media[0].box).toBe('[[80,10,20,20]]')

  const after3 = (await getEntry(db, e3))!
  expect(after3.sightings[0].title).toBe('广西仩族自治区百色气象台资料')
  expect(after3.sightings[0].publisher).toBe('百色气象台')
  expect(after3.sightings[0].page).toBe('5')
  expect(after3.sightings[0].original_date).toBe('1959')
  expect(after3.sightings[0].note).toBe('keep page 5')
})

test('editSource updates all direct sightings of a source and handles edge cases', async () => {
  const { db } = setup()
  const base: SightingFields = { ...blank, place: 'Book', title: 'Old Book', report_date: '1959' }
  const e1 = await createEntry(db, entry('⿰亻上'), { ...base, note: 'first' }, [img('a.webp', '[[1,1,10,10]]')], who)
  const e2 = await createEntry(db, entry('⿱艹𫠆'), { ...base, note: 'second' }, [img('a.webp', '[[20,1,10,10]]')], who)
  const oldSourceId = (await getEntry(db, e1))!.sightings[0].source_id!

  const emptyCitation: Citation = { url: null, title: null, author: null, publisher: null, report_date: null, container: null, source_kind: null, publication_kind: null, volume: null, number: null }
  expect(await editSource(db, oldSourceId, emptyCitation, who, null)).toEqual({ ok: false, code: 'blank' })
  expect(await editSource(db, oldSourceId, { ...emptyCitation, title: 'Old Book', report_date: '1959' }, who, null)).toEqual({ ok: false, code: 'unchanged' })

  const updated = await editSource(db, oldSourceId, { ...emptyCitation, title: 'Corrected Book', publisher: 'Press', report_date: '1960' }, who, 'fix title')
  expect(updated.ok).toBe(true)
  if (!updated.ok) return
  expect(updated.updated).toHaveLength(2)
  expect(updated.sourceId).not.toBe(oldSourceId)

  const s1 = (await getEntry(db, e1))!.sightings[0]
  const s2 = (await getEntry(db, e2))!.sightings[0]
  expect(s1.source_id).toBe(updated.sourceId)
  expect(s2.source_id).toBe(updated.sourceId)
  expect(s1.title).toBe('Corrected Book')
  expect(s2.title).toBe('Corrected Book')
  expect(s1.note).toBe('first')
  expect(s2.note).toBe('second')
  expect((await getEntry(db, e1))!.entry.first_year).toBe('1960')
  expect((await getEntry(db, e2))!.entry.first_year).toBe('1960')
})

test('editSource preserves source aliases and archives on the replacement source', async () => {
  const { db, raw } = setup()
  const base: SightingFields = { ...blank, place: 'Book', title: 'Old Book', report_date: '1959' }
  const e1 = await createEntry(db, entry('⿰亻上'), base, [], who)
  const oldSourceId = (await getEntry(db, e1))!.sightings[0].source_id!
  raw.run("INSERT INTO source_aliases(source_id, spelling, lookup) VALUES (?, 'OB', 'ob')", [oldSourceId])
  raw.run("INSERT INTO source_archives(source_id, url) VALUES (?, 'https://web.archive.org/web/2026/https://example.test')", [oldSourceId])

  const updated = await editSource(db, oldSourceId, { url: null, title: 'New Book', author: null, publisher: null, report_date: '1959', container: null, source_kind: null, publication_kind: null, volume: null, number: null }, who, null)
  expect(updated.ok).toBe(true)
  if (!updated.ok) return
  expect(raw.query('SELECT spelling FROM source_aliases WHERE source_id = ?').all(updated.sourceId)).toEqual([{ spelling: 'OB' }])
  expect(raw.query('SELECT url FROM source_archives WHERE source_id = ?').all(updated.sourceId)).toEqual([{ url: 'https://web.archive.org/web/2026/https://example.test' }])
})

test('editSource refuses sources exceeding SHARED_SYNC_MAX', async () => {
  const { db } = setup()
  const base: SightingFields = { ...blank, place: 'Big Dict', title: 'Big Dict', url: 'https://example.test/dict' }
  const firstEntry = await createEntry(db, entry('⿰亻上'), base, [], who)
  for (let i = 0; i < SHARED_SYNC_MAX; i++) {
    await addSighting(db, firstEntry, { ...base, page: String(i + 2) }, [], who)
  }
  const sourceId = (await getSighting(db, 1))!.source_id!
  const result = await editSource(db, sourceId, { url: 'https://example.test/dict', title: 'Renamed', author: null, publisher: null, report_date: null, container: null, source_kind: null, publication_kind: 'website', volume: null, number: null }, who, null)
  expect(result).toEqual({ ok: false, code: 'tooMany', count: SHARED_SYNC_MAX + 1 })
})
