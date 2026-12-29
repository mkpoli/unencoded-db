import { expect, test } from 'bun:test'
import type { RequestEvent } from '@sveltejs/kit'
import { newClaim } from '$lib/claims'
import { checkOf, checksPage, endCheck, getCheck, openChecks, passWaiting, refuseWaiting, startCheck, versionOf, waitingEntries } from './checks'
import { addSighting, counts, createEntry, editEntry, editSighting, getEntry, globalScope, putBackEntry, putBackSighting, removeSighting, personScope, setHidden, type EntryFields, type SightingFields } from './entries'
import { guardWrite, ipHash } from './guard'
import { findOrCreateImport, getImport, listImports } from './imports'
import { notificationsOf } from './notifications'
import { createPerson, joinPerson, type Person } from './people'
import { retiredPage } from './retire'
import { feedPage } from './revisions'
import { sourceGraph } from './source-graph'
import { prepareTag } from './tags'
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
  const add = async (value: string, importId: number | null = null) => createEntry(db, fields(value), sighting, [], { actor: maker.id, ip: 'address' }, [], importId)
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

  expect(await passWaiting(db, id, check.id, (await versionOf(db, id)).version, who)).toBe('done')
  expect((await getEntry(db, id))!.entry).toMatchObject({ check_id: null, hidden_at: null })
  const tagsOf = (entry: number) => raw.query("SELECT count(*) AS n FROM entry_tags WHERE entry_id = ? AND tag LIKE 'n:%'").get(entry)
  expect(tagsOf(id)).toEqual(tagsOf(open))
  expect(raw.query('SELECT count(*) AS n FROM entry_fts WHERE rowid = ?').get(id)).toEqual({ n: 1 })
  expect(await getCheck(db, check.id)).toMatchObject({ waiting: 0, streak: 1 })
  expect(await passWaiting(db, id, check.id, (await versionOf(db, id)).version, who)).toBe('missing')
})

test('five passed in a row end a check, and one refused starts the count again', async () => {
  const { db, maker, moderator, who, add } = await world()
  await startCheck(db, maker.id, moderator, 'Sources')
  const check = (await checkOf(db, maker))!.id
  const made: number[] = []
  for (const part of '一二三四五六七') made.push(await add(`⿰山${part}`))
  await passWaiting(db, made[0], check, (await versionOf(db, made[0])).version, who)
  expect(await refuseWaiting(db, made[1], check, (await versionOf(db, made[1])).version, who, 'other', ' ')).toBe('reason')
  expect(await refuseWaiting(db, made[1], check, (await versionOf(db, made[1])).version, who, 'other', 'No source at all')).toBe('done')
  expect((await getEntry(db, made[1]))!.entry).toMatchObject({ check_id: check, removed_by: moderator.id })
  expect((await getCheck(db, check))!.streak).toBe(0)
  for (const id of made.slice(2, 6)) await passWaiting(db, id, check, (await versionOf(db, id)).version, who)
  expect(await checkOf(db, maker)).not.toBeNull()
  await passWaiting(db, made[6], check, (await versionOf(db, made[6])).version, who)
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
  expect(await passWaiting(db, id, check, (await versionOf(db, id)).version, who)).toBe('done')
  expect((await checksPage(db)).checks).toMatchObject([{ id: check, waiting: 0, by_name: moderator.name }])
})

test('a waiting record of a named import counts in it only when it is shown', async () => {
  const { db, maker, moderator, who, add } = await world()
  await startCheck(db, maker.id, moderator, 'Sources')
  const check = (await checkOf(db, maker))!.id
  const batch = await findOrCreateImport(db, 'List', { actor: maker.id })
  const first = await add('⿰山東', batch.id), second = await add('⿰山西', batch.id)
  expect(await getImport(db, batch.id)).toMatchObject({ total: 0, pending: 0 })
  await passWaiting(db, first, check, (await versionOf(db, first)).version, who)
  expect(await getImport(db, batch.id)).toMatchObject({ total: 1, pending: 1 })
  await passWaiting(db, second, check, (await versionOf(db, second)).version, who)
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
  await passWaiting(db, id, check, (await versionOf(db, id)).version, who)
  expect(await told()).toBe(true)
})

