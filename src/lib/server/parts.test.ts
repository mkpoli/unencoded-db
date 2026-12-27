import { describe, expect, test } from 'bun:test'
import { newClaim, readClaims, type Claim } from '$lib/claims'
import { analyze, composeValue, HYBRID_TAG, inferPartScript, parseComposition, partKey, partRoleRowsOf, partRoleTones, partScriptsOf, seriesPartners, roleTone } from '$lib/composition'
import { implicationClosure } from '$lib/tags'
import { createEntry, editEntry, mergeEntry, setHidden, type EntryFields, type SightingFields } from './entries'
import { createTag, deleteTag, tagList } from './tags'
import { listParts, parsePartCursor, partCountsByKeysStatement, partCountsStatement, partEntries, partEntriesStatement, partFunctionCountsStatement, partFunctionSuggestionsStatement, partSuggestions, partSummary, radicalRecordCountStatement, relatedPartsStatement } from './parts'
import { openTestDb } from './testdb'
import { load as partPageLoad } from '../../routes/[locale]/part/[part]/+page.server'
import { load as partsRedirectLoad } from '../../routes/[locale]/parts/+page.server'
import { load as radicalsPageLoad } from '../../routes/[locale]/radicals/+page.server'
import { GET as functionsApi } from '../../routes/api/parts/functions/+server'

const who = { actor: 'p1', ip: null }
const fields = (claims: Claim[] = []): EntryFields => ({ description: null, radical: null, strokes: null, claims })
const seen = (): SightingFields => ({ place: 'A lexicon', url: null, title: null, author: null, publisher: null, report_date: null, container: null, source_kind: null, publication_kind: null, volume: null, number: null, vias: [], closeness: null, original_date: null, page: null, contexts: null, style: null, types: null, quotes: null, note: null })

function open() {
  const opened = openTestDb()
  opened.raw.exec("INSERT INTO people(id, name, created_at) VALUES('p1', 'collector', '2026-11-28')")
  return opened
}

