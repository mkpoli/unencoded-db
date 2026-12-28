import { beforeEach, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { newClaim, type Claim } from '$lib/claims'
import { recordCode } from '$lib/code'
import { addSighting, createEntry, mergeEntry, setHidden, type EntryFields, type SightingFields, type StoredImage } from '$lib/server/entries'
import {
  HOMOGRAPH_GROUP_MAX,
  HOMOGRAPH_PAGE,
  HOMOGRAPH_SIGHTINGS,
  HOMOGRAPH_TARGETS,
  encodedEntriesStatement,
  homographClaimsStatement,
  homographEntriesStatement,
  homographRelationsStatement,
  homographSightingsStatement,
  idsEntriesStatement,
  liveRecordsStatement,
  parseHomographCursor,
  type HomographGroup,
} from '$lib/server/homographs'
import { createPerson } from '$lib/server/people'
import { openTestDb } from '$lib/server/testdb'
import { clearUnihanCache, type UnihanUse } from '$lib/server/unihan'
import { load } from './+page.server'

beforeEach(() => clearUnihanCache())

const fields = (claims: Claim[], _script = 'han', _scriptOther: string | null = null): EntryFields => ({
  description: null, radical: null, strokes: null, claims,
})
const seen = (place = 'A dictionary', more: Partial<SightingFields> = {}): SightingFields => ({
  place, url: null, title: null, author: null, publisher: null, report_date: null, container: null, source_kind: null, publication_kind: null,
  volume: null, number: null, vias: [], original_date: null, page: null, contexts: null, style: null, types: null, note: null, quotes: null, closeness: null, ...more,
} as SightingFields)
const picture = (name: string): StoredImage => ({
  image_key: `${name}.webp`, image_type: 'image/webp', image_w: 100, image_h: 100, thumb_key: `${name}-t.webp`, box: null,
})
const homograph = (value: string) => newClaim('relation', value, { relationship: 'homograph' })

async function fixture() {
  const { db, raw } = openTestDb()
  const person = await createPerson(db)
  const who = { actor: person.id, ip: null }
  const staticFile = (async (path: string) => new Response(readFileSync(`static${path}`, 'utf8'))) as unknown as typeof fetch
  const open = async (query = '', fetch = staticFile) => await load({
    fetch,
    url: new URL(`https://example.test/en/homographs${query}`),
    params: { locale: 'en' },
    locals: {},
    platform: { env: { DB: db } },
  } as never) as { groups: HomographGroup[]; next: string | null; glyphs: Record<number, string>; unihan: Record<string, UnihanUse> }
  return { db, raw, who, open }
}

test('groups encoded-character homographs side by side, including encoded records and single-record counterparts', async () => {
  const { db, who, open } = await fixture()
  // Two unencoded records pointing to 厼 (Mulam "father" and Bouyei classifier)
  const mulam = await createEntry(
    db,
    fields([
      newClaim('ids', '⿱ム大'),
      newClaim('reading', 'pɔ²', { doculect: 'Mulam' }),
      newClaim('meaning', 'father'),
      homograph('厼'),
    ], 'other', 'Mulam'),
    seen('Mulam glossary', { title: 'Mulam Dictionary', author: 'Wang', report_date: '1988', page: 'p. 42' }),
    [picture('mulam')],
    who,
  )
  const bouyei = await createEntry(
    db,
    fields([
      newClaim('ids', '⿱ム大'),
      newClaim('reading', 'kaːm³', { doculect: 'za' }),
      newClaim('meaning', 'classifier'),
      homograph('U+53BC'),
    ], 'bouyei'),
    seen('Bouyei primer', { title: 'Bouyei Songs', original_date: '1956', url: 'https://example.test/bouyei' }),
    [picture('bouyei')],
    who,
  )

  // Encoded record for 𠂤 (U+200A4) + a homograph record pointing to it
  const encodedRec = await createEntry(
    db,
    fields([newClaim('encoding', 'U+200A4', { charset: 'unicode' }), newClaim('meaning', 'mound')], 'han'),
    seen('Shuowen'),
    [],
    who,
  )
  const homographRec = await createEntry(
    db,
    fields([newClaim('meaning', 'variant use'), homograph('𠂤')], 'nom'),
    seen('Nom lexicon'),
    [],
    who,
  )

  // Single record homograph of encoded character 乚 (no DB record for 乚)
  const solo = await createEntry(
    db,
    fields([newClaim('reading', 'yat', { doculect: 'yue' }), newClaim('meaning', 'hook'), homograph('乚')], 'han'),
    seen('Cantonese sign'),
    [],
    who,
  )

  // A record that carries the code point of 一 and documents an unrelated use of it
  const sameCode = await createEntry(
    db,
    fields([newClaim('encoding', 'U+4E00', { charset: 'unicode' }), homograph('一')], 'han'),
    seen('Same code point'),
    [],
    who,
  )

  const page = await open()
  expect(page.next).toBeNull()
  expect(page.groups).toHaveLength(4)

  const byChar = new Map(page.groups.map(group => [group.encoded[0]?.char, group]))
  const g4 = byChar.get('一')!
  expect(g4.encoded).toEqual([{ char: '一', codePoint: 'U+4E00', hasRecord: false }])
  expect(g4.records.map(r => r.id)).toEqual([sameCode])

  const g1 = byChar.get('厼')!
  expect(g1.encoded).toEqual([{ char: '厼', codePoint: 'U+53BC', hasRecord: false }])
  expect(g1.records.map(r => r.id)).toEqual([mulam, bouyei])
  expect(g1.records[0]).toMatchObject({
    readings: [{ value: 'pɔ²', doculect: 'Mulam' }],
    doculects: ['Mulam'],
    meanings: ['father'],
    sightingCount: 1,
    sightings: [{ place: 'Mulam glossary', title: 'Mulam Dictionary', author: 'Wang', report_date: '1988', page: 'p. 42', thumb_key: 'mulam-t.webp' }],
  })
  expect(g1.records[1]).toMatchObject({
    readings: [{ value: 'kaːm³', doculect: 'za' }],
    doculects: ['za'],
    meanings: ['classifier'],
    sightings: [{ place: 'Bouyei primer', title: 'Bouyei Songs', original_date: '1956', url: 'https://example.test/bouyei', thumb_key: 'bouyei-t.webp' }],
  })

  const g2 = byChar.get('𠂤')!
  expect(g2.encoded).toEqual([{ char: '𠂤', codePoint: 'U+200A4', hasRecord: true }])
  expect(g2.records.map(r => r.id)).toEqual([encodedRec, homographRec])
  expect(g2.records[0].unicodeCodes).toEqual(['U+200A4'])

  const g3 = byChar.get('乚')!
  expect(g3.encoded).toEqual([{ char: '乚', codePoint: 'U+4E5A', hasRecord: false }])
  expect(g3.records.map(r => r.id)).toEqual([solo])
})

test('describes the encoded character from Unihan when no record stands for it', async () => {
  const { db, who, open } = await fixture()
  const add = (char: string) => createEntry(db, fields([homograph(char)]), seen(char), [], who)
  await add('徉')
  await add('徉')
  await add('𠷯') // Unihan has neither a reading nor a definition
  await add('〇') // outside the ideographs Unihan covers
  await add('𠂤')
  await createEntry(db, fields([newClaim('encoding', 'U+200A4', { charset: 'unicode' })]), seen('Shuowen'), [], who)

  const { unihan } = await open()
  expect(Object.keys(unihan).sort()).toEqual(['〇', '徉', '𠷯'])
  expect(unihan['徉']).toEqual({
    definition: 'wonder, rove, stray; hesitating',
    readings: [
      { value: 'yáng', doculect: 'cmn' }, { value: 'joeng4', doculect: 'yue' },
      { value: 'ヨウ たちもとおる', doculect: 'ja' }, { value: '양', doculect: 'ko' },
    ],
    fields: ['kDefinition', 'kMandarin', 'kCantonese', 'kJapanese', 'kHangul'],
  })
  for (const char of ['𠷯', '〇']) expect(unihan[char]).toEqual({ definition: null, readings: [], fields: [] })

  // A table that cannot be read says nothing about the character.
  clearUnihanCache()
  const failing = (async () => new Response('', { status: 500 })) as unknown as typeof fetch
  expect(Object.keys((await open('', failing)).unihan)).toEqual(['〇'])
})

test('groups record-to-record and IDS homographs, follows merges, and excludes hidden or merged records', async () => {
  const { db, who, open } = await fixture()
  // Transitive record-to-record: a -> b (merged into keeper), c -> a
  const keeper = await createEntry(db, fields([newClaim('ids', '⿰木木'), newClaim('meaning', 'forest')], 'han'), seen('Keeper'), [], who)
  const merged = await createEntry(db, fields([newClaim('ids', '⿰木木')], 'han'), seen('Merged'), [], who)
  await mergeEntry(db, merged, keeper, who, null)
  const a = await createEntry(db, fields([newClaim('ids', '⿰木木'), newClaim('meaning', 'tree'), homograph(recordCode(merged))], 'sawndip'), seen('Sawndip book'), [], who)
  const c = await createEntry(db, fields([newClaim('ids', '⿰木木'), newClaim('meaning', 'wood'), homograph(recordCode(a))], 'nom'), seen('Nom book'), [], who)

  // Hidden target is excluded
  const hiddenTarget = await createEntry(db, fields([newClaim('ids', '⿱山東')], 'han'), seen('Hidden target'), [], who)
  await setHidden(db, { entry: hiddenTarget }, true, who, null)
  await createEntry(db, fields([newClaim('ids', '⿱山東'), homograph(recordCode(hiddenTarget))], 'han'), seen('Points to hidden'), [], who)

  // IDS homograph
  const idsA = await createEntry(db, fields([newClaim('ids', '⿰山東'), newClaim('meaning', 'east hill')], 'han'), seen('Hill'), [], who)
  const idsB = await createEntry(db, fields([newClaim('meaning', 'unrelated'), homograph('⿰山東')], 'bai'), seen('Bai'), [], who)

  // Unmatched IDS homograph (only 1 record -> excluded)
  await createEntry(db, fields([homograph('⿰水火')], 'han'), seen('Lonely IDS'), [], who)

  const page = await open()
  expect(page.groups).toHaveLength(2)
  const idsGroup = page.groups.find(group => group.formIds === '⿰山東')!
  expect(idsGroup.encoded).toEqual([])
  expect(idsGroup.records.map(r => r.id)).toEqual([idsA, idsB])

  const recGroup = page.groups.find(group => group.formIds === '⿰木木')!
  expect(recGroup.encoded).toEqual([])
  expect(recGroup.records.map(r => r.id)).toEqual([keeper, a, c])

  // Hiding one member of a 2-record group removes the group
  await setHidden(db, { entry: idsB }, true, who, null)
  expect((await open()).groups.map(group => group.formIds)).toEqual(['⿰木木'])
})

test('caps displayed sightings per record while preserving total visible sighting count', async () => {
  const { db, who, open } = await fixture()
  const a = await createEntry(db, fields([homograph('厼')], 'han'), seen('S1'), [picture('p1')], who)
  for (let i = 2; i <= HOMOGRAPH_SIGHTINGS + 2; i++) {
    await addSighting(db, a, seen(`S${i}`), [picture(`p${i}`)], who)
  }
  const hiddenId = (await addSighting(db, a, seen('Hidden'), [], who))!
  await setHidden(db, { entry: a, sighting: hiddenId }, true, who, null)

  const [group] = (await open()).groups
  expect(group.records[0].sightingCount).toBe(HOMOGRAPH_SIGHTINGS + 2)
  expect(group.records[0].sightings).toHaveLength(HOMOGRAPH_SIGHTINGS)
  expect(group.records[0].sightings.map(s => s.place)).toEqual(['S1', 'S2', 'S3'])
})

test('paginates cleanly without duplicating multi-record groups and rejects malformed cursors with 404', async () => {
  const { db, who, open } = await fixture()
  const chars = [...'一丁七万丈三上下不与丐丑专且世丘丙业丛东丝丞丢两严丧个中丰串临丸丹为主']
  // Create HOMOGRAPH_PAGE + 3 distinct encoded-character groups, each with 2 records spaced apart
  for (let i = 0; i < HOMOGRAPH_PAGE + 3; i++) {
    await createEntry(db, fields([homograph(chars[i]), newClaim('meaning', `first ${i}`)], 'han'), seen(`A${i}`), [], who)
  }
  for (let i = 0; i < HOMOGRAPH_PAGE + 3; i++) {
    await createEntry(db, fields([homograph(chars[i]), newClaim('meaning', `second ${i}`)], 'nom'), seen(`B${i}`), [], who)
  }

  const first = await open()
  expect(first.groups).toHaveLength(HOMOGRAPH_PAGE)
  expect(first.next).not.toBeNull()

  const second = await open(`?after=${first.next}`)
  expect(second.groups).toHaveLength(3)
  expect(second.next).toBeNull()

  const allChars = [...first.groups, ...second.groups].map(group => group.encoded[0]?.char)
  expect(new Set(allChars).size).toBe(HOMOGRAPH_PAGE + 3)
  expect([...first.groups, ...second.groups].every(group => group.records.length === 2)).toBe(true)

  for (const bad of ['', 'x', '1', '0.1', '1.0', '1.2.3', '-1.2']) {
    await expect(open(`?after=${bad}`)).rejects.toMatchObject({ status: 404 })
  }
  expect(parseHomographCursor('12.34')).toEqual({ entry: 12, id: 34 })
})

test('every SQL statement uses an index with zero TEMP B-TREE and zero unindexed SCAN', async () => {
  const { db, raw } = await fixture()
  const statements = [
    homographRelationsStatement(db),
    liveRecordsStatement(db, [1, 2]),
    encodedEntriesStatement(db, ['U+53BC', 'u+53bc']),
    idsEntriesStatement(db, ['⿰山東']),
    homographEntriesStatement(db, [1, 2]),
    homographClaimsStatement(db, [1, 2]),
    homographSightingsStatement(db, [1, 2]),
  ]

  for (const statement of statements) {
    const { sql, values } = statement as unknown as { sql: string; values: unknown[] }
    const details = (raw.query(`EXPLAIN QUERY PLAN ${sql}`).all(...(values as never[])) as { detail: string }[]).map(row => row.detail)
    const plan = details.join('\n')
    expect(plan).not.toMatch(/TEMP B-TREE/)
    for (const detail of details) {
      expect(detail).not.toMatch(/^SCAN (?!j VIRTUAL|json_each VIRTUAL|n$|c$|.*USING)/)
    }
    expect(plan).toMatch(/claims_homograph|claims_by_value|claims_by_entry|entries_merged|sightings_visible_export|PRIMARY KEY/)
  }
})

test('the relation list needs claims_homograph', async () => {
  const { db, raw } = await fixture()
  const { sql, values } = homographRelationsStatement(db) as unknown as { sql: string; values: unknown[] }
  raw.exec('DROP INDEX claims_homograph')
  expect(() => raw.query(`EXPLAIN QUERY PLAN ${sql}`).all(...(values as never[]))).toThrow(/no such index: claims_homograph/)
})

test('lists the members beyond the cap by id', async () => {
  const { db, who, open } = await fixture()
  const ids: number[] = []
  for (let i = 0; i < 14; i++) ids.push(await createEntry(db, fields([homograph('厼')]), seen(`M${i}`), [], who))
  const { groups: [group] } = await open()
  expect(group.records.map(r => r.id)).toEqual(ids.slice(0, HOMOGRAPH_GROUP_MAX))
  expect(group.rest).toEqual(ids.slice(HOMOGRAPH_GROUP_MAX))
})

test('keeps every encoded character a record is a homograph of', async () => {
  const { db, who, open } = await fixture()
  const id = await createEntry(db, fields([homograph('一'), homograph('丁')]), seen(), [], who)
  const { groups, unihan } = await open()
  expect(groups).toHaveLength(1)
  expect(groups[0].records.map(r => r.id)).toEqual([id])
  expect(groups[0].encoded.map(item => item.char).sort()).toEqual(['一', '丁'])
  expect(Object.keys(unihan).sort()).toEqual(['一', '丁'])
})

test('a group is whole and listed once however many relations lie between its members', async () => {
  const { db, who, open } = await fixture()
  const add = (...claims: Claim[]) => createEntry(db, fields(claims), seen(), [], who)
  // c and a are homographs of 一, a only through b, which carries the code point.
  const c = await add(homograph('一'))
  const b = await add(newClaim('encoding', 'U+4E00', { charset: 'unicode' }))
  // A chain of 70 records, each naming the one before.
  const chain = [await add(newClaim('meaning', 'start'))]
  for (let i = 1; i < 70; i++) chain.push(await add(homograph(recordCode(chain[i - 1]))))
  // 70 single homographs of different characters, the oldest of which is named again last.
  const chars = Array.from({ length: 70 }, (_, i) => String.fromCodePoint(0x5000 + i))
  const singles: number[] = []
  for (const char of chars) singles.push(await add(homograph(char)))
  const again = await add(homograph(chars[0]))
  const a = await add(homograph(recordCode(b)))

  const groups: HomographGroup[] = []
  let next: string | null = null
  do {
    const page = await open(next ? `?after=${next}` : '')
    groups.push(...page.groups)
    next = page.next
  } while (next)
  const members = groups.map(group => [...group.records.map(r => r.id), ...group.rest])
  expect(members).toHaveLength(72)
  expect(members).toContainEqual([c, b, a])
  expect(members).toContainEqual(chain)
  expect(members).toContainEqual([singles[0], again])
  expect(new Set(members.flat()).size).toBe(members.flat().length)
}, 30000)

test('hidden records count toward the relation limit', async () => {
  const { db, who } = await fixture()
  await createEntry(db, fields([homograph('厼')]), seen(), [], who)
  const hidden = await createEntry(db, fields([homograph('厼')]), seen(), [], who)
  await setHidden(db, { entry: hidden }, true, who, null)
  expect((await homographRelationsStatement(db, 1).all()).results).toEqual([])
  expect((await homographRelationsStatement(db, 2).all()).results).toHaveLength(1)
})

test('a code point in either case, or a sequence with a variation selector, names the same character', async () => {
  const { db, who, open } = await fixture()
  const add = (...claims: Claim[]) => createEntry(db, fields(claims), seen(), [], who)
  const encoded = await add(newClaim('encoding', 'U+53bc', { charset: 'unicode' }))
  const named = await add(newClaim('ids', '⿱ム大'), homograph('厼'))
  const coded = await add(newClaim('ids', '⿱厶大'), homograph(recordCode(encoded)))
  const variant = await add(newClaim('ids', '邊\u{E0100}'))
  const literal = await add(newClaim('ids', '⿰亻邊'), homograph('邊\u{E0100}'))
  const spelled = await add(newClaim('ids', '⿰口邊'), homograph('U+908A U+E0100'))
  const { groups } = await open()
  expect(groups.map(group => group.records.map(record => record.id))).toEqual([[variant, literal, spelled], [encoded, named, coded]])
})

test('a description many records share is read only so far', async () => {
  const { db, who, open } = await fixture()
  for (let index = 0; index < HOMOGRAPH_TARGETS + 5; index++) await createEntry(db, fields([newClaim('ids', '⿰山東')]), seen(), [], who)
  await createEntry(db, fields([newClaim('ids', '⿱山東'), homograph('⿰山東')]), seen(), [], who)
  const { groups: [group] } = await open()
  expect(group.records.length + group.rest.length).toBe(HOMOGRAPH_TARGETS + 1)
})
