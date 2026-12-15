import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { newClaim } from '$lib/claims'
import { createEntry, list, listStatement, searchFound, searchTotal, VARIANTS_MAX, type EntryFields, type SightingFields } from './entries'
import { createPerson } from './people'
import { openTestDb } from './testdb'
import {
  clearVariantsCache,
  expandQueryVariants,
  incomingRelationVariantsStatement,
  outgoingRelationVariantsStatement,
  type VariantContext,
} from './variants'

const BLOCKS_DIR = join(import.meta.dir, '../../../static/variants')

const localContext: VariantContext = {
  fetch: (async (input: RequestInfo | URL) => {
    const path = String(input)
    const match = /^\/variants\/([0-9a-f]+)\.tsv$/.exec(path)
    if (!match) return new Response('not found', { status: 404 })
    const file = join(BLOCKS_DIR, `${match[1]}.tsv`)
    if (!existsSync(file)) return new Response('not found', { status: 404 })
    return new Response(readFileSync(file, 'utf8'), {
      status: 200,
      headers: { 'content-type': 'text/tab-separated-values; charset=utf-8' },
    })
  }) as typeof fetch,
}

const fields = (over: Partial<EntryFields> = {}): EntryFields => ({
  description: null,
  radical: null,
  strokes: null,
  claims: [],
  ...over,
})

const seen = (place: string): SightingFields => ({
  place,
  url: null,
  title: null,
  author: null,
  publisher: null,
  report_date: null,
  container: null,
  source_kind: null,
  publication_kind: null,
  volume: null,
  number: null,
  vias: [],
  closeness: null,
  original_date: null,
  page: null,
  contexts: null,
  style: null,
  types: null,
  quotes: null,
  note: null,
})

describe('server variant expansion and search', () => {
  test('expands 叔 to include 𠦑 and other attested variants from sharded blocks', async () => {
    clearVariantsCache()
    const { variants, direct } = await expandQueryVariants('叔', localContext)
    expect(variants).toContain('𠦑')
    expect(variants).toContain('尗')
    expect(variants).toContain('𡬟')
    expect(variants).toContain('𡬧')
    expect(variants).toContain('𡭫')
    expect(variants.length).toBeLessThanOrEqual(VARIANTS_MAX)
    expect(direct.some(l => l.target === '𠦑' && l.widens)).toBe(true)
  })

  test('searching 叔 with variants finds records for 𠦑 and unencoded IDS variants, while exact mode restricts to 叔', async () => {
    clearVariantsCache()
    const { db, raw } = openTestDb()
    const who = { actor: (await createPerson(db)).id, ip: null }
    // Record 1: 𠦑 (no mention of 叔 anywhere in its claims)
    const r1 = await createEntry(db, fields({
      claims: [
        newClaim('ids', '⿰上又'),
        newClaim('encoding', 'U+20991', { charset: 'unicode' }),
      ],
    }), seen('p.1'), [], who)
    // Record 2: unencoded variant ⿰尗刂 claiming relation=variant to 叔
    const r2 = await createEntry(db, fields({
      claims: [
        newClaim('ids', '⿰尗刂'),
        newClaim('relation', '叔', { relationship: 'variant' }),
      ],
    }), seen('p.2'), [], who)
    // Record 3: unrelated character ⿰木水
    await createEntry(db, fields({
      claims: [newClaim('ids', '⿰木水')],
    }), seen('p.3'), [], who)

    const { variants } = await expandQueryVariants('叔', localContext, db)
    expect(variants).toContain('𠦑')
    expect(variants).toContain('⿰尗刂')

    // With variants enabled (default): finds both 𠦑 (via han-variants) and ⿰尗刂 (via relation)
    const withVariants = await list(db, { query: '叔', variants })
    expect(withVariants?.tiles.map(t => t.id).sort()).toEqual([r1, r2].sort())
    expect(await searchTotal(db, { query: '叔', variants })).toMatchObject({ n: 2, floor: false })
    expect((await searchFound(db, { query: '叔', variants }, 10))?.sort()).toEqual([r1, r2].sort())

    // Exact mode (variants omitted): finds only r2 (which directly cites 叔), NOT 𠦑
    const exactOnly = await list(db, { query: '叔' })
    expect(exactOnly?.tiles.map(t => t.id)).toEqual([r2])
    expect(await searchTotal(db, { query: '叔' })).toMatchObject({ n: 1, floor: false })

    // Verify EXPLAIN QUERY PLAN for relation expansion and variant-widened listStatement
    const explain = (stmt: unknown) => {
      const { sql, values } = stmt as { sql: string; values: unknown[] }
      return (raw.query(`EXPLAIN QUERY PLAN ${sql}`).all(...(values as never[])) as { detail: string }[]).map(r => r.detail)
    }

    const inPlan = explain(incomingRelationVariantsStatement(db, '叔')).join('\n')
    expect(inPlan).toContain('claims_by_value')
    expect(inPlan).not.toContain('SCAN k')
    expect(inPlan).not.toContain('TEMP B-TREE')

    const outPlan = explain(outgoingRelationVariantsStatement(db, '叔')).join('\n')
    expect(outPlan).toContain('claims_by_value')
    expect(outPlan).not.toContain('SCAN k')
    expect(outPlan).not.toContain('TEMP B-TREE')

    const listStmt = listStatement(db, { query: '叔', variants })!
    const listPlan = explain(listStmt).join('\n')
    expect(listPlan).not.toContain('SCAN ')
    expect(listPlan).not.toContain('TEMP B-TREE')
  })

  test('caps variant tags and stays well below D1 100-parameter bind limit', () => {
    const { db } = openTestDb()
    const many = Array.from({ length: 50 }, (_, i) => String.fromCodePoint(0x4e00 + i))
    const stmt = listStatement(db, {
      query: '叔',
      variants: many,
      excludeTags: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'],
      yearFrom: 1600,
      yearTo: 1900,
    }) as unknown as { values: unknown[] }
    expect(stmt.values.length).toBeLessThan(80)
  })
})