test('the contributor corrects a waiting record, and a verdict holds only for the version it was given on', async () => {
  const { db, raw, maker, moderator, who, add } = await world()
  await startCheck(db, maker.id, moderator, 'Name the page')
  const check = (await checkOf(db, maker))!.id, id = await add('⿰山東')
  const own = { actor: maker.id, ip: null }, stranger = { actor: (await createPerson(db)).id, ip: null }
  const looked = await versionOf(db, id)
  expect(looked.changed_at).toBeNull()
  const found = (await getEntry(db, id))!, first = found.sightings[0]
  for (const other of [stranger, { actor: moderator.id, ip: null }]) expect((await editEntry(db, id, 9, fields('⿰山西'), other, null))).toEqual({ ok: false, code: other === stranger ? 'missing' : 'conflict' })
  expect(await addSighting(db, id, sighting, [], stranger)).toBeNull()

  await Bun.sleep(2)
  expect(await editEntry(db, id, 1, { ...fields('⿰山西'), claims: [newClaim('ids', '⿰山西'), newClaim('tag', 'brand new')] }, own, null)).toMatchObject({ ok: true })
  expect(await editSighting(db, first.id, first.rev, { ...sighting, page: '4' }, null, own, null, id)).toMatchObject({ ok: true })
  const second = (await addSighting(db, id, { ...sighting, title: 'Second' }, [], own))!
  expect(await removeSighting(db, id, second, 1, own, null)).toBe('done')
  expect(await putBackSighting(db, id, second, own)).toBe('done')

  // It goes on waiting, and nothing of it is found meanwhile.
  expect((await getEntry(db, id))!.entry).toMatchObject({ check_id: check, removed_by: null, ids: '⿰山西' })
  for (const table of ['entry_tags', 'forms', 'entry_part_roles', 'entry_shape_codes']) expect(raw.query(`SELECT count(*) AS n FROM ${table} WHERE entry_id = ?`).get(id)).toEqual({ n: 0 })
  expect(raw.query("SELECT count(*) AS n FROM tags WHERE name = 'brand new'").get()).toEqual({ n: 0 })
  expect(await getCheck(db, check)).toMatchObject({ waiting: 1, streak: 0 })

  expect(await passWaiting(db, id, check, looked.version, who)).toBe('conflict')
  expect(await refuseWaiting(db, id, check, looked.version, who, 'none', null)).toBe('conflict')
  const [listed] = (await waitingEntries(db, check)).entries
  expect(listed.changed_at).not.toBeNull()
  expect(await passWaiting(db, id, check, listed.version, who)).toBe('done')
  expect((await getEntry(db, id))!.entry).toMatchObject({ check_id: null, hidden_at: null, sightings: 2 })
  expect(raw.query("SELECT created_by FROM tags WHERE name = 'brand new'").get()).toEqual({ created_by: maker.id })
})

test('a record made while a check begins waits too, and its tags with it', async () => {
  const { db, raw, maker, moderator } = await world()
  let begun = false
  const slow = new Proxy(db, { get: (target, key) => key !== 'batch' ? (typeof target[key as keyof D1Database] === 'function' ? (target[key as keyof D1Database] as (...given: never[]) => unknown).bind(target) : target[key as keyof D1Database]) : async (statements: D1PreparedStatement[]) => {
    if (!begun && statements.length > 10) { begun = true; await startCheck(db, maker.id, moderator, 'Sources') }
    return target.batch(statements)
  } })
  const id = await createEntry(slow, { ...fields('⿰山東'), claims: [newClaim('ids', '⿰山東'), newClaim('tag', 'brand new')] }, sighting, [], { actor: maker.id, ip: null })
  expect(begun).toBe(true)
  expect(raw.query("SELECT count(*) AS n FROM tags WHERE name = 'brand new'").get()).toEqual({ n: 0 })
  const source = (await getEntry(db, id))!.sightings[0].source_id!
  expect(await sourceGraph(db, source)).toBeNull()
  expect((await getEntry(db, id))!.entry.check_id).toBe((await checkOf(db, maker))!.id)
  expect(await getCheck(db, (await checkOf(db, maker))!.id)).toMatchObject({ waiting: 1 })
})

test('an import is listed once one of its records is shown', async () => {
  const { db, maker, moderator, who, add } = await world()
  await startCheck(db, maker.id, moderator, 'Sources')
  const check = (await checkOf(db, maker))!.id, batch = await findOrCreateImport(db, 'List', { actor: maker.id }), id = await add('⿰山東', batch.id)
  expect((await listImports(db)).imports).toEqual([])
  await passWaiting(db, id, check, (await versionOf(db, id)).version, who)
  expect((await listImports(db)).imports).toMatchObject([{ name: 'List', total: 1 }])
})

