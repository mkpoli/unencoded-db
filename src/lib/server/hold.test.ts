import { expect, test } from 'bun:test'
import type { RequestEvent } from '@sveltejs/kit'
import { guardWrite } from './guard'
import { recordCode } from '$lib/code'
import { hashHex } from './image'
import { endHold, hold, holdOf, holdsPage } from './hold'
import { namedRecords } from './named-records'
import { createPerson, joinPerson, type Person } from './people'
import { openTestDb } from './testdb'
import { recordRefusal, warn } from './warning'

const DAY = 86_400_000
async function world() {
  const { db } = openTestDb()
  const maker = await createPerson(db), other = await createPerson(db, 'sub-other'), head = await createPerson(db, 'sub-head')
  await db.prepare("UPDATE people SET role = 'moderator', admin = 1 WHERE id = ?").bind(head.id).run()
  const moderator: Person = { ...head, moderator: true, admin: true }
  const pause = async (id = maker.id) => { await warn(db, id, moderator, 'Please add sources', []); return hold(db, id, moderator, 'pause', 'No sources', []) }
  const ask = (person: Person | null, route = '/[locale]/new', action = '', env = {}) => guardWrite({
    platform: { env: { DB: db, ...env } }, locals: { person }, route: { id: route }, url: new URL(`https://rare.test/x${action}`), getClientAddress: () => '192.0.2.7',
  } as unknown as RequestEvent, 'ADDS').then(() => null, cause => cause.body.message as string)
  return { db, maker, other, moderator, pause, ask }
}
const days = (value: string | null) => Math.round((Date.parse(value!) - Date.now()) / DAY)

test('a pause follows a warning, lasts 7 days and then 30', async () => {
  const { db, maker, moderator, pause } = await world()
  expect(await hold(db, maker.id, moderator, 'pause', 'No sources', [])).toBe('warning')
  expect(await pause()).toBe('done')
  expect(days((await holdOf(db, maker))!.until)).toBe(7)
  expect(await pause()).toBe('held')
  await db.prepare('UPDATE holds SET until = ?').bind(new Date(Date.now() - 1000).toISOString()).run()
  expect(await holdOf(db, maker)).toBeNull()
  expect(await pause()).toBe('done')
  expect(days((await holdOf(db, maker))!.until)).toBe(30)
})

test('a pause that a moderator lifts ends and does not make the next one longer', async () => {
  const { db, maker, moderator, pause } = await world()
  await pause()
  expect(await endHold(db, (await holdOf(db, maker))!.id, maker.id, moderator, false)).toBe(true)
  expect(await holdOf(db, maker)).toBeNull()
  await pause()
  expect(days((await holdOf(db, maker))!.until)).toBe(7)
  expect((await holdsPage(db)).holds.map(item => Boolean(item.ended_at))).toEqual([false, true])
})

test('a stop goes before a pause and only an admin lifts it', async () => {
  const { db, maker, moderator, pause, ask } = await world()
  await pause()
  expect(await hold(db, maker.id, moderator, 'stop', 'Again and again', [])).toBe('done')
  const stop = (await holdOf(db, maker))!
  expect(stop).toMatchObject({ kind: 'stop', until: null })
  expect(await ask(maker)).toBe('stopped')
  expect(await endHold(db, stop.id, maker.id, moderator, false)).toBe(false)
  expect(await endHold(db, stop.id, maker.id, moderator, true)).toBe(true)
  expect(await ask(maker)).toBe('held')
})

test('a person who is paused still answers, reports and thanks', async () => {
  const { maker, pause, ask } = await world()
  await pause()
  expect(await ask(maker)).toBe('held')
  expect(await ask(maker, '/[locale]/[code=recordCode]', '?/edit')).toBe('held')
  expect(await ask(maker, '/[locale]/[code=recordCode]', '?/comment')).toBeNull()
  expect(await ask(maker, '/[locale]/[code=recordCode]/report')).toBeNull()
  expect(await ask(maker, '/[locale]/[code=recordCode]/history', '?/thank')).toBeNull()
})

test('a pause goes along when the person joins another', async () => {
  const { db, maker, other, pause } = await world()
  await pause()
  expect(await joinPerson(db, maker.id, other.id)).toBeNull()
  expect(await holdOf(db, other)).not.toBeNull()
  expect(await holdOf(db, maker)).not.toBeNull()
})

test('a moderator is not paused', async () => {
  const { moderator, pause } = await world()
  expect(await pause(moderator.id)).toBe('moderator')
})

test('behind the address of a paused person without an account, only new visitors are asked to sign in', async () => {
  const { db, maker, other, pause, ask } = await world()
  const early = await createPerson(db), salt = { IP_SALT: 'salt' }
  const { ipHash } = await import('./guard')
  const ip = await ipHash({ platform: { env: salt }, getClientAddress: () => '192.0.2.7' } as unknown as RequestEvent)
  await db.batch([
    db.prepare("INSERT INTO entries(id, created_by, created_at, updated_at) VALUES(1, ?, '2026-01-01', '2026-01-01')").bind(maker.id),
    db.prepare("INSERT INTO revisions(entry_id, kind, rev, snapshot, actor, at, ip_hash) VALUES(1, 'create', 1, '{}', ?, '2026-01-01', ?)").bind(maker.id, ip),
  ])
  await new Promise(done => setTimeout(done, 5))
  await pause()
  await new Promise(done => setTimeout(done, 5))
  expect(await ask(null, undefined, '', salt)).toBe('signin')
  expect(await ask(await createPerson(db), undefined, '', salt)).toBe('signin')
  expect(await ask(early, undefined, '', salt)).toBeNull()
  expect(await ask(other, undefined, '', salt)).toBeNull()
})

