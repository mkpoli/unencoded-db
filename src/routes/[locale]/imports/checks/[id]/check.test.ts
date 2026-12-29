import { expect, test } from 'bun:test'
import { newClaim } from '$lib/claims'
import { recordCode } from '$lib/code'
import { checkOf, startCheck } from '$lib/server/checks'
import { createEntry, getEntry, type EntryFields, type SightingFields } from '$lib/server/entries'
import { createPerson, startSession, type Person } from '$lib/server/people'
import { openTestDb } from '$lib/server/testdb'
import { actions as split } from '../../../[code=recordCode]/sighting/[sighting]/split/+page.server'
import { load as loadRecord } from '../../../[code=recordCode]/+page.server'
import { load as loadModerate } from '../../../moderate/+page.server'
import { actions as personActions, load as loadPerson } from '../../../u/[id]/+page.server'
import { load as loadImports } from '../../+page.server'
import { GET as media } from '../../../../media/[...key]/+server'
import { actions, load } from './+page.server'

const KEY = `${'a'.repeat(64)}.webp`
const fields = (value: string): EntryFields => ({ claims: [newClaim('ids', value)], description: null, radical: null, strokes: null })
const sighting: SightingFields = {
  place: 'Book', url: 'https://example.test/book', title: 'Book', author: null, publisher: null, report_date: null, container: null, source_kind: null, publication_kind: null, volume: null, number: null,
  vias: [], closeness: null, original_date: null, page: '3', contexts: null, style: null, types: null, note: null, quotes: null,
}

async function world() {
  const { db } = openTestDb()
  const maker = await createPerson(db), other = await createPerson(db), made = await createPerson(db, 'sub-head')
  await db.prepare("UPDATE people SET role = 'moderator' WHERE id = ?").bind(made.id).run()
  const moderator: Person = { ...made, moderator: true }
  const event = (person: Person | null, params: Record<string, string> = {}, form: Record<string, string> = {}, extra: object = {}) => {
    const data = new FormData()
    for (const [name, value] of Object.entries(form)) data.set(name, value)
    return {
      params: { locale: 'en', ...params }, url: new URL('https://example.test/en/x'), locals: { person, glyphStyle: 'sans' },
      request: { formData: async () => data, headers: new Headers() }, platform: { env: { DB: db } }, cookies: { set() {}, get: () => undefined }, getClientAddress: () => '127.0.0.1', ...extra,
    } as never
  }
  const open = await createEntry(db, fields('⿰木木'), sighting, [], { actor: maker.id, ip: null })
  expect(await startCheck(db, maker.id, moderator, 'Name the page')).toBe('done')
  const check = (await checkOf(db, maker))!.id
  const picture = { image_key: KEY, thumb_key: KEY, image_type: 'image/webp', image_w: 10, image_h: 10, box: null }
  const id = await createEntry(db, fields('⿰山東'), sighting, [picture], { actor: maker.id, ip: null }, [], null, check)
  return { db, maker, other, moderator, event, open, check, id }
}
const refused = (status: number) => ({ status })

test('a waiting record and its list are read by their contributor and moderators only', async () => {
  const { maker, other, moderator, event, check, id } = await world()
  for (const person of [null, other]) {
    await expect(loadRecord(event(person, { code: recordCode(id) }))).rejects.toMatchObject(refused(404))
    await expect(load(event(person, { id: String(check) }))).rejects.toMatchObject(refused(404))
    expect((await loadImports(event(person)) as any).checks).toEqual([])
  }
  for (const person of [maker, moderator]) {
    expect(await loadRecord(event(person, { code: recordCode(id) }))).toMatchObject({ removed: false, waiting: { check, person: maker.id }, entry: { id } })
    expect(((await load(event(person, { id: String(check) }))) as any).entries).toMatchObject([{ id }])
    expect((await loadImports(event(person)) as any).checks).toMatchObject([{ id: check, waiting: 1 }])
  }
  // A banned moderator reads as anybody else.
  await expect(load(event({ ...moderator, banned: true }, { id: String(check) }))).rejects.toMatchObject(refused(404))
})