describe('part functions', () => {
  test('parseComposition, analyze, and readClaims round-trip functions and omit them when empty', () => {
    const raw = composeValue('⿰亻汝', ['⺅', '汝'], ['semantic', 'phonetic'], null, ['提示白讀或訓讀（福州方言字）', ''])
    const parsed = parseComposition(raw)
    expect(parsed).toEqual({
      ids: '⿰亻汝',
      parts: ['⺅', '汝'],
      roles: ['semantic', 'phonetic'],
      functions: ['提示白讀或訓讀（福州方言字）', ''],
      formation: null,
    })
    const analysis = analyze('⿰亻汝', parsed)
    expect(analysis?.tagged).toBe(true)
    expect(analysis?.formation).toBe('phonoSemantic')
    expect(analysis?.parts).toEqual([
      { part: '⺅', role: 'semantic', func: '提示白讀或訓讀（福州方言字）' },
      { part: '汝', role: 'phonetic', func: '' },
    ])
    // Radical equivalent `⺅` normalizes to `亻` in indexed rows.
    expect(partKey('⺅')).toBe('亻')
    expect(partRoleRowsOf('⿰亻汝', parsed)).toEqual([
      { part: '亻', role: 'semantic', func: '提示白讀或訓讀（福州方言字）' },
      { part: '汝', role: 'phonetic', func: '' },
    ])

    // A merged phonetic component is indexed under the head of its series; other roles keep their own key.
    expect(partRoleRowsOf('⿰魚𪟽', parseComposition(composeValue('⿰魚𪟽', ['魚', '𪟽'], ['semantic', 'phonetic'], null)))).toEqual([
      { part: '魚', role: 'semantic', func: '' },
      { part: '𠤕', role: 'phonetic', func: '' },
    ])
    expect(partRoleRowsOf('⿰𪟽魚', parseComposition(composeValue('⿰𪟽魚', ['𪟽', '魚'], ['semantic', 'phonetic'], null)))[0].part).toBe('𪟽')
    expect(seriesPartners('𠤕')).toEqual(['𪟽'])
    expect(seriesPartners('𪟽')).toEqual(['𠤕'])
    expect(seriesPartners('羅')).toEqual(['𪜀', '𱺵'])
    expect(seriesPartners('𱺵')).toEqual(['羅', '𪜀'])
    expect(partRoleRowsOf('⿱罒𪜀', parseComposition(composeValue('⿱罒𪜀', ['罒', '𪜀'], ['semantic', 'phonetic'], null)))[1].part).toBe('羅')

    // Without functions, `readClaims` omits the `functions` property.
    const form = new FormData()
    form.set('ids', '⿰亻汝')
    form.set('composition', composeValue('⿰亻汝', ['亻', '汝'], ['semantic', 'phonetic'], null))
    const read = readClaims(form, [])
    expect(read.error).toBeNull()
    expect(read.claims.find(c => c.kind === 'composition')?.data).toEqual({
      parts: ['亻', '汝'],
      roles: ['semantic', 'phonetic'],
      formation: null,
    })

    // Role tones align to top-level IDS parts (including compound parts, reordered lists, and custom roles).
    expect(roleTone('semantic')).toBe('semantic')
    expect(roleTone('借形')).toBe('custom')
    expect(roleTone('')).toBeNull()
    expect(partRoleTones('⿰亻汝', analysis)).toEqual(['semantic', 'phonetic'])
    expect(partRoleTones('⿰氵⿱艹男', analyze('⿰氵⿱艹男', {
      ids: '⿰氵⿱艹男',
      parts: ['⿱艹男', '氵'],
      roles: ['phonetic', 'semantic'],
      formation: null,
    }))).toEqual(['semantic', 'phonetic'])
    // Duplicated parts in a reordered list consume each entry once without reusing the first role.
    expect(partRoleTones('⿰木木', analyze('⿰木木', {
      ids: '⿰木木',
      parts: ['extra', '木', '木'],
      roles: ['', 'semantic', 'phonetic'],
      formation: null,
    }))).toEqual(['semantic', 'phonetic'])
    expect(partRoleTones('⿰亻汝', analyze('⿰亻汝', null))).toBeNull()
  })

  test('create, edit, hide, and merge keep entry_part_roles, part_function_counts, and part_counts in sync', async () => {
    const { db } = open()
    const id1 = await createEntry(db, fields([
      newClaim('ids', '⿰亻汝'),
      newClaim('composition', '⿰亻汝', {
        parts: ['⺅', '汝'],
        roles: ['semantic', 'phonetic'],
        functions: ['提示白讀或訓讀（福州方言字）', ''],
        formation: null,
      }),
    ]), seen(), [], who)
    const id2 = await createEntry(db, fields([
      newClaim('ids', '⿰亻米'),
      newClaim('composition', '⿰亻米', {
        parts: ['亻', '米'],
        roles: ['semantic', 'phonetic'],
        functions: ['度量衡「倍」字省略', ''],
        formation: null,
      }),
    ]), seen(), [], who)
    const id3 = await createEntry(db, fields([
      newClaim('ids', '⿰亻夷'),
      newClaim('composition', '⿰亻夷', {
        parts: ['亻', '夷'],
        roles: ['semantic', 'phonetic'],
        functions: ['表示民族名', ''],
        formation: null,
      }),
    ]), seen(), [], who)
    const id4 = await createEntry(db, fields([
      newClaim('ids', '⿰亻未'),
      newClaim('composition', '⿰亻未', {
        parts: ['亻', '未'],
        roles: ['semantic', 'phonetic'],
        formation: null,
      }),
    ]), seen(), [], who)

    expect(await partSummary(db, '亻')).toEqual({
      total: 4,
      slices: [
        { func: 'semantic', n: 1 },
        { func: '度量衡「倍」字省略', n: 1 },
        { func: '提示白讀或訓讀（福州方言字）', n: 1 },
        { func: '表示民族名', n: 1 },
      ],
    })

    // Suggestions exclude standard roles and unlabeled rows, returning reusable custom function labels.
    expect(await partSuggestions(db, '⺅')).toEqual({
      part: '亻',
      functions: [
        { func: '度量衡「倍」字省略', n: 1 },
        { func: '提示白讀或訓讀（福州方言字）', n: 1 },
        { func: '表示民族名', n: 1 },
      ],
    })

    // Filter by specific function and by role bucket (`semantic`).
    expect((await partEntries(db, '亻', { func: '表示民族名' })).entries.map(item => item.tile.id)).toEqual([id3])
    expect((await partEntries(db, '亻', { func: 'semantic' })).entries.map(item => item.tile.id)).toEqual([id4])
    const page1 = await partEntries(db, '亻', { limit: 2 })
    expect(page1.entries.map(item => item.tile.id)).toEqual([id4, id3])
    expect(page1.more).toBe(String(id3))
    const page2 = await partEntries(db, '亻', { after: parsePartCursor(page1.more!), limit: 2 })
    expect(page2.entries.map(item => item.tile.id)).toEqual([id2, id1])
    expect(page2.more).toBeNull()

    // A single record tagging the same part twice with different roles/functions never loses rows across pages.
    const dupId = await createEntry(db, fields([
      newClaim('ids', '⿰木木'),
      newClaim('composition', '⿰木木', {
        parts: ['木', '木'],
        roles: ['semantic', 'phonetic'],
        functions: ['表植物', ''],
        formation: null,
      }),
    ]), seen(), [], who)
    const firstHalf = await partEntries(db, '木', { limit: 1 })
    expect(firstHalf.entries).toHaveLength(1)
    expect(firstHalf.more).not.toBeNull()
    const secondHalf = await partEntries(db, '木', { after: parsePartCursor(firstHalf.more!), limit: 1 })
    expect(secondHalf.entries).toHaveLength(1)
    expect(secondHalf.more).toBeNull()
    expect([...firstHalf.entries, ...secondHalf.entries].map(item => [item.tile.id, item.role, item.func])).toEqual([
      [dupId, 'semantic', '表植物'],
      [dupId, 'phonetic', ''],
    ])

    // Editing updates counts cleanly.
    await editEntry(db, id4, 1, fields([
      newClaim('ids', '⿰亻未'),
      newClaim('composition', '⿰亻未', {
        parts: ['亻', '未'],
        roles: ['semantic', 'phonetic'],
        functions: ['提示白讀或訓讀（福州方言字）', ''],
        formation: null,
      }),
    ]), who, null)
    expect(await partSummary(db, '亻')).toEqual({
      total: 4,
      slices: [
        { func: '提示白讀或訓讀（福州方言字）', n: 2 },
        { func: '度量衡「倍」字省略', n: 1 },
        { func: '表示民族名', n: 1 },
      ],
    })

    // Hiding removes an entry from counts; unhiding restores it.
    await setHidden(db, { entry: id2 }, true, who, null)
    expect((await partSummary(db, '亻')).total).toBe(3)
    expect((await partSummary(db, '亻')).slices.some(s => s.func === '度量衡「倍」字省略')).toBe(false)
    await setHidden(db, { entry: id2 }, false, who, null)
    expect((await partSummary(db, '亻')).total).toBe(4)

    // Merging removes the merged record from counts.
    await mergeEntry(db, id3, id1, who, null)
    expect((await partSummary(db, '亻')).total).toBe(3)
    expect((await partSummary(db, '亻')).slices.some(s => s.func === '表示民族名')).toBe(false)

    // `/parts` directory lists components ordered by count DESC.
    const parts = await listParts(db)
    expect(parts[0]).toEqual({ part: '亻', n: 3 })
  })

  test('routes redirect non-canonical parts, validate params, and serve suggestions API', async () => {
    const { db } = open()
    await createEntry(db, fields([
      newClaim('ids', '⿰亻米'),
      newClaim('composition', '⿰亻米', {
        parts: ['亻', '米'],
        roles: ['semantic', 'phonetic'],
        functions: ['度量衡「倍」字省略', ''],
        formation: null,
      }),
    ]), seen(), [], who)
    await createEntry(db, {
      ...fields([
        newClaim('ids', '⿱人田'),
        newClaim('composition', '⿱人田', {
          parts: ['人', '田'],
          roles: ['semantic', 'phonetic'],
          formation: null,
        }),
      ]),
      radical: '人',
    }, seen(), [], who)

    const makeEvent = (part: string, query = '') => ({
      params: { locale: 'zh-Hant', part },
      url: new URL(`https://example.test/zh-Hant/part/${encodeURIComponent(part)}${query}`),
      locals: { glyphStyle: 'sans' },
      platform: { env: { DB: db } },
    }) as any

    // Non-canonical `⺅` redirects 301 to `亻`.
    await expect(partPageLoad(makeEvent('⺅'))).rejects.toMatchObject({ status: 301, location: `/zh-Hant/part/${encodeURIComponent('亻')}` })
    // Invalid part or query params reject with 404.
    await expect(partPageLoad(makeEvent('⿰'))).rejects.toMatchObject({ status: 404 })
    await expect(partPageLoad(makeEvent('亻', '?after=bad'))).rejects.toMatchObject({ status: 404 })
    await expect(partPageLoad(makeEvent('亻', '?func=a&unlabeled=1'))).rejects.toMatchObject({ status: 404 })

    const loaded = await partPageLoad(makeEvent('亻')) as any
    expect(loaded.part).toBe('亻')
    expect(loaded.total).toBe(1)
    expect(loaded.entries).toHaveLength(1)
    expect(loaded.radical).toEqual({ path: '人', records: 2 })
    expect(loaded.related).toEqual([{ part: '人', n: 1 }])

    // `/parts` redirects permanently to the unified `/radicals` page, which carries both radicals and annotated parts.
    expect(() => partsRedirectLoad({ params: { locale: 'zh-Hant' } } as any)).toThrow(expect.objectContaining({ status: 301, location: '/zh-Hant/radicals' }))

    const unified = await radicalsPageLoad({ platform: { env: { DB: db } } } as any) as any
    expect(unified.groups.some((g: any) => g.radicals.some((r: any) => r.radical === '人'))).toBe(true)
    expect(unified.parts).toContainEqual({ part: '亻', n: 1 })
    expect(unified.parts).toContainEqual({ part: '人', n: 1 })
    expect(unified.radicalParts['人']).toEqual({ part: '人', n: 1 })
    expect(unified.variantsByRadical['人']).toEqual([{ part: '亻', n: 1 }])

    const res = await functionsApi({ url: new URL('https://example.test/api/parts/functions?part=%E2%BA%85'), platform: { env: { DB: db } } } as any)
    expect(await res.json()).toEqual({ part: '亻', functions: [{ func: '度量衡「倍」字省略', n: 1 }] })
  })

  test('every part query uses an index with no temp B-tree, and dropping the guarded index breaks the plan', () => {
    const { db, raw } = open()
    const explain = (stmt: unknown) => {
      const { sql, values } = stmt as { sql: string; values: unknown[] }
      return (raw.query(`EXPLAIN QUERY PLAN ${sql}`).all(...(values as never[])) as { detail: string }[])
        .map(row => row.detail)
        .join('\n')
    }

    const statements = [
      partCountsStatement(db),
      partCountsByKeysStatement(db, ['人', '亻', '口']),
      partFunctionCountsStatement(db, '亻'),
      partFunctionSuggestionsStatement(db, '亻'),
      radicalRecordCountStatement(db, '人'),
      relatedPartsStatement(db, ['人', '亻']),
      partEntriesStatement(db, '亻', null, null),
      partEntriesStatement(db, '亻', null, { id: 100, role: 'semantic', func: '表示民族名' }),
      partEntriesStatement(db, '亻', '度量衡「倍」字省略', null),
      partEntriesStatement(db, '亻', '度量衡「倍」字省略', { id: 100, role: 'semantic', func: '度量衡「倍」字省略' }),
      partEntriesStatement(db, '亻', '', { id: 100, role: '', func: '' }),
    ]
    for (const stmt of statements) {
      const plan = explain(stmt)
      expect(plan).not.toContain('USE TEMP B-TREE')
      expect(plan).toMatch(/USING (COVERING )?INDEX|PRIMARY KEY/)
    }

    // Prove the plan test actually detects a missing index on `part_function_counts`.
    const missing = open()
    missing.raw.exec('DROP INDEX part_function_counts_by_part_n')
    const { sql, values } = partFunctionCountsStatement(missing.db, '亻') as unknown as { sql: string; values: unknown[] }
    const degraded = (missing.raw.query(`EXPLAIN QUERY PLAN ${sql}`).all(...(values as never[])) as { detail: string }[])
      .map(row => row.detail)
      .join('\n')
    expect(degraded).toContain('USE TEMP B-TREE FOR ORDER BY')
  })

  test('component sub-script annotations auto-file under the script and 混種字 without polluting part_function_counts', async () => {
    const { db, raw } = open()
    await createTag(db, await tagList(db), { name: '蘇州碼子', type: 'script' }, who)

    // Round-trip composeValue / parseComposition / analyze / partRoleRowsOf / partScriptsOf / readClaims.
    const compJson = composeValue('⿸十〦', ['十', '〦'], ['semantic', ''], null, ['', ''], ['', '蘇州碼子'])
    const parsed = parseComposition(compJson)
    expect(parsed?.scripts).toEqual(['', '蘇州碼子'])
    expect(partScriptsOf('⿸十〦', parsed)).toEqual(['蘇州碼子'])
    expect(partRoleRowsOf('⿸十〦', parsed)).toEqual([
      { part: '十', role: 'semantic', func: '' },
      { part: '〦', role: '', func: '', script: '蘇州碼子' },
    ])

    const form = new FormData()
    form.append('ids', '⿸十〦')
    form.set('composition', compJson)
    const claimsFromForm = readClaims(form, []).claims
    expect(claimsFromForm.find(c => c.kind === 'composition')?.data).toEqual({
      parts: ['十', '〦'],
      roles: ['semantic', ''],
      scripts: ['', '蘇州碼子'],
      formation: null,
    })

    // Create record with only `han` tag + component `script: 蘇州碼子`.
    const id = await createEntry(db, fields([
      newClaim('ids', '⿸十〦'),
      newClaim('tag', 'han'),
      newClaim('composition', '⿸十〦', { parts: ['十', '〦'], roles: ['semantic', ''], scripts: ['', '蘇州碼子'], formation: null }),
    ]), seen(), [], who)

    const tagsOf = (entryId: number) =>
      (raw.query("SELECT tag FROM entry_tags WHERE entry_id = ? AND (tag LIKE 't:%' OR tag LIKE 'cs:%') ORDER BY tag").all(entryId) as { tag: string }[]).map(r => r.tag)
    const countOf = (key: string) =>
      (raw.query('SELECT n FROM tag_counts WHERE tag = ?').get(key) as { n: number } | null)?.n ?? 0

    // Component script files under `cs:蘇州碼子` + `t:混種字`, keeping `t:蘇州碼子` pure for primary script.
    expect(tagsOf(id)).toEqual(['cs:蘇州碼子', 't:han', `t:${HYBRID_TAG}`])
    expect(countOf(`t:${HYBRID_TAG}`)).toBe(1)
    expect(countOf('cs:蘇州碼子')).toBe(1)
    expect(countOf('t:蘇州碼子')).toBe(0)

    // Script-only component (`role: '', func: ''`) must NOT pollute part_function_counts with func=''.
    expect(raw.query("SELECT * FROM part_function_counts WHERE func = ''").all()).toEqual([])
    expect(raw.query("SELECT n FROM part_counts WHERE part = '〦'").get()).toEqual({ n: 1 })

    // A tag referenced by a component script cannot be deleted while in use.
    const delRefused = await deleteTag(db, await tagList(db, true), { name: '蘇州碼子' }, who)
    expect(delRefused).toEqual({ ok: false, code: 'used' })

    // No false positive: Katakana-shaped Han component without script annotation is NOT filed under cs:kana or 混種字.
    const plainId = await createEntry(db, fields([
      newClaim('ids', '⿰木ト'),
      newClaim('tag', 'han'),
      newClaim('composition', '⿰木ト', { parts: ['木', 'ト'], roles: ['semantic', 'phonetic'], formation: null }),
    ]), seen(), [], who)
    expect(tagsOf(plainId)).toEqual(['t:han'])

    // No false positive: component script matching the record's sole script does NOT fire 混種字.
    const sameScriptId = await createEntry(db, fields([
      newClaim('ids', '⿰木日'),
      newClaim('tag', 'han'),
      newClaim('composition', '⿰木日', { parts: ['木', '日'], roles: ['semantic', 'phonetic'], scripts: ['', 'han'], formation: null }),
    ]), seen(), [], who)
    expect(tagsOf(sameScriptId)).toEqual(['cs:han', 't:han'])

    // No region implication leak: a `nom` component on a `han` record does NOT file it under `t:越南` or `t:nom`.
    const nomPartId = await createEntry(db, fields([
      newClaim('ids', '⿰木𡨸'),
      newClaim('tag', 'han'),
      newClaim('composition', '⿰木𡨸', { parts: ['木', '𡨸'], roles: ['semantic', 'phonetic'], scripts: ['', 'nom'], formation: null }),
    ]), seen(), [], who)
    expect(tagsOf(nomPartId)).toEqual(['cs:nom', 't:han', `t:${HYBRID_TAG}`])

    // No false negative: Kanji-styled component explicitly marked `script: kana` IS filed under cs:kana and 混種字.
    const kanjiKanaId = await createEntry(db, fields([
      newClaim('ids', '⿰舟力'),
      newClaim('tag', 'han'),
      newClaim('composition', '⿰舟力', { parts: ['舟', '力'], roles: ['semantic', 'phonetic'], scripts: ['', 'kana'], formation: null }),
    ]), seen(), [], who)
    expect(tagsOf(kanjiKanaId)).toEqual(['cs:kana', 't:han', `t:${HYBRID_TAG}`])
    expect(countOf(`t:${HYBRID_TAG}`)).toBe(3)

    // Clearing the component script removes cs:蘇州碼子 and decrements 混種字.
    await editEntry(db, id, 1, fields([
      newClaim('ids', '⿸十〦'),
      newClaim('tag', 'han'),
      newClaim('composition', '⿸十〦', { parts: ['十', '〦'], roles: ['semantic', 'symbol'], formation: null }),
    ]), who, null)
    expect(tagsOf(id)).toEqual(['t:han'])
    expect(countOf('cs:蘇州碼子')).toBe(0)
    expect(countOf(`t:${HYBRID_TAG}`)).toBe(2)

    // Client-side implicationClosure expands component-derived extra tags + downstream implications.
    const closure = implicationClosure(
      ['han'],
      [
        { name: 'han', implies: [] },
        { name: 'nom', implies: ['越南'] },
        { name: '越南', implies: [] },
        { name: HYBRID_TAG, implies: [] },
      ],
      [{ name: 'nom', via: '𡨸' }, { name: HYBRID_TAG, via: 'nom' }],
    )
    expect(closure.direct).toEqual(['han'])
    // inferPartScript pre-fills common embedded scripts for editor review.
    expect(inferPartScript('〦')).toBe('蘇州碼子')
    expect(inferPartScript('〸')).toBe('蘇州碼子')
    expect(inferPartScript('カ')).toBe('kana')
    expect(inferPartScript('ま')).toBe('kana')
    expect(inferPartScript('ㄅ')).toBe('bopomofo')
    expect(inferPartScript('木')).toBe('')
  })
})
