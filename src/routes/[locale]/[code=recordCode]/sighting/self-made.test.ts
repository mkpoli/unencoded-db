import { expect, test } from 'bun:test'
import { newClaim } from '$lib/claims'
import { recordCode } from '$lib/code'
import { addSighting, createEntry, editSource, evidenceError, getEntry, mergeEntry, provesSelfMade, removeSighting, restoreSighting, splitSighting, unmergeEntry, type EntryFields, type SightingFields } from '$lib/server/entries'
import { createPerson } from '$lib/server/people'
import { openTestDb } from '$lib/server/testdb'
import { actions as recordActions } from '../+page.server'
import { actions as addActions } from './new/+page.server'
import { actions as editActions } from './[sighting]/edit/+page.server'

const seen = (over: Partial<SightingFields> = {}): SightingFields => ({ place: 'A post', url: 'https://example.test/post', title: null, author: null, publisher: null, report_date: null, container: null, source_kind: null, publication_kind: null, volume: null, number: null, vias: [], closeness: null, original_date: null, page: null, contexts: null, style: null, types: null, quotes: null, note: null, reaction_by: null, reaction_where: null, ...over })
const answer = { reaction_by: '某讀者', reaction_where: 'https://example.test/reply' }

async function fixture(first = seen()) {
  const { db } = openTestDb()
  const person = await createPerson(db)
  const id = await createEntry(db, { description: null, radical: null, strokes: null, claims: [newClaim('ids', '⿰死扁')] }, first, [], { actor: person.id, ip: null })
  const send = (action: (event: any) => unknown, fields: Record<string, string>, sighting = '') => {
    const form = new FormData()
    for (const [name, value] of Object.entries(fields)) form.append(name, value)
    return action({ request: { formData: async () => form }, url: new URL('https://example.test/en'), params: { locale: 'en', code: recordCode(id), sighting }, locals: { person },
      platform: { env: { DB: db, MEDIA: { put: async () => null } } }, cookies: { set() {} }, getClientAddress: () => '127.0.0.1' })
  }
  const tagged = async () => (await getEntry(db, id))!.claims.some(claim => claim.kind === 'tag' && claim.value === '自造字')
  return { db, id, send, tagged }
}
const post = { place: 'A post', url: 'https://example.test/post' }

test('evidence added or edited as self-made needs a response, and tags its record', async () => {
  const added = await fixture()
  expect(await added.send(addActions.default, { ...post, self_made: '1' })).toMatchObject({ status: 400, data: { error: 'selfMade' } })
  expect(await added.tagged()).toBe(false)
  await expect(added.send(addActions.default, { ...post, ...answer, self_made: '1' })).rejects.toMatchObject({ status: 303 })
  expect(await added.tagged()).toBe(true)

  const edited = await fixture()
  await expect(edited.send(editActions.default, { ...post, ...answer, self_made: '1', rev: '1' }, '1')).rejects.toMatchObject({ status: 303 })
  expect(await edited.tagged()).toBe(true)
  // The evidence that shows it stays while the record is tagged.
  expect(await edited.send(editActions.default, { ...post, rev: '2' }, '1')).toMatchObject({ status: 400, data: { error: 'selfMade' } })
  await expect(edited.send(addActions.default, { ...post, ...answer })).rejects.toMatchObject({ status: 303 })
  await expect(edited.send(editActions.default, { ...post, rev: '2' }, '1')).rejects.toMatchObject({ status: 303 })
})

test('a record is tagged as self-made only when its evidence shows it, and an old tag stays', async () => {
  const bare = await fixture()
  const edit = { ids: '⿰死扁', tags_present: '1', tag: '自造字', rev: '1' }
  expect(await bare.send(recordActions.edit, edit)).toMatchObject({ status: 400, data: { error: 'selfMade' } })
  const shown = await fixture(seen(answer))
  await expect(shown.send(recordActions.edit, edit)).rejects.toMatchObject({ status: 303 })
  expect(await shown.tagged()).toBe(true)
})

test('a page of this site is not taken as evidence later either, and one already cited does not stop an edit', async () => {
  const own = { place: 'R', url: 'https://rare.glyphatlas.org/en/R+0001' }
  const later = await fixture()
  for (const [action, sighting] of [[addActions.default, ''], [editActions.default, '1']] as const) expect(await later.send(action, { ...own, rev: '1' }, sighting)).toMatchObject({ status: 400, data: { error: 'ownLink' } })
  const old = await fixture(seen(own))
  await expect(old.send(editActions.default, { ...own, page: '2', rev: '1' }, '1')).rejects.toMatchObject({ status: 303 })
})

test('what shows a self-made character', () => {
  const proves = (over: Partial<SightingFields>, pictured = false) => provesSelfMade(seen({ url: null, ...answer, ...over }), pictured)
  expect(proves({ title: '某刊', author: '甲' })).toBe(true)
  expect(proves({ vias: [{ url: null, title: null, author: '甲', publisher: 'QQ', report_date: '2026', container: '某群', source_kind: null, publication_kind: null, volume: null, number: null, quote: null }] })).toBe(true)
  // An inscription nobody named, photographed where it stands.
  expect(proves({ location: '某寺' }, true)).toBe(true)
  expect(proves({ location: '某寺' })).toBe(false)
  expect(proves({}, true)).toBe(false)
  expect(proves({ title: 'My draft', author: '甲', source_kind: 'personal' }, true)).toBe(false)
})

