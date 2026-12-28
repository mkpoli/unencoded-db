import { expect, test } from 'bun:test'
import { recordCode } from '$lib/code'
import { getEntry, openReports, removeEntry } from '$lib/server/entries'
import { createPerson } from '$lib/server/people'
import { retirementOf } from '$lib/server/retire'
import { openTestDb } from '$lib/server/testdb'
import { actions as createActions } from '../../new/+page.server'
import { actions as historyActions, load as historyLoad } from '../history/+page.server'
import { actions as reportActions } from '../report/+page.server'
import { actions, load } from './+page.server'

async function fixture() {
  const { db, raw } = openTestDb()
  const made = await createPerson(db, 'editor')
  const who = { id: made.id, name: made.name, atlas: true, moderator: false, banned: false }
  const event = (form = new FormData(), query = '', id = '1', page = 'duplicate', person: unknown = who) => ({
    request: { formData: async () => form }, url: new URL(`https://example.test/en/${recordCode(Number(id))}/${page}${query}`),
    params: { locale: 'en', code: recordCode(Number(id)) }, locals: { person }, platform: { env: { DB: db } },
    cookies: { set() {} }, getClientAddress: () => '127.0.0.1',
  }) as any
  // The same form saved twice, and a record of another form.
  for (const ids of ['⿱赤相', '⿱赤相', '⿰木木']) {
    const create = new FormData(); create.set('url', 'https://example.test/source'); create.set('ids', ids)
    await expect(createActions.default(event(create))).rejects.toMatchObject({ status: 303 })
  }
  raw.run('UPDATE people SET changes = 200 WHERE id = ?', [who.id])
  return { db, raw, event, who }
}
const of = (value: string, summary = '') => { const form = new FormData(); form.set('of', value); form.set('summary', summary); return form }

test('the page offers the records of the same description and compares the one that is named', async () => {
  const { event } = await fixture()
  const open = await load(event(undefined, '', '2')) as any
  expect(open.alike.map((tile: { id: number }) => tile.id)).toEqual([1])
  expect(open.pair).toBeNull()
  for (const named of ['1', 'R%2B0001', encodeURIComponent('https://rare.glyphatlas.org/zh-Hant/entry/1'), encodeURIComponent('https://rare.glyphatlas.org/zh-Hant/R+0001'), encodeURIComponent('https://mkpo.li/r/0001')]) {
    const compared = await load(event(undefined, `?of=${named}`, '2')) as any
    expect(compared.pair.map((tile: { id: number }) => tile.id)).toEqual([1, 2])
  }
  for (const named of ['2', '99', 'nothing']) expect(await load(event(undefined, `?of=${named}`, '2'))).toMatchObject({ pair: null, unknown: true })
})

test('the later record joins the earlier one from either page, and the history undoes it', async () => {
  const { raw, event } = await fixture()
  await expect(actions.merge(event(of('2', 'saved twice'), '', '1'))).rejects.toMatchObject({ status: 303, location: '/en/R+0001' })
  expect(raw.query('SELECT id, merged_into FROM entries ORDER BY id').all()).toEqual([{ id: 1, merged_into: null }, { id: 2, merged_into: 1 }, { id: 3, merged_into: null }])
  expect(raw.query("SELECT entry_id, summary FROM revisions WHERE kind = 'merge' ORDER BY entry_id").all()).toEqual([{ entry_id: 1, summary: 'saved twice' }, { entry_id: 2, summary: 'saved twice' }])
  await expect(load(event(undefined, '', '2'))).rejects.toMatchObject({ status: 302, location: '/en/R+0002' })
  const listed = await historyLoad(event(undefined, '', '1', 'history')) as any
  expect(listed.duplicates).toEqual([2])
  expect(listed.rows[0]).toMatchObject({ kind: 'merge', merge: { from: 2 } })
  const undo = new FormData(); undo.set('from', '2')
  await expect(historyActions.unmerge(event(undo, '', '1', 'history'))).rejects.toMatchObject({ status: 303 })
  expect(raw.query('SELECT merged_into FROM entries WHERE id = 2').get()).toEqual({ merged_into: null })
  expect((await historyActions.unmerge(event(undo, '', '1', 'history')) as any).status).toBe(409)
  await expect(actions.merge(event(of('1'), '', '3'))).rejects.toMatchObject({ status: 303, location: '/en/R+0001' })
  // A hidden record's history is closed, and so is its undo.
  raw.exec("UPDATE entries SET hidden_at = 'now' WHERE id = 1")
  const again = new FormData(); again.set('from', '3')
  expect((await historyActions.unmerge(event(again, '', '1', 'history')) as any).status).toBe(409)
  expect(raw.query('SELECT merged_into FROM entries WHERE id = 3').get()).toEqual({ merged_into: 1 })
})

