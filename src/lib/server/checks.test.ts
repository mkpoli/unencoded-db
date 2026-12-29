import { expect, test } from 'bun:test'
import type { RequestEvent } from '@sveltejs/kit'
import { newClaim } from '$lib/claims'
import { checkOf, checksPage, endCheck, getCheck, passWaiting, refuseWaiting, startCheck, waitingEntries } from './checks'
import { counts, createEntry, getEntry, globalScope, personScope, setHidden, type EntryFields, type SightingFields } from './entries'
import { guardWrite, ipHash } from './guard'
import { findOrCreateImport, getImport } from './imports'
import { createPerson, joinPerson, type Person } from './people'
import { feedPage } from './revisions'
import { openTestDb } from './testdb'

const fields = (value: string): EntryFields => ({ claims: [newClaim('ids', value)], description: null, radical: null, strokes: null })
const sighting: SightingFields = {
  place: 'Book', url: 'https://example.test/book', title: 'Book', author: null, publisher: null,
  report_date: null, container: null, source_kind: null, publication_kind: null, volume: null, number: null, vias: [], closeness: null, original_date: null, page: '3',
  contexts: null, style: null, types: null, note: null, quotes: null,
}

async function world() {
  const { db, raw } = openTestDb()
  const maker = await createPerson(db), head = await createPerson(db, 'sub-head')
  await db.prepare("UPDATE people SET role = 'moderator' WHERE id = ?").bind(head.id).run()
  const moderator: Person = { ...head, moderator: true }
  const who = { actor: moderator.id, ip: null }
  const add = async (value: string, importId: number | null = null) => createEntry(db, fields(value), sighting, [], { actor: maker.id, ip: 'address' }, [], importId, (await checkOf(db, maker))?.id ?? null)
  return { db, raw, maker, moderator, who, add }
}

test('a new record of a person under a check waits unseen, and is shown whole once passed', async () => {
  const { db, raw, maker, moderator, who, add } = await world()
  const open = await add('⿰山東')
  const before = await counts(db)
  expect(await startCheck(db, maker.id, moderator, 'Please look at the sources')).toBe('done')
  expect(await startCheck(db, maker.id, moderator, 'Again')).toBe('checked')
  const check = (await checkOf(db, maker))!
  const id = await add('⿱木木')

  expect((await getEntry(db, id))!.entry).toMatchObject({ check_id: check.id, removed_by: null })
  expect((await getEntry(db, id))!.entry.hidden_at).not.toBeNull()
  for (const table of ['entry_tags', 'forms', 'entry_part_roles', 'entry_shape_codes']) expect(raw.query(`SELECT count(*) AS n FROM ${table} WHERE entry_id = ?`).get(id)).toEqual({ n: 0 })
  expect(raw.query('SELECT count(*) AS n FROM entry_fts WHERE rowid = ?').get(id)).toEqual({ n: 0 })
  expect(await counts(db)).toEqual(before)
  expect((await waitingEntries(db, check.id)).entries.map(entry => entry.id)).toEqual([id])
  expect(await getCheck(db, check.id)).toMatchObject({ waiting: 1, streak: 0, person: maker.id })

  expect(await passWaiting(db, id, check.id, who)).toBe('done')
  expect((await getEntry(db, id))!.entry).toMatchObject({ check_id: null, hidden_at: null })
  const tagsOf = (entry: number) => raw.query("SELECT count(*) AS n FROM entry_tags WHERE entry_id = ? AND tag LIKE 'n:%'").get(entry)
  expect(tagsOf(id)).toEqual(tagsOf(open))
  expect(raw.query('SELECT count(*) AS n FROM entry_fts WHERE rowid = ?').get(id)).toEqual({ n: 1 })
  expect(await getCheck(db, check.id)).toMatchObject({ waiting: 0, streak: 1 })
  expect(await passWaiting(db, id, check.id, who)).toBe('missing')
})