test('the address of a person of whom only refused records are known holds too', async () => {
  const { db, maker, pause, ask } = await world()
  const { ipHash } = await import('./guard'), salt = { IP_SALT: 'salt' }
  await recordRefusal(db, maker, ['⿰一一'], await ipHash({ platform: { env: salt }, getClientAddress: () => '192.0.2.7' } as unknown as RequestEvent))
  await pause()
  expect(await ask(null, undefined, '', salt)).toBe('signin')
})

test('nobody is held under a name they gave up in the meantime', async () => {
  const { db, maker, other, moderator } = await world()
  await warn(db, maker.id, moderator, 'Please add sources', [])
  const racing = { prepare: (sql: string) => {
    const made = db.prepare(sql)
    if (!sql.startsWith('INSERT INTO holds')) return made
    return { bind: (...values: unknown[]) => ({ first: async () => { await joinPerson(db, maker.id, other.id); return made.bind(...values).first() } }) }
  } } as unknown as D1Database
  expect(await hold(racing, maker.id, moderator, 'pause', 'No sources', [])).toBe('missing')
  expect(await holdOf(db, other)).toBeNull()
})

test('a paused person adds a source to the records named, and a stopped one to none', async () => {
  const { db, maker, moderator } = await world()
  const named = 1, other = 2
  for (const id of [named, other]) await db.prepare("INSERT INTO entries(id, created_by, created_at, updated_at) VALUES(?, ?, '2026-01-01', '2026-01-01')").bind(id, maker.id).run()
  await warn(db, maker.id, moderator, 'Please add sources', [named])
  await hold(db, maker.id, moderator, 'pause', 'No sources', [named])
  const add = (id: number, route = '/[locale]/[code=recordCode]/sighting/new') => guardWrite({
    platform: { env: { DB: db } }, locals: { person: maker }, route: { id: route }, params: { code: recordCode(id) }, url: new URL('https://rare.test/x'), getClientAddress: () => '192.0.2.7',
  } as unknown as RequestEvent, 'ADDS').then(() => null, cause => cause.body.message as string)
  expect(await add(named)).toBeNull()
  expect(await add(other)).toBe('held')
  expect(await add(named, '/[locale]/[code=recordCode]/links')).toBe('held')
  expect(await namedRecords(db, (await holdOf(db, maker))!)).toEqual([{ id: named, state: 'open' }])
  await db.prepare("INSERT INTO sightings(entry_id, first_entry, rev, place, created_by, created_at, updated_at) VALUES (?1, ?1, 1, 'A book', ?2, ?3, ?3)").bind(named, maker.id, new Date(Date.now() + 1000).toISOString()).run()
  expect((await holdsPage(db)).holds[0].sourced).toEqual([named])
  expect(await namedRecords(db, (await holdOf(db, maker))!)).toEqual([{ id: named, state: 'sourced' }])
  await hold(db, maker.id, moderator, 'stop', 'Made up', [named])
  expect(await add(named)).toBe('stopped')
  expect(await namedRecords(db, (await holdOf(db, maker))!)).toEqual([{ id: named, state: 'closed' }])
})

test('an account that shares the address of a paused person is not touched', async () => {
  const { db, maker, other, pause } = await world()
  await db.prepare("INSERT INTO refusals(person, ids, at, ip_hash) VALUES (?, '⿰一一', ?, ?)").bind(maker.id, new Date().toISOString(), await addressOf()).run()
  await pause()
  const ask = (person: Person | null) => guardWrite({ platform: { env: { DB: db, IP_SALT: 'salt' } }, locals: { person }, route: { id: '/[locale]/new' }, params: {}, url: new URL('https://rare.test/x'), getClientAddress: () => '192.0.2.7' } as unknown as RequestEvent, 'ADDS').then(() => null, cause => cause.body.message as string)
  expect(await ask(null)).toBe('signin')
  expect(await ask({ ...other, atlas: true })).toBeNull()
  expect(await holdOf(db, other)).toBeNull()
  // Nor does an account made after the pause inherit anything from it.
  const later = await createPerson(db, 'sub-later')
  expect(await ask({ ...later, atlas: true })).toBeNull()
})
const addressOf = async () => (await hashHex('salt192.0.2.7')).slice(0, 24)

test('only an admin joins somebody stopped without an end to another', async () => {
  const { db, maker, other, moderator } = await world()
  await hold(db, maker.id, moderator, 'stop', 'Made up', [])
  expect(await joinPerson(db, maker.id, other.id)).toBe('stopped')
  expect(await holdOf(db, other)).toBeNull()
  expect(await joinPerson(db, maker.id, other.id, { stops: true })).toBeNull()
  expect((await holdOf(db, other))?.kind).toBe('stop')
})