test('a new record needs a place the character was published in', () => {
  const refused = (over: Partial<SightingFields>, pictured = false) => evidenceError([seen({ url: null, ...over })], [pictured], [])?.error ?? null
  const tool = 'https://zi.tools/secondary=⿰山東'
  expect(refused({ url: tool, author: '甲', quotes: 'I made it', source_kind: 'personal' })).toBe('compositionLink')
  expect(refused({ author: '甲', quotes: 'I made it' })).toBe('compositionLink')
  expect(refused({ title: '某字典', author: '甲' })).toBeNull()
  expect(refused({ url: 'https://example.test/post' })).toBeNull()
  expect(refused({}, true)).toBeNull()
  // A picture of the source it was found in is evidence, and shows no place it was published in.
  const made = [newClaim('ids', '⿰死扁'), newClaim('tag', '自造字')], sited = [seen({ ...answer, url: null, location: '某寺' })]
  expect(evidenceError(sited, [true], made)).toBeNull()
  expect(evidenceError(sited, [true], made, [false])?.error).toBe('selfMade')
  const cite = { kind: 'quotes' as const, sighting: null, url: 'https://rare.glyphatlas.org/en/R+0001', title: null, author: null, publisher: null, report_date: null, container: null, source_kind: null, publication_kind: null, volume: null, number: null, quote: null, note: null }
  expect(refused({ url: 'https://example.test/post', cites: [cite] })).toBe('ownLink')
})

test('the last evidence that shows a self-made character stays with its record', async () => {
  const { db, id, send, tagged } = await fixture(seen(answer))
  const who = { actor: (await createPerson(db)).id, ip: null }
  await expect(send(recordActions.edit, { ids: '⿰死扁', tags_present: '1', tag: '自造字', rev: '1' })).rejects.toMatchObject({ status: 303 })
  await addSighting(db, id, seen({ place: 'Another post', url: 'https://example.test/other' }), [], who)
  const form = (value: string): EntryFields => ({ description: null, radical: null, strokes: null, claims: [newClaim('ids', value)] })

  expect(await removeSighting(db, id, 1, 1, who, null)).toBe('selfMade')
  expect(await splitSighting(db, id, 1, 1, form('⿱死扁'), who, null)).toBe('selfMade')
  const live = (await getEntry(db, id))!.sightings.find(sighting => sighting.id === 1)!
  expect(await restoreSighting(db, id, 1, 1, { ...live, reaction_by: null, reaction_where: null }, who, 1)).toEqual({ ok: false, code: 'selfMade' })
  expect(await restoreSighting(db, id, 1, 1, { ...live, url: 'https://rare.glyphatlas.org/en/R+0001' }, who, 1)).toEqual({ ok: false, code: 'ownLink' })
  expect(await editSource(db, live.source_id!, { ...live, url: 'https://rare.glyphatlas.org/en/R+0001' }, who, null)).toEqual({ ok: false, code: 'ownLink' })
  expect(await tagged()).toBe(true)
  // Evidence that shows nothing of it leaves.
  expect(await removeSighting(db, id, 2, 1, who, null)).toBe('done')
})

test('a tag given on the evidence of a merged record leaves with it', async () => {
  const { db, id, send, tagged } = await fixture()
  const who = { actor: (await createPerson(db)).id, ip: null }
  const other = await createEntry(db, { description: null, radical: null, strokes: null, claims: [newClaim('ids', '⿱死扁')] }, seen({ ...answer, url: 'https://example.test/other' }), [], who)
  await mergeEntry(db, other, id, who, null)
  const { rev } = (await getEntry(db, id))!.entry
  await expect(send(recordActions.edit, { ids: '⿰死扁', tags_present: '1', tag: '自造字', rev: String(rev) })).rejects.toMatchObject({ status: 303 })
  expect(await tagged()).toBe(true)
  expect(await unmergeEntry(db, other, who)).toBe(true)
  expect(await tagged()).toBe(false)
})

test('a record whose own proof was cleared is tagged no longer once the other record leaves', async () => {
  const { db, id, send, tagged } = await fixture(seen(answer))
  const who = { actor: (await createPerson(db)).id, ip: null }
  await expect(send(recordActions.edit, { ids: '⿰死扁', tags_present: '1', tag: '自造字', rev: '1' })).rejects.toMatchObject({ status: 303 })
  const other = await createEntry(db, { description: null, radical: null, strokes: null, claims: [newClaim('ids', '⿱死扁'), newClaim('tag', '自造字')] }, seen({ ...answer, url: 'https://example.test/other' }), [], who)
  await mergeEntry(db, other, id, who, null)
  await expect(send(editActions.default, { ...post, rev: '1' }, '1')).rejects.toMatchObject({ status: 303 })
  expect(await tagged()).toBe(true)
  expect(await unmergeEntry(db, other, who)).toBe(true)
  expect(await tagged()).toBe(false)
})
