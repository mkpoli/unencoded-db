import { expect, test } from 'bun:test'
import type { RequestEvent } from '@sveltejs/kit'
import { guardWrite } from './guard'
import { endHold, hold, holdOf, holdsPage } from './hold'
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
