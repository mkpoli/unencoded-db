import { expect, test } from 'bun:test'
import { addSighting, createEntry, getEntryRow, openReports, putBackEntry, removeEntry } from './entries'
import { createPerson, joinPerson, type Person } from './people'
import { lacksSource, restore } from './restore'
import { openTestDb } from './testdb'
import { forgetRefusals, heed, openWarning, recordRefusal, warn, warningsPage } from './warning'

async function world() {
  const { db, raw } = openTestDb()
  const maker = await createPerson(db), moderator = await createPerson(db)
  const entry = (...all: string[]) => createEntry(db, { description: null, radical: null, strokes: null, glyph: null, claims: all.map(ids => ({ key: ids, kind: 'ids', value: ids, data: null, sightings: [], under: [] })) } as never,
    { place: 'A book', url: 'https://example.test/book', vias: [] } as never, [], { actor: maker.id, ip: null })
  const retire = async (id: number, reason: 'none' | 'meaningless' = 'none', by = moderator.id) => {
    const { rev } = (await db.prepare('SELECT rev FROM entries WHERE id = ?').bind(id).first<{ rev: number }>())!
    expect(await removeEntry(db, id, rev, { actor: by, ip: null }, reason, null)).toBe('done')
  }
  return { db, raw, maker, moderator, entry, retire }
}

test('three characters refused for want of a source bring one warning; the same one again counts once', async () => {
  const { db, maker } = await world()
  for (const ids of ['⿰一一', '⿰一一', '⿰一二']) await recordRefusal(db, maker, [ids])
  expect(await openWarning(db, maker)).toBeNull()
  await recordRefusal(db, maker, ['⿰一三'])
  const open = (await openWarning(db, maker))!
  expect(open.records.map(record => record.ids).sort()).toEqual(['⿰一一', '⿰一二', '⿰一三'].sort())
  await recordRefusal(db, maker, ['⿰一人'])
  expect((await warningsPage(db)).warnings).toHaveLength(1)
})

test('a named character saved with its source passes and clears the warning', async () => {
  const { db, maker } = await world()
  for (const ids of ['⿰一一', '⿰一二', '⿰一三']) await recordRefusal(db, maker, [ids])
  expect(await heed(db, maker, null, [['⿰人人']])).not.toBeNull()
  expect(await heed(db, maker, null, [['⿰一二']])).toBeNull()
  await forgetRefusals(db, maker, [['⿰人人', '⿰一二']])
  expect(await openWarning(db, maker)).toBeNull()
  expect((await warningsPage(db)).warnings[0].cleared_at).toBeTruthy()
  await recordRefusal(db, maker, ['⿰人人'])
  expect((await openWarning(db, maker))!.records).toHaveLength(3)
})

test('a warning is confirmed once, by its own number, and what it named does not count again', async () => {
  const { db, maker } = await world()
  for (const ids of ['⿰一一', '⿰一二', '⿰一三']) await recordRefusal(db, maker, [ids])
  const open = (await openWarning(db, maker))!
  expect(await heed(db, maker, '999')).toMatchObject({ id: open.id })
  expect(await heed(db, maker, String(open.id))).toBeNull()
  expect(await openWarning(db, maker)).toBeNull()
  await new Promise(done => setTimeout(done, 5))
  await recordRefusal(db, maker, ['⿰人一'])
  expect(await openWarning(db, maker)).toBeNull()
})

test('records others retired for want of a source count while they stay retired', async () => {
  const { db, maker, entry, retire, moderator } = await world()
  const ids = [await entry('⿰一一'), await entry('⿰一二'), await entry('⿰一三'), await entry('⿰一人'), await entry('⿰一大')]
  await retire(ids[0]); await retire(ids[1])
  await retire(ids[2], 'meaningless')
  await retire(ids[3], 'none', maker.id)
  expect(await openWarning(db, maker)).toBeNull()
  await retire(ids[4])
  expect((await openWarning(db, maker))!.records.map(record => record.id!).sort((a, b) => a - b)).toEqual([ids[0], ids[1], ids[4]])
  expect(await putBackEntry(db, ids[1], { actor: moderator.id, ip: null })).toBe('done')
  expect(await openWarning(db, maker)).toBeNull()
})