test('five passed in a row end a check, and one refused starts the count again', async () => {
  const { db, maker, moderator, who, add } = await world()
  await startCheck(db, maker.id, moderator, 'Sources')
  const check = (await checkOf(db, maker))!.id
  const made: number[] = []
  for (const part of '一二三四五六七') made.push(await add(`⿰山${part}`))
  await passWaiting(db, made[0], check, who)
  expect(await refuseWaiting(db, made[1], check, who, 'other', ' ')).toBe('reason')
  expect(await refuseWaiting(db, made[1], check, who, 'other', 'No source at all')).toBe('done')
  expect((await getEntry(db, made[1]))!.entry).toMatchObject({ check_id: null, removed_by: moderator.id })
  expect((await getCheck(db, check))!.streak).toBe(0)
  for (const id of made.slice(2, 6)) await passWaiting(db, id, check, who)
  expect(await checkOf(db, maker)).not.toBeNull()
  await passWaiting(db, made[6], check, who)
  expect(await checkOf(db, maker)).toBeNull()
  expect((await getEntry(db, await add('⿰山八')))!.entry).toMatchObject({ check_id: null, hidden_at: null })
})

test('ending a check passes none of the records that wait', async () => {
  const { db, maker, moderator, who, add } = await world()
  await startCheck(db, maker.id, moderator, 'Sources')
  const check = (await checkOf(db, maker))!.id, id = await add('⿰山東')
  expect(await endCheck(db, check, maker.id, moderator)).toBe(true)
  expect(await endCheck(db, check, maker.id, moderator)).toBe(false)
  expect((await waitingEntries(db, check)).entries.map(entry => entry.id)).toEqual([id])
  expect(await passWaiting(db, id, check, who)).toBe('done')
  expect((await checksPage(db)).checks).toMatchObject([{ id: check, waiting: 0, by_name: moderator.name }])
})

test('a waiting record of a named import counts in it only when it is shown', async () => {
  const { db, maker, moderator, who, add } = await world()
  await startCheck(db, maker.id, moderator, 'Sources')
  const check = (await checkOf(db, maker))!.id
  const batch = await findOrCreateImport(db, 'List', { actor: maker.id })
  const first = await add('⿰山東', batch.id), second = await add('⿰山西', batch.id)
  expect(await getImport(db, batch.id)).toMatchObject({ total: 0, pending: 0 })
  await passWaiting(db, first, check, who)
  expect(await getImport(db, batch.id)).toMatchObject({ total: 1, pending: 1 })
  await setHidden(db, { entry: second }, false, who, null)
  expect(await getImport(db, batch.id)).toMatchObject({ total: 2, pending: 2 })
  expect((await getEntry(db, second))!.entry.check_id).toBeNull()
})

test('a check goes with the person into an account, spares moderators, and asks new visitors of the address to sign in', async () => {
  const { db, maker, moderator, add } = await world()
  const event = (person: Person | null) => ({ platform: { env: { DB: db, IP_SALT: 'salt' } }, locals: { person }, route: { id: '/[locale]/new' }, url: new URL('https://rare.test/x'), getClientAddress: () => '192.0.2.7' }) as unknown as RequestEvent
  const ask = (person: Person | null) => guardWrite(event(person), 'ADDS').then(() => null, cause => cause.body.message as string)
  await add('⿰山東')
  expect(await startCheck(db, moderator.id, moderator, 'x')).toBe('moderator')
  await startCheck(db, maker.id, moderator, 'Sources')
  await db.prepare('UPDATE checks SET ip_hash = ?').bind(await ipHash(event(null))).run()
  expect(await ask(null)).toBe('signin')
  expect(await ask(maker)).toBeNull()
  const account = await createPerson(db, 'sub-account')
  expect(await ask(account)).toBeNull()
  await joinPerson(db, maker.id, account.id)
  expect(await checkOf(db, account)).not.toBeNull()
})

test('the public changes say nothing of a waiting record until it is passed', async () => {
  const { db, maker, moderator, who, add } = await world()
  await startCheck(db, maker.id, moderator, 'Sources')
  const check = (await checkOf(db, maker))!.id, id = await add('⿰山東')
  const cursor = { before: null, after: null, flat: true }
  const told = async () => JSON.stringify([await feedPage(db, globalScope(), cursor), await feedPage(db, personScope(maker.id), cursor)]).includes('山東')
  expect(await told()).toBe(false)
  await passWaiting(db, id, check, who)
  expect(await told()).toBe(true)
})