test('the picture of a waiting record opens for the same people, and is kept in no cache', async () => {
  const { db, maker, other, moderator, event, check, id } = await world()
  const bucket = { get: async () => ({ body: 'picture', httpEtag: '"x"' }) }
  const ask = async (person: Person | null) => {
    const token = person ? await startSession(db, person.id) : undefined
    return media(event(null, { key: `v2/${KEY}` }, {}, { platform: { env: { DB: db, MEDIA: bucket } }, cookies: { get: () => token } }))
  }
  for (const person of [null, other]) expect((await ask(person)).status).toBe(404)
  for (const person of [maker, moderator]) {
    const answer = await ask(person)
    expect(answer.status).toBe(200)
    expect(answer.headers.get('cache-control')).toBe('private, no-store')
  }
  await expect(actions.pass(event(moderator, { id: String(check) }, { entry: String(id) }))).rejects.toMatchObject(refused(303))
  const shown = await ask(null)
  expect(shown.status).toBe(200)
  expect(shown.headers.get('cache-control')).toContain('public')
})

test('only a moderator passes or refuses, and a refusal needs a reason', async () => {
  const { db, maker, moderator, event, check, id } = await world()
  const params = { id: String(check) }
  for (const action of [actions.pass, actions.refuse]) await expect(action(event(maker, params, { entry: String(id), reason: 'none' }))).rejects.toMatchObject(refused(403))
  expect(await actions.refuse(event(moderator, params, { entry: String(id), reason: 'other', summary: ' ' }))).toMatchObject({ status: 400, data: { error: 'reason', entry: id } })
  expect((await getEntry(db, id))!.entry.check_id).toBe(check)
  await expect(actions.refuse(event(moderator, params, { entry: String(id), reason: 'none', summary: 'No page' }))).rejects.toMatchObject(refused(303))
  expect(await loadRecord(event(null, { code: recordCode(id) }))).toMatchObject({ removed: true, waiting: null, removal: { reason: 'none', note: 'No page' } })
  await expect(actions.pass(event(moderator, params, { entry: String(id) }))).rejects.toMatchObject(refused(404))
})

test('a moderator starts and lifts a check on the page of a person, and the list of hidden records leaves out those that wait', async () => {
  const { db, maker, other, moderator, event, check } = await world()
  const params = { id: other.id }
  await expect(personActions.check(event(maker, params, { note: 'x' }))).rejects.toMatchObject(refused(403))
  expect(await personActions.check(event(moderator, params, { note: ' ' }))).toMatchObject({ status: 400, data: { check: 'note' } })
  await expect(personActions.check(event(moderator, params, { note: 'Sources' }))).rejects.toMatchObject(refused(303))
  expect(await personActions.check(event(moderator, params, { note: 'Sources' }))).toMatchObject({ status: 400, data: { check: 'checked' } })
  const given = (await loadPerson(event(moderator, params)) as any).checks
  expect(given).toMatchObject([{ note: 'Sources', by_name: moderator.name }])
  expect((await loadPerson(event(maker, params)) as any).checks).toBeNull()
  // A check is lifted on the page of the person it is of.
  await expect(personActions.endCheck(event(moderator, params, { check: String(check) }))).rejects.toMatchObject(refused(404))
  await expect(personActions.endCheck(event(moderator, params, { check: String(given[0].id) }))).rejects.toMatchObject(refused(303))
  expect(await checkOf(db, other)).toBeNull()
  expect((await loadModerate(event(moderator)) as any).hiddenEntries).toEqual([])
})

test('a person under a check makes no new record of evidence that is shown already', async () => {
  const { db, maker, event, open } = await world()
  const seen = (await getEntry(db, open))!.sightings[0]
  await expect(split.default(event(maker, { code: recordCode(open), sighting: String(seen.id) }, { rev: String(seen.rev) }))).rejects.toMatchObject({ status: 403, body: { message: 'checked' } })
})