test('what is older than the days that count brings no warning', async () => {
  const { db, raw, maker } = await world()
  await recordRefusal(db, maker, ['⿰一一']); await recordRefusal(db, maker, ['⿰一二'])
  raw.run("UPDATE refusals SET at = '2020-01-01T00:00:00.000Z'")
  await recordRefusal(db, maker, ['⿰一三'])
  expect(await openWarning(db, maker)).toBeNull()
})

test('a warning by hand stands until confirmed and follows the person who joins another', async () => {
  const { db, maker, moderator, entry } = await world()
  const id = await entry('⿰一一'), other = await createPerson(db)
  await warn(db, maker.id, moderator, 'Please name the book.', [id])
  expect(await openWarning(db, maker)).toMatchObject({ note: 'Please name the book.', records: [{ id }] })
  expect(await joinPerson(db, maker.id, other.id, {} as never)).toBeFalsy()
  expect(await openWarning(db, other)).toMatchObject({ records: [{ id }] })
  expect((await warningsPage(db, { person: other.id })).warnings[0]).toMatchObject({ by_name: moderator.name, confirmed_at: null })
})

test('one character retired and then refused counts once', async () => {
  const { db, maker, entry, retire } = await world()
  await retire(await entry('⿰一一'))
  for (const ids of ['⿰一一', '⿰一二']) await recordRefusal(db, maker, [ids])
  expect(await openWarning(db, maker)).toBeNull()
  await recordRefusal(db, maker, ['⿰一三'])
  expect((await openWarning(db, maker))!.records).toHaveLength(3)
})

test('trying the named characters again before confirming brings no second warning', async () => {
  const { db, maker } = await world()
  for (const ids of ['⿰一一', '⿰一二', '⿰一三', '⿰一一', '⿰一二', '⿰一三']) await recordRefusal(db, maker, [ids])
  expect(await heed(db, maker, String((await openWarning(db, maker))!.id))).toBeNull()
  await new Promise(done => setTimeout(done, 5))
  await recordRefusal(db, maker, ['⿰人一'])
  expect(await openWarning(db, maker)).toBeNull()
})

test('a retired character recorded anew with its source passes and settles', async () => {
  const { db, maker, entry, retire } = await world()
  for (const ids of ['⿰一一', '⿰一二', '⿰一三']) await retire(await entry(ids))
  expect(await openWarning(db, maker)).not.toBeNull()
  expect(await heed(db, maker, null, [['⿰一二']])).toBeNull()
  await entry('⿰一二')
  expect(await openWarning(db, maker)).toBeNull()
})

test('a settled warning does not hide one a moderator sent after it', async () => {
  const { db, maker, moderator, entry, retire } = await world()
  const ids = [await entry('⿰一一'), await entry('⿰一二'), await entry('⿰一三')]
  for (const id of ids) await retire(id)
  await warn(db, maker.id, moderator, 'By hand', [ids[0]])
  expect(await putBackEntry(db, ids[1], { actor: moderator.id, ip: null })).toBe('done')
  expect(await openWarning(db, maker)).toMatchObject({ note: 'By hand' })
})

test('two records of one character settle as one', async () => {
  const { db, maker, moderator, entry, retire } = await world()
  const ids = [await entry('⿰一一'), await entry('⿰一一'), await entry('⿰一二'), await entry('⿰一三')]
  for (const id of ids) await retire(id)
  expect(await openWarning(db, maker)).not.toBeNull()
  await putBackEntry(db, ids[2], { actor: moderator.id, ip: null })
  expect(await openWarning(db, maker)).toBeNull()
})

