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
  incomingIdsRelationVariantsStatement,
  incomingRelationVariantsStatement,
  outgoingIdsRelationVariantsStatement,
  outgoingRelationVariantsStatement,
  type VariantContext,
} from './variants'

const BLOCKS_DIR = join(import.meta.dir, '../../../static/variants')
const IDS_BLOCKS_DIR = join(import.meta.dir, '../../../static/variants-ids')
const META_DIR = join(import.meta.dir, '../../../static/variants-meta')

const localContext: VariantContext = {
  fetch: (async (input: RequestInfo | URL) => {
    const path = String(input)
    const charMatch = /^\/variants\/([0-9a-f]+)\.tsv$/.exec(path)
    const idsMatch = /^\/variants-ids\/([0-9a-f]{2})\.tsv$/.exec(path)
    const metaMatch = /^\/variants-meta\/(components|layouts)\.tsv$/.exec(path)
    const file = charMatch
      ? join(BLOCKS_DIR, `${charMatch[1]}.tsv`)
      : idsMatch
        ? join(IDS_BLOCKS_DIR, `${idsMatch[1]}.tsv`)
        : metaMatch
          ? join(META_DIR, `${metaMatch[1]}.tsv`)
          : null
    if (!file || !existsSync(file)) return new Response('not found', { status: 404 })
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
  test('expands 叔 to include 𠦑 and other attested variants with source provenance from sharded blocks', async () => {
    clearVariantsCache()
    const { variants, variantItems, direct } = await expandQueryVariants('叔', localContext)
    expect(variants).toContain('𠦑')
    expect(variants).toContain('尗')
    expect(variants).toContain('𡬟')
    expect(variants).toContain('𡬧')
    expect(variants).toContain('𡭫')
    expect(variants.length).toBeLessThanOrEqual(VARIANTS_MAX)
    expect(direct.some(l => l.target === '𠦑' && l.widens)).toBe(true)
    const item = variantItems.find(v => v.form === '𠦑')
    expect(item?.hop).toBe(1)
    expect(item?.sources).toContain('moedict-variants')
    expect(item?.sources).toContain('cbeta')
    expect(item?.note).toContain('A00474-002')

    // Non-widening direct borrowing (七 -> 桼) reached via 2-hop widening (七 -> 漆 -> 桼) stays hop 2;
    // the wide limit keeps the direct variants of 七 from filling the list first
    const qi = await expandQueryVariants('七', localContext, undefined, 200)
    const qi2 = qi.variantItems.find(v => v.form === '桼')
    expect(qi2?.hop).toBe(2)
    expect(qi2?.sources).toEqual([])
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
    expect(listPlan).not.toMatch(/^SCAN (?!.*VIRTUAL TABLE INDEX \d+:=?M)/m)
    expect(listPlan).not.toContain('TEMP B-TREE')

    // Unencoded IDS query (⿰尗刂) expands via static IDS blocks to 叔, 𠦑, 尗 and finds both r1 (𠦑) and r2 (⿰尗刂)
    const { variants: idsVariants } = await expandQueryVariants('⿰尗刂', localContext, db)
    expect(idsVariants).toContain('叔')
    expect(idsVariants).toContain('𠦑')
    const idsSearch = await list(db, { query: '⿰尗刂', variants: idsVariants })
    expect(idsSearch?.tiles.map(t => t.id).sort()).toEqual([r1, r2].sort())
    // Exact mode on unencoded IDS restricts to ⿰尗刂 alone
    const idsExact = await list(db, { query: '⿰尗刂' })
    expect(idsExact?.tiles.map(t => t.id)).toEqual([r2])

    const idsInPlan = explain(incomingIdsRelationVariantsStatement(db, '⿰尗刂')).join('\n')
    expect(idsInPlan).toContain('claims_by_value')
    expect(idsInPlan).not.toContain('SCAN k')
    const idsOutPlan = explain(outgoingIdsRelationVariantsStatement(db, '⿰尗刂')).join('\n')
    expect(idsOutPlan).toContain('claims_by_value')
    expect(idsOutPlan).not.toContain('SCAN k')
    const idsListPlan = explain(listStatement(db, { query: '⿰尗刂', variants: idsVariants })!).join('\n')
    expect(idsListPlan).not.toMatch(/^SCAN (?!.*VIRTUAL TABLE INDEX \d+:=?M)/m)
    expect(idsListPlan).not.toContain('TEMP B-TREE')
  })

  test('finds the newest records across more branches than D1 allows in one compound SELECT', async () => {
    const { db } = openTestDb()
    const who = { actor: (await createPerson(db)).id, ip: null }
    const variants = ['艸', '草', '艹', '艹', '卝', '⺾', '⺿', '⻀', '䒑', '⿲丶丨人']
    const made: number[] = []
    for (const value of ['艹', ...variants.slice(0, 5)]) {
      made.push(await createEntry(db, fields({ claims: [newClaim('ids', value)] }), seen(`p.${value}`), [], who))
    }
    // Enough records outside the variants that the search reads the variant tags, not the whole 'all' range.
    for (let at = 0; at < 20; at++) await createEntry(db, fields({ claims: [newClaim('ids', '木')] }), seen(`f.${at}`), [], who)
    expect(await searchFound(db, { query: '艹', variants }, 10)).toEqual(made.toReversed())
  })

  test('derives 1-step structural 異寫字 for whole-IDS queries in a separate tier and matches D1 records', async () => {
    clearVariantsCache()
    const { db, raw } = openTestDb()
    const who = { actor: (await createPerson(db)).id, ip: null }

    const { variants, derived } = await expandQueryVariants('⿰亻木', localContext)
    expect(derived.length).toBeGreaterThan(0)
    // Derived structural forms are kept strictly separate from attested variants.
    const attestedSet = new Set(variants)
    for (const item of derived) {
      expect(attestedSet.has(item.ids)).toBe(false)
      expect(item.ids).not.toBe('⿰亻木')
      expect(item.count).toBeGreaterThanOrEqual(3)
    }

    // Store a record under one of the derived structural IDS forms and confirm search finds it.
    const targetIds = derived[0].ids
    const derivedRecord = await createEntry(db, fields({
      claims: [newClaim('ids', targetIds)],
    }), seen('p.10'), [], who)

    const searchVariants = [...variants, ...derived.map(d => d.ids)]
    const found = await list(db, { query: '⿰亻木', variants: searchVariants })
    expect(found?.tiles.map(t => t.id)).toContain(derivedRecord)

    // Exact mode excludes derived structural forms.
    const exactOnly = await list(db, { query: '⿰亻木' })
    expect(exactOnly?.tiles.map(t => t.id)).not.toContain(derivedRecord)

    // Verify EXPLAIN QUERY PLAN remains indexed with derived variants included.
    const stmt = listStatement(db, { query: '⿰亻木', variants: searchVariants })! as unknown as { sql: string; values: unknown[] }
    const plan = (raw.query(`EXPLAIN QUERY PLAN ${stmt.sql}`).all(...(stmt.values as never[])) as { detail: string }[]).map(r => r.detail).join('\n')
    expect(plan).not.toContain('SCAN ')
    expect(plan).not.toContain('TEMP B-TREE')

    // Layout anchor slot and minCount>=3: ⿰木山 must not match ⿰山⬚ -> ⿱山⬚
    const { derived: shanRight } = await expandQueryVariants('⿰木山', localContext)
    expect(shanRight.some(d => d.ids === '⿱木山')).toBe(false)
    for (const item of shanRight) expect(item.count).toBeGreaterThanOrEqual(3)

    // Transient 503 on either components.tsv or layouts.tsv recovers on subsequent requests
    for (const badFile of ['components.tsv', 'layouts.tsv']) {
      clearVariantsCache()
      const flakyContext: VariantContext = {
        fetch: (async (input: RequestInfo | URL) =>
          String(input).includes(badFile) ? new Response('unavailable', { status: 503 }) : localContext.fetch!(input)) as typeof fetch,
      }
      await expandQueryVariants('⿰山木', flakyContext)
      const recovered = await expandQueryVariants('⿰山木', localContext)
      expect(recovered.derived.some(d => d.ids === '⿱山木')).toBe(true)
    }
  })

  test('a structure finds the records related to its character, not those whose text happens to hold it', async () => {
    const { db } = openTestDb()
    const who = { actor: (await createPerson(db)).id, ip: null }
    const drawn = await createEntry(db, fields({ claims: [newClaim('ids', '⿰月⿳丿车一')] }), seen('p.1'), [], who)
    const related = await createEntry(db, fields({ claims: [newClaim('ids', '⿱艹力'), newClaim('relation', '重', { relationship: 'variant' })] }), seen('p.2'), [], who)
    await createEntry(db, fields({ description: '重複の字', claims: [newClaim('ids', '⿰魚遂')] }), { ...seen('p.3'), title: '度量衡重量表' }, [], who)
    for (const variants of [['重'], ['重', '緟']])
      expect((await list(db, { query: '⿳丿车一', variants, order: 'old' }))!.tiles.map(tile => tile.id)).toEqual([drawn, related])
    expect(await searchTotal(db, { query: '⿳丿车一', variants: ['重', '緟'] })).toMatchObject({ n: 2 })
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
