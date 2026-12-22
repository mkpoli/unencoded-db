import { describe, expect, test } from 'bun:test'
import { newClaim } from '$lib/claims'
import { createEntry, editEntry, list, listStatement, searchByShapeCode, searchTotal, setHidden, shapeSize, totalStatement, TOTAL_READ, type EntryFields, type SightingFields } from './entries'
import { createPerson } from './people'
import { openTestDb } from './testdb'
import { shapeCodeUpdates } from '../../../scripts/sweep-shape-codes'

const fields = (over: Partial<EntryFields> = {}): EntryFields => ({ description: null, radical: null, strokes: null, claims: [], ...over })
const seen = (over: Partial<SightingFields> = {}): SightingFields => ({
  place: 'Book A', url: null, title: 'Book A', author: null, publisher: null, report_date: null, container: null,
  source_kind: null, publication_kind: null, volume: null, number: null, vias: [], closeness: null, original_date: null,
  page: null, contexts: null, style: null, types: null, quotes: null, note: null, ...over,
})

describe('entry_shape_codes indexing and search', () => {
  test('a delayed backfill cannot restore codes from an edited IDS snapshot', async () => {
    const { db, raw } = openTestDb()
    const who = { actor: (await createPerson(db)).id, ip: null }
    const id = await createEntry(db, fields({ claims: [newClaim('ids', '⿰氵青')] }), seen(), [], who)
    const { change } = raw.query('SELECT MAX(id) AS change FROM revisions WHERE entry_id = ?').get(id) as { change: number }
    raw.prepare('DELETE FROM entry_shape_codes WHERE entry_id = ?').run(id)
    const pending = shapeCodeUpdates([], [{ entry_id: id, value: '⿰氵青', change }])
    expect(pending.filed).toBeGreaterThan(0)
    raw.exec(pending.updates.join('\n'))
    expect((await searchByShapeCode(db, 'cj5', 'eqmb')).map(row => row.id)).toEqual([id])
    const edited = await editEntry(db, id, 1, fields({ claims: [newClaim('ids', '⿺辶首')] }), who, null)
    expect(edited.ok).toBe(true)
    raw.exec(pending.updates.join('\n'))
    expect(await searchByShapeCode(db, 'cj5', 'eqmb')).toEqual([])
    expect((await searchByShapeCode(db, 'cj5', 'ythu')).map(row => row.id)).toEqual([id])
  })

  test('deduplicates the bounded candidate pool before applying the requested limit', async () => {
    const { db, raw } = openTestDb()
    const actor = (await createPerson(db)).id
    for (const id of [1, 2]) raw.prepare("INSERT INTO entries(id, created_by, created_at, updated_at) VALUES (?, ?, '2026', '2026')").run(id, actor)
    for (const [id, code] of [[1, 'aa'], [1, 'ab'], [1, 'ac'], [2, 'ad']] as const) {
      raw.prepare('INSERT INTO entry_shape_codes VALUES (?, ?, ?)').run(id, 'cj5', code)
    }
    expect((await searchByShapeCode(db, 'cj5', 'a', 2)).map(row => row.id)).toEqual([1, 2])
    expect((await searchByShapeCode(db, 'cj5', 'Ａ', Number.NaN)).map(row => row.id)).toEqual([1, 2])
  })

  test('bounds shape probes by code rows before deduplicating records', async () => {
    const { db, raw } = openTestDb()
    const actor = (await createPerson(db)).id
    raw.prepare("INSERT INTO entries(id, created_by, created_at, updated_at) VALUES (1, ?, '2026', '2026')").run(actor)
    const insert = raw.prepare('INSERT INTO entry_shape_codes VALUES (1, ?, ?)')
    for (let i = 0; i < TOTAL_READ + 50; i++) insert.run('4c', i.toString().padStart(4, '0'))
    expect(await db.prepare(shapeSize).bind('4c', '0', '2').first()).toEqual({ n: TOTAL_READ + 1 })
    expect(await totalStatement(db, { query: '4c:0' }, { shape: { method: '4c', code: '0' } })!.first()).toEqual({ n: 0 })
    raw.exec("INSERT INTO entry_tags(tag, entry_id) VALUES ('all', 1)")
    expect(await totalStatement(db, { query: '4c:0' }, { shape: { method: '4c', code: '0' } })!.first()).toEqual({ n: 1 })
  })

  test('IME and browse lookups use bounded index ranges and entry-key probes', async () => {
    const { db, raw } = openTestDb()
    const plan = (sql: string, values: unknown[]) => (raw.query(`EXPLAIN QUERY PLAN ${sql}`).all(...(values as never[])) as { detail: string }[]).map(row => row.detail).join('\n')
    const statements: { sql: string; values: unknown[] }[] = []
    const batch = db.batch.bind(db)
    db.batch = ((items: D1PreparedStatement[]) => {
      statements.push(...items as unknown as typeof statements)
      return batch(items)
    }) as D1Database['batch']
    await searchByShapeCode(db, 'cj5', 'a')
    expect(statements).toHaveLength(2)
    for (const statement of statements) {
      const details = plan(statement.sql, statement.values)
      expect(details).toContain('SEARCH entry_shape_codes USING PRIMARY KEY')
      expect(details).toContain('SEARCH e USING INTEGER PRIMARY KEY')
      expect(details).not.toMatch(/TEMP B-TREE|SCAN entry_shape_codes|SCAN e\b/)
      expect(statement.values.at(-1)).toBe(120)
    }
    const browse = listStatement(db, { query: 'cj:a' }) as unknown as { sql: string; values: unknown[] }
    const details = plan(browse.sql, browse.values)
    expect(details).toContain('entry_shape_codes_entry (entry_id=? AND method=? AND code>? AND code<?)')
    expect(details).not.toMatch(/TEMP B-TREE|SCAN sc\b/)
    // Dropping the per-entry index exposes the broad method/code range in a correlated probe.
    const missing = openTestDb().raw
    missing.exec('DROP INDEX entry_shape_codes_entry')
    const degraded = (missing.query(`EXPLAIN QUERY PLAN ${browse.sql}`).all(...(browse.values as never[])) as { detail: string }[]).map(row => row.detail).join('\n')
    expect(degraded).not.toContain('entry_shape_codes_entry')
    expect(degraded).toContain('SEARCH sc USING PRIMARY KEY (method=? AND code>? AND code<?)')
  })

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

  test('manual shape_code claims override IDS-derived codes per method', async () => {
    const { db } = openTestDb()
    const who = { actor: (await createPerson(db)).id, ip: null }

    const id = await createEntry(
      db,
      fields({
        claims: [
          newClaim('ids', '⿰氵青'),
          newClaim('shape_code', 'zzzz', { method: 'cj5' }),
        ],
        description: 'override test',
      }),
      seen(),
      [],
      who,
    )

    // Manual override replaces IDS-derived cj5 (`eqmb`), while wb86 stays IDS-derived (`igeg`)
    expect(await searchByShapeCode(db, 'cj5', 'eqmb')).toEqual([])
    expect((await searchByShapeCode(db, 'cj5', 'zzzz')).map(h => h.id)).toEqual([id])
    expect((await searchByShapeCode(db, 'wb86', 'igeg')).map(h => h.id)).toEqual([id])
  })
})