test('a record is not a duplicate of itself, of nothing, or of a record that is gone', async () => {
  const { raw, event } = await fixture()
  expect(await actions.merge(event(of('1')))).toMatchObject({ status: 400, data: { error: 'self' } })
  expect(await actions.merge(event(of('')))).toMatchObject({ status: 400, data: { error: 'missing' } })
  expect(await actions.merge(event(of('99')))).toMatchObject({ status: 404, data: { error: 'missing' } })
  raw.exec("UPDATE entries SET hidden_at = 'now' WHERE id = 2")
  expect(await actions.merge(event(of('2')))).toMatchObject({ status: 404, data: { error: 'missing' } })
  expect(raw.query('SELECT count(*) AS n FROM entries WHERE merged_into IS NOT NULL').get()).toEqual({ n: 0 })
})

const apart = (value: string, relationship: string, difference = '') => { const form = new FormData(); form.set('of', value); form.set('relationship', relationship); form.set('difference', difference); return form }

test('the later record is kept apart from either page, by a relation that names the earlier one', async () => {
  const { db, raw, event } = await fixture()
  await expect(actions.apart(event(apart('2', 'glyph', 'a stroke added'), '', '1'))).rejects.toMatchObject({ status: 303, location: '/en/R+0002' })
  const stated = async (id: number) => (await getEntry(db, id))!.claims.filter(claim => claim.kind === 'relation').map(claim => [claim.value, claim.data])
  expect(await stated(2)).toEqual([['R+0001', { relationship: 'glyph', difference: 'a stroke added' }]])
  expect(await stated(1)).toEqual([])
  expect(raw.query("SELECT entry_id, kind, rev FROM revisions WHERE kind = 'edit'").all()).toEqual([{ entry_id: 2, kind: 'edit', rev: 2 }])
  // Said again, it changes nothing; another relation is another statement.
  await expect(actions.apart(event(apart('1', 'glyph', 'a stroke added'), '', '2'))).rejects.toMatchObject({ status: 303, location: '/en/R+0002' })
  expect(await stated(2)).toHaveLength(1)
  await expect(actions.apart(event(apart('1', 'uncertain'), '', '2'))).rejects.toMatchObject({ status: 303 })
  expect(await stated(2)).toHaveLength(2)
  // A relation that holds under one meaning does not say it of the record.
  raw.exec(`INSERT INTO claims(entry_id, position, key, kind, value, data, under) VALUES (2, 10, 'mean0001', 'meaning', 'a fish', NULL, '[]'), (2, 11, 'rela0001', 'relation', 'R+0001', '{"relationship":"similar"}', '["mean0001"]')`)
  await expect(actions.apart(event(apart('1', 'similar'), '', '2'))).rejects.toMatchObject({ status: 303 })
  expect(await stated(2)).toHaveLength(4)
  // Its other claims are as they were.
  expect((await getEntry(db, 2))!.claims.filter(claim => claim.kind === 'ids').map(claim => claim.value)).toEqual(['⿱赤相'])
})

test('a record is kept apart from another live record only, by a relation the site has', async () => {
  const { raw, event } = await fixture()
  expect(await actions.apart(event(apart('1', 'glyph')))).toMatchObject({ status: 400, data: { error: 'self' } })
  expect(await actions.apart(event(apart('', 'glyph')))).toMatchObject({ status: 400, data: { error: 'missing' } })
  expect(await actions.apart(event(apart('99', 'glyph')))).toMatchObject({ status: 404, data: { error: 'missing' } })
  for (const kind of ['', 'twin', 'simplified', 'analogical']) expect(await actions.apart(event(apart('2', kind)))).toMatchObject({ status: 400, data: { error: 'relatedCharacters' } })
  expect(await actions.apart(event(apart('2', 'glyph', 'x'.repeat(5001))))).toMatchObject({ status: 400, data: { error: 'relatedCharacters' } })
  await expect(actions.merge(event(of('2'), '', '1'))).rejects.toMatchObject({ status: 303 })
  expect(await actions.apart(event(apart('2', 'glyph'), '', '3'))).toMatchObject({ status: 400, data: { error: 'merged' } })
  raw.exec("UPDATE entries SET hidden_at = 'now' WHERE id = 1")
  expect(await actions.apart(event(apart('1', 'glyph'), '', '3'))).toMatchObject({ status: 404, data: { error: 'missing' } })
  expect(raw.query("SELECT count(*) AS n FROM claims WHERE kind = 'relation'").get()).toEqual({ n: 0 })
})

