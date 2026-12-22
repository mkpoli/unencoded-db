import { describe, expect, test } from 'bun:test'
import { newClaim } from '$lib/claims'
import { createEntry, editEntry, list, searchByShapeCode, searchTotal, setHidden, type EntryFields, type SightingFields } from './entries'
import { createPerson } from './people'
import { openTestDb } from './testdb'

const fields = (over: Partial<EntryFields> = {}): EntryFields => ({ description: null, radical: null, strokes: null, claims: [], ...over })
const seen = (over: Partial<SightingFields> = {}): SightingFields => ({
  place: 'Book A', url: null, title: 'Book A', author: null, publisher: null, report_date: null, container: null,
  source_kind: null, publication_kind: null, volume: null, number: null, vias: [], closeness: null, original_date: null,
  page: null, contexts: null, style: null, types: null, quotes: null, note: null, ...over,
})

describe('entry_shape_codes indexing and search', () => {
  test('indexes derived shape codes on create, updates on edit, clears on hide', async () => {
    const { db } = openTestDb()
    const who = { actor: (await createPerson(db)).id, ip: null }

    const id = await createEntry(db, fields({ claims: [newClaim('ids', '⿰氵青')], description: 'test char' }), seen(), [], who)

    // Interactive prefix search across methods
    const cjHits = await searchByShapeCode(db, 'cj5', 'eqm')
    expect(cjHits.map(h => h.id)).toEqual([id])
    expect(cjHits[0].code).toBe('eqmb')
    expect(cjHits[0].exact).toBe(false)

    const cjExact = await searchByShapeCode(db, 'cj5', 'eqmb')
    expect(cjExact[0].exact).toBe(true)

    expect((await searchByShapeCode(db, 'wb86', 'igeg')).map(h => h.id)).toEqual([id])
    expect((await searchByShapeCode(db, '4c', '3512')).map(h => h.id)).toEqual([id])
    expect((await searchByShapeCode(db, 'stroke', '44411')).map(h => h.id)).toEqual([id])

    // Browse search with method prefix
    const listed = await list(db, { query: 'cj:eqmb' })
    expect(listed?.tiles.map(i => i.id)).toEqual([id])
    const total = await searchTotal(db, { query: '4c:3512' })
    expect(total?.n).toBe(1)

    // Updating IDS replaces derived shape codes
    const edited = await editEntry(db, id, 1, fields({ claims: [newClaim('ids', '⿺辶首')], description: 'updated' }), who, null)
    expect(edited.ok).toBe(true)
    expect(await searchByShapeCode(db, 'cj5', 'eqmb')).toEqual([])
    expect((await searchByShapeCode(db, 'cj5', 'ythu')).map(h => h.id)).toEqual([id])
    expect((await searchByShapeCode(db, '4c', '3830')).map(h => h.id)).toEqual([id])

    // Hiding removes entry from shape-code index
    await setHidden(db, { entry: id }, true, who, null)
    expect(await searchByShapeCode(db, 'cj5', 'ythu')).toEqual([])
  })
})