test('a warning left unanswered for longer than its days stays', async () => {
  const { db, maker } = await world()
  for (const ids of ['⿰一一', '⿰一二', '⿰一三']) await recordRefusal(db, maker, [ids])
  await db.prepare('UPDATE refusals SET at = ?').bind(new Date(Date.now() - 8 * 86_400_000).toISOString()).run()
  await recordRefusal(db, maker, ['⿰人一'])
  expect((await openWarning(db, maker))!.records).toHaveLength(3)
})

test('confirming one warning shows the next', async () => {
  const { db, maker, moderator, entry } = await world()
  for (const ids of ['⿰一一', '⿰一二', '⿰一三']) await recordRefusal(db, maker, [ids])
  await warn(db, maker.id, moderator, 'By hand', [await entry('⿰人人')])
  const first = (await openWarning(db, maker))!
  expect(first).toMatchObject({ note: 'By hand' })
  const next = await heed(db, maker, String(first.id))
  expect(next!.records).toHaveLength(3)
  expect(await heed(db, maker, String(next!.id))).toBeNull()
})

test('a source added to a retired number clears it, and brings the number back or proposes to', async () => {
  const { db, maker, moderator, entry, retire } = await world()
  const ids = [await entry('⿰一一'), await entry('⿰一二'), await entry('⿰一三')]
  for (const id of ids) await retire(id)
  const source = { place: 'B', url: 'https://example.test/b', vias: [] } as never
  const add = async (id: number, person: Person) => {
    const row = (await getEntryRow(db, id))!
    expect(await lacksSource(db, row)).toBeTruthy()
    await new Promise(done => setTimeout(done, 5))
    expect(await addSighting(db, id, source, [], { actor: person.id, ip: null }, { toRetired: true })).toBeTruthy()
    return restore(db, row, person, { actor: person.id, ip: null }, (await lacksSource(db, row))!)
  }
  expect(await addSighting(db, ids[0], source, [], { actor: maker.id, ip: null })).toBeNull()
  expect(await add(ids[0], maker)).toBe('proposed')
  expect((await getEntryRow(db, ids[0]))!.hidden_at).toBeTruthy()
  expect(await openWarning(db, maker)).toBeNull()
  expect((await openReports(db)).reports).toMatchObject([{ entry_id: ids[0], put_back: 1 }])
  expect(await putBackEntry(db, ids[0], { actor: moderator.id, ip: null })).toBe('done')
  expect((await openReports(db)).reports).toHaveLength(0)
  expect(await add(ids[1], { ...moderator, moderator: true })).toBe('back')
  expect((await getEntryRow(db, ids[1]))!.hidden_at).toBeNull()
})

test('every description of a record counts as the one character', async () => {
  const { db, maker, entry, retire } = await world()
  await retire(await entry('⿰一一', '⿱一一'))
  for (const ids of ['⿱一一', '⿰一二']) await recordRefusal(db, maker, [ids])
  expect(await openWarning(db, maker)).toBeNull()
  await recordRefusal(db, maker, ['⿰一三'])
  expect(await heed(db, maker, null, [['⿱一一']])).toBeNull()
  await entry('⿱一一')
  expect(await openWarning(db, maker)).toBeNull()
})

test('whoever retired a number does not undo a later retirement by somebody else', async () => {
  const { db, maker, moderator, entry, retire } = await world()
  const id = await entry('⿰一一')
  await retire(id, 'none', maker.id)
  const seen = (await getEntryRow(db, id))!, mark = (await lacksSource(db, seen))!
  await putBackEntry(db, id, { actor: moderator.id, ip: null })
  await retire(id, 'none', moderator.id)
  expect(await restore(db, seen, maker, { actor: maker.id, ip: null }, mark)).toBe('proposed')
  expect((await getEntryRow(db, id))!.hidden_at).toBeTruthy()
})