test('merging takes more than 100 saved changes, and undoing it that or having merged it', async () => {
  const { db, raw, event, who } = await fixture()
  const changes = (n: number) => raw.run('UPDATE people SET changes = ? WHERE id = ?', [n, who.id])
  const undo = () => { const form = new FormData(); form.set('from', '2'); return form }
  const other = await createPerson(db, 'other')
  const newer = { id: other.id, name: other.name, atlas: true, moderator: false, banned: false }
  changes(100)
  expect(await load(event(undefined, '?of=1', '2'))).toMatchObject({ standing: { may: false, changes: 100 } })
  await expect(actions.merge(event(of('1'), '', '2'))).rejects.toMatchObject({ status: 403 })
  await expect(actions.merge(event(of('1'), '', '2', 'duplicate', null))).rejects.toMatchObject({ status: 403 })
  // Anyone proposes it instead.
  const proposal = new FormData(); proposal.set('merge_with', '1')
  expect(await reportActions.default(event(proposal, '', '2', 'report', null))).toMatchObject({ sent: true, mergeWith: 1 })
  expect((await openReports(db)).reports[0]).toMatchObject({ entry_id: 2, merge_with: 1, removal: null })
  for (const named of ['2', '99']) {
    proposal.set('merge_with', named)
    expect(await reportActions.default(event(proposal, '', '2', 'report'))).toMatchObject({ status: 400, data: { error: 'missing' } })
  }
  changes(101)
  await expect(actions.merge(event(of('1'), '', '2'))).rejects.toMatchObject({ status: 303 })
  // Whoever merged it parts it again below the count; another below it does not, and one above it does.
  changes(5)
  expect(await historyLoad(event(undefined, '', '1', 'history'))).toMatchObject({ duplicates: [2], locked: null })
  expect(await historyLoad(event(undefined, '', '1', 'history', newer))).toMatchObject({ duplicates: [], locked: { ids: [2] } })
  await expect(historyActions.unmerge(event(undo(), '', '1', 'history', newer))).rejects.toMatchObject({ status: 403 })
  await expect(historyActions.unmerge(event(undo(), '', '1', 'history', null))).rejects.toMatchObject({ status: 403 })
  // The merged number keeps its own history.
  expect(await historyLoad(event(undefined, '', '2', 'history'))).toMatchObject({ merged: true, rows: [{ kind: 'merge' }, { kind: 'create' }] })
  await expect(historyActions.unmerge(event(undo(), '', '1', 'history'))).rejects.toMatchObject({ status: 303 })
  expect(await retirementOf(db, 2)).toBeNull()
})

test('restoring an old version undoes neither a merge nor a removal', async () => {
  const { db, raw, event, who } = await fixture()
  const restore = (id: number, revision: number, person: unknown) => {
    const form = new FormData(); form.set('revision', String(revision)); form.set('rev', String((raw.query('SELECT rev FROM entries WHERE id = ?').get(id) as { rev: number }).rev))
    return historyActions.restore(event(form, '', String(id), 'history', person))
  }
  const first = (id: number) => (raw.query("SELECT id FROM revisions WHERE entry_id = ? AND kind = 'create'").get(id) as { id: number }).id
  const state = () => raw.query('SELECT id, merged_into, hidden_at IS NOT NULL AS hidden FROM entries ORDER BY id').all()
  const held = () => raw.query('SELECT id, entry_id FROM sightings ORDER BY id').all()
  const made = await createPerson(db, 'newer')
  const newer = { id: made.id, name: made.name, atlas: true, moderator: false, banned: false }
  await expect(actions.merge(event(of('1'), '', '2'))).rejects.toMatchObject({ status: 303 })
  expect(await removeEntry(db, 3, 1, { actor: who.id, ip: null }, 'none', null)).toBe('done')
  const [before, evidence] = [state(), held()]
  expect(before).toEqual([{ id: 1, merged_into: null, hidden: 0 }, { id: 2, merged_into: 1, hidden: 0 }, { id: 3, merged_into: null, hidden: 1 }])
  for (const person of [newer, null]) {
    // The record that stays goes back to its own old text and keeps the evidence and the merge.
    await expect(restore(1, first(1), person)).rejects.toMatchObject({ status: 303 })
    // A retired number restores nothing, nor does another record take its version.
    for (const id of [2, 3]) await expect(restore(id, first(id), person)).rejects.toMatchObject({ status: 404 })
    await expect(restore(1, first(2), person)).rejects.toMatchObject({ status: 404 })
    expect(state()).toEqual(before)
    expect(held()).toEqual(evidence)
  }
})