test('only a moderator shows a record that was not passed', async () => {
  const { db, raw, maker, moderator, who, add } = await world()
  await startCheck(db, maker.id, moderator, 'Sources')
  const check = (await checkOf(db, maker))!.id, id = await add('⿰山東')
  await refuseWaiting(db, id, check, (await versionOf(db, id)).version, who, 'none', null)
  const cursor = { before: null, after: null, flat: true }
  expect(JSON.stringify([await feedPage(db, globalScope(), cursor), await feedPage(db, personScope(maker.id), cursor), await feedPage(db, personScope(moderator.id), cursor), await retiredPage(db)])).not.toContain('山東')
  expect(await getCheck(db, check)).toMatchObject({ waiting: 0 })
  expect(await editEntry(db, id, 1, fields('⿰山西'), { actor: maker.id, ip: null }, null)).toEqual({ ok: false, code: 'missing' })
  expect(await putBackEntry(db, id, { actor: maker.id, ip: null })).toBe('missing')
  // Its changes count for nobody, and nobody else adds to it or is told what it held.
  const credit = () => raw.query('SELECT changes, records_created FROM people WHERE id = ?').get(maker.id)
  expect(credit()).toEqual({ changes: 0, records_created: 0 })
  const stranger = await createPerson(db)
  expect(await addSighting(db, id, sighting, [], { actor: stranger.id, ip: null }, { toRetired: true })).toBeNull()
  expect(await addSighting(db, id, { ...sighting, title: 'Second' }, [], { actor: maker.id, ip: null }, { toRetired: true })).not.toBeNull()
  expect((await notificationsOf(db, maker.id)).notifications.map(notice => notice.kind)).toContain('remove_record')
  await db.prepare('INSERT INTO notifications(person, revision_id, at) SELECT ?, max(id), ? FROM revisions').bind(stranger.id, '2026').run()
  expect((await notificationsOf(db, stranger.id)).notifications).toEqual([])
  expect(await putBackEntry(db, id, who)).toBe('done')
  expect((await getEntry(db, id))!.entry).toMatchObject({ check_id: null, hidden_at: null })
  expect(credit()).toMatchObject({ records_created: 1 })
  expect(await getCheck(db, check)).toMatchObject({ waiting: 0 })
})

test('the lists of checks and of waiting records are read by their indexes', async () => {
  const { db, raw, maker, moderator } = await world()
  const plans: string[] = []
  const seen = new Proxy(db, { get: (target, key) => key === 'prepare' ? (sql: string) => { plans.push(...(raw.query(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map(row => row.detail)); return target.prepare(sql) } : (target[key as keyof D1Database] as (...given: never[]) => unknown).bind(target) })
  await openChecks(seen, moderator); await openChecks(seen, maker); await checkOf(seen, maker); await waitingEntries(seen, 1)
  expect(plans.filter(plan => /^SCAN (?!CONSTANT|c USING INDEX checks_open)/.test(plan))).toEqual([])
})

test('the tags of a record not passed are made when a moderator puts it back', async () => {
  const { db, raw, maker, moderator, who } = await world()
  await startCheck(db, maker.id, moderator, 'Sources')
  const check = (await checkOf(db, maker))!.id
  const id = await createEntry(db, { ...fields('⿰山東'), claims: [newClaim('ids', '⿰山東'), newClaim('tag', 'brand new')] }, sighting, [], { actor: maker.id, ip: null })
  await refuseWaiting(db, id, check, (await versionOf(db, id)).version, who, 'none', null)
  const made = () => raw.query("SELECT created_by FROM tags WHERE name = 'brand new'").get()
  expect(made()).toBeNull()
  expect(await putBackEntry(db, id, who)).toBe('done')
  expect(made()).toEqual({ created_by: maker.id })
})

test('a tag brought with a record is saved with its type, together with the record', async () => {
  const { db, raw, maker } = await world()
  const tag = prepareTag(db, [], { name: 'brandnew', type: 'form' }, { actor: maker.id, ip: null })
  expect(tag.ok).toBe(true)
  await createEntry(db, { ...fields('⿰山東'), claims: [newClaim('ids', '⿰山東'), newClaim('tag', 'brandnew')] }, sighting, [], { actor: maker.id, ip: null }, [], null, tag.ok ? tag.make : [])
  expect(raw.query("SELECT type FROM tags WHERE name = 'brandnew'").get()).toEqual({ type: 'form' })
})

test('a record that waits is shown by settling it alone, and tells its contributor of a comment', async () => {
  const { db, maker, moderator, who, add } = await world()
  await startCheck(db, maker.id, moderator, 'Sources')
  const id = await add('⿰山東')
  expect(await setHidden(db, { entry: id }, false, who, null)).toBe(false)
  expect((await getEntry(db, id))!.entry.hidden_at).not.toBeNull()
  const stranger = await createPerson(db)
  const comment = (await db.prepare('INSERT INTO comments(entry_id, first_entry, body, author, at) VALUES(?, ?, ?, ?, ?) RETURNING id').bind(id, id, 'Check sources', moderator.id, '2026').first<{ id: number }>())!
  for (const person of [maker, moderator, stranger]) {
    await db.prepare('INSERT INTO notifications(person, revision_id, at) SELECT ?, max(id), ? FROM revisions').bind(person.id, '2026').run()
    await db.prepare('INSERT OR IGNORE INTO notifications(person, comment_id, at) VALUES(?, ?, ?)').bind(person.id, comment.id, '2026').run()
  }
  expect(await Promise.all([maker, moderator, stranger].map(async person => (await notificationsOf(db, person.id)).notifications.length))).toEqual([2, 2, 0])
  await db.prepare("UPDATE comments SET hidden_at = '2026' WHERE id = ?").bind(comment.id).run()
  expect(await Promise.all([maker, moderator, stranger].map(async person => (await notificationsOf(db, person.id)).notifications.length))).toEqual([1, 1, 0])
})
