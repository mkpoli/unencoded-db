import { expect, test } from 'bun:test'
import { newClaim, type Claim } from '$lib/claims'
import { recordCode } from '$lib/code'
import { createPerson, resolveAgentActor, type Person } from '$lib/server/people'
import { addSighting, createEntry, getEntry, globalHistory, globalScope, list, mediaVisible, mergeEntry, openReports, putBackEntry, redactRevision, removeEntry, report, retiredAt, setHidden, type SightingFields, unmergeEntry } from '$lib/server/entries'
import { feedPage } from '$lib/server/revisions'
import { notificationsOf, unreadCount } from '$lib/server/notifications'
import { openTestDb } from '$lib/server/testdb'
import { actions as recordActions, load as loadRecord } from '../+page.server'
import { actions as historyActions, load as loadHistory } from '../history/+page.server'
import { load as loadBrowse } from '../../+page.server'
import { actions as reportActions, load as loadReport } from '../report/+page.server'
import { retiredPage, retiring } from '$lib/server/retire'
import { actions, load } from './+page.server'

const seen = (place: string, original_date: string | null = null) => ({
  place, url: null, title: null, container: null, source_kind: null, publication_kind: null, volume: null, number: null,
  author: null, publisher: null, report_date: null, vias: [], closeness: null, original_date, page: null, contexts: null,
  style: null, types: null, quotes: null, note: null,
}) as SightingFields

async function fixture() {
  const { db, raw } = openTestDb()
  const editor = await createPerson(db, 'editor', 'Editor')
  raw.exec(`UPDATE people SET changes = 101 WHERE id = '${editor.id}'`)
  const who = { actor: (await createPerson(db)).id, ip: null }
  const other = { actor: (await createPerson(db)).id, ip: null }
  const moderator = { actor: (await createPerson(db)).id, ip: null }
  const id = await createEntry(
    db,
    { radical: null, strokes: null, claims: [], description: 'Unsourced screenshot' },
    seen('Unsourced', '2026'),
    [{ image_key: 'img-1', thumb_key: 'thumb-1', image_type: 'image/webp', image_w: 100, image_h: 100, box: null }],
    who,
  )
  const event = (form: Record<string, string> = {}, entry: number | string = id, person: Person | null = editor) => {
    const data = new FormData()
    for (const [name, value] of Object.entries(form)) data.set(name, value)
    const code = typeof entry === 'number' ? recordCode(entry) : entry
    return {
      request: { formData: async () => data },
      url: new URL(`https://example.test/en/${code}/remove`),
      params: { locale: 'en', code },
      locals: { person },
      platform: { env: { DB: db } },
      cookies: { set() {} },
      getClientAddress: () => '127.0.0.1',
    } as any
  }
  const rows = async (entry: number = id) => ((await loadHistory(event({}, entry))) as any).rows as { id: number; kind: string; sighting_id: number | null; summary: string | null; removed: boolean }[]
  return { db, raw, editor, who, other, moderator, id, event, rows }
}

test('removing a record takes it out of the catalogue, blocks its media, keeps history and code, and can be put back', async () => {
  const { db, raw, id, event, rows } = await fixture()
  const loaded = await load(event()) as any
  expect(loaded).toMatchObject({ id, rev: 1, sightings: 1 })
  expect((await list(db, {}))!.tiles).toHaveLength(1)
  expect(await mediaVisible(db, 'img-1')).toBe(true)

  await expect(actions.default(event({ rev: '1', mark: String(loaded.mark), reason: 'none', summary: '  unsourced screenshot ' }))).rejects.toMatchObject({
    status: 303,
    location: `/en/${recordCode(id)}/history`,
  })

  // The permanent row and code survive removal from the catalogue and public media.
  expect((await list(db, {}))!.tiles).toHaveLength(0)
  expect(await mediaVisible(db, 'img-1')).toBe(false)
  const stored = raw.query('SELECT hidden_at, removed_by FROM entries WHERE id = ?').get(id) as { hidden_at: string | null; removed_by: string | null }
  expect(stored.hidden_at).not.toBeNull()
  expect(stored.removed_by).not.toBeNull()

  // Tombstone record page and history page stay reachable for contributors with undo.
  const tombstone = await loadRecord(event()) as any
  expect(tombstone).toMatchObject({ removed: true, removal: { kind: 'removed', reason: 'none', note: 'unsourced screenshot', redacted: false, by_name: 'Editor' }, sightings: [], claims: [] })
  expect(tombstone.entry.description).toBeNull()
  expect((await loadHistory(event())) as any).toMatchObject({ removedEntry: true })
  expect((await rows())[0]).toMatchObject({ kind: 'remove_record', sighting_id: null, summary: 'unsourced screenshot', removed: true })
  expect((await globalHistory(db)).rows[0]).toMatchObject({ kind: 'hide', entry_id: id, sighting_id: null })

  // Putting the record back restores its listing and public media.
  await expect(historyActions.putBack(event())).rejects.toMatchObject({ status: 303, location: `/en/${recordCode(id)}` })
  expect((await list(db, {}))!.tiles).toHaveLength(1)
  expect(await mediaVisible(db, 'img-1')).toBe(true)
  expect(raw.query('SELECT hidden_at, removed_by FROM entries WHERE id = ?').get(id)).toEqual({ hidden_at: null, removed_by: null })
  expect((await rows()).slice(0, 2).map(r => r.kind)).toEqual(['put_back_record', 'remove_record'])

  // Putting back again fails with 404.
  await expect(historyActions.putBack(event())).rejects.toMatchObject({ status: 404 })
  await expect(recordActions.putBack(event())).rejects.toMatchObject({ status: 404 })
})

test('put back also works directly from the removed record page', async () => {
  const { db, id, who, event } = await fixture()
  expect(await removeEntry(db, id, 1, who, 'other', 'test')).toBe('done')
  await expect(recordActions.putBack(event())).rejects.toMatchObject({ status: 303, location: `/en/${recordCode(id)}` })
  expect((await getEntry(db, id))!.entry.hidden_at).toBeNull()
})

test('refuses stale rev, stale mark after new evidence or put-back, missing, already removed, and merged records', async () => {
  const { db, raw, id, who, other, event } = await fixture()
  const loaded = await load(event()) as any
  expect(await actions.default(event({ rev: '9', mark: String(loaded.mark), reason: 'none' }))).toMatchObject({ status: 409, data: { error: 'conflict' } })
  expect(await actions.default(event({ rev: '1' }))).toMatchObject({ status: 409, data: { error: 'conflict' } })
  expect(await actions.default(event())).toMatchObject({ status: 409, data: { error: 'conflict' } })
  await expect(actions.default(event({ rev: '1', mark: String(loaded.mark) }, 999))).rejects.toMatchObject({ status: 404 })

  // Adding evidence leaves entry.rev = 1, but advances mark so an open remove form conflicts.
  await addSighting(db, id, seen('Solid source'), [], other)
  expect(await actions.default(event({ rev: '1', mark: String(loaded.mark), reason: 'none' }))).toMatchObject({ status: 409, data: { error: 'conflict' } })

  // Removing and putting back also advances mark so an older remove form conflicts.
  const fresh = await load(event()) as any
  expect(await removeEntry(db, id, 1, who, 'other', 'again')).toBe('done')
  expect(await putBackEntry(db, id, who)).toBe('done')
  expect(await actions.default(event({ rev: '1', mark: String(fresh.mark), reason: 'none' }))).toMatchObject({ status: 409, data: { error: 'conflict' } })

  expect(await removeEntry(db, id, 1, who, 'other', 'again')).toBe('done')
  await expect(load(event())).rejects.toMatchObject({ status: 404 })
  expect(await removeEntry(db, id, 1, who, 'other', 'again')).toBe('missing')

  const dup = await createEntry(db, { radical: null, strokes: null, claims: [], description: null }, seen('Dup'), [], who)
  raw.exec(`UPDATE entries SET merged_into = ${id} WHERE id = ${dup}`)
  expect(await removeEntry(db, dup, 1, who, 'other', 'again')).toBe('merged')
  expect(await putBackEntry(db, dup, who)).toBe('missing')
})

test('grouped history feed labels consecutive contributor record removals as remove_record', async () => {
  const { db, who, other } = await fixture()
  const ids: number[] = []
  for (let i = 0; i < 4; i++) ids.push(await createEntry(db, { radical: null, strokes: null, claims: [], description: null }, seen(`E${i}`), [], who))
  for (const entryId of ids) expect(await removeEntry(db, entryId, 1, other, 'other', 'cleanup')).toBe('done')
  const grouped = await feedPage(db, globalScope(), {})
  const first = grouped.items[0] as any
  expect(first.run).toBeDefined()
  expect(first.kinds).toEqual([['remove_record', 4]])
})

test('moderator hide takes over a contributor removal, closes history, and blocks contributor put-back', async () => {
  const { db, raw, id, who, moderator, event, rows } = await fixture()
  const agree = () => {
    const counted = raw.query("SELECT id, changes FROM people WHERE atlas_sub IS NULL ORDER BY id").all()
    const actual = raw.query('SELECT p.id, COALESCE(v.n, 0) AS changes FROM people p LEFT JOIN (SELECT account, COUNT(*) AS n FROM visible_revisions GROUP BY account) v ON v.account = p.id WHERE p.atlas_sub IS NULL ORDER BY p.id').all()
    expect(counted).toEqual(actual)
  }
  agree()

  // Contributor removes record: history stays open and people.changes stays consistent.
  expect(await removeEntry(db, id, 1, who, 'other', 'private reason')).toBe('done')
  agree()
  expect(await loadReport(event())).toMatchObject({ target: { entry: id, sighting: null } })
  await report(db, { entry: id }, 'spam', who.actor)
  expect((await openReports(db, 0)).reports[0]).toMatchObject({ entry_id: id, sighting_id: null, target_hidden_at: null })

  // Moderator can redact the removal reason.
  const removeRow = (await rows())[0]
  expect(await redactRevision(db, id, removeRow.id, moderator, 'pii')).toBe(true)
  expect((await loadRecord(event()) as any).removal).toMatchObject({ note: null, redacted: true })

  // Moderator hide takes over the removal.
  expect(await setHidden(db, { entry: id }, true, moderator, 'mod hide')).toBe(true)
  agree()
  expect(await putBackEntry(db, id, who)).toBe('missing')
  await expect(loadRecord(event())).rejects.toMatchObject({ status: 404 })
  await expect(loadHistory(event())).rejects.toMatchObject({ status: 404 })
  await expect(loadReport(event())).rejects.toMatchObject({ status: 404 })
  expect((await globalHistory(db)).rows.some(row => row.entry_id === id)).toBe(false)
  expect((await openReports(db, 0)).reports[0].target_hidden_at).not.toBeNull()

  // Moderator unhide restores it.
  expect(await setHidden(db, { entry: id }, false, moderator, null)).toBe(true)
  agree()
  expect((await getEntry(db, id))!.entry.hidden_at).toBeNull()
})

test('removing and putting back a record notifies the record creator and visible evidence contributors', async () => {
  const { db, id, who, other } = await fixture()
  const third = { actor: (await createPerson(db)).id, ip: null }
  await addSighting(db, id, seen('Second'), [], other)

  expect(await removeEntry(db, id, 1, third, 'other', 'not a real glyph')).toBe('done')
  expect(await unreadCount(db, who.actor)).toBeGreaterThanOrEqual(1)
  expect((await notificationsOf(db, who.actor)).notifications[0]).toMatchObject({ kind: 'remove_record', entry_id: id, text: 'not a real glyph' })
  expect((await notificationsOf(db, other.actor)).notifications[0]).toMatchObject({ kind: 'remove_record', entry_id: id, text: 'not a real glyph' })

  expect(await putBackEntry(db, id, third)).toBe('done')
  expect((await notificationsOf(db, who.actor)).notifications[0]).toMatchObject({ kind: 'put_back_record', entry_id: id })
})

test('putting back a record resolves same-record named citations as witnesses without a stale n:unseen tag', async () => {
  const { db, raw, id, who } = await fixture()
  const firstSighting = (await getEntry(db, id))!.sightings[0].id
  await addSighting(db, id, {
    ...seen('Second'),
    cites: [{
      kind: 'quotes', sighting: firstSighting, title: '龍龕手鑑', url: null, container: null, source_kind: null,
      publication_kind: null, volume: null, number: null, author: null, publisher: null, report_date: '997', quote: '見《龍龕》', note: null,
    }],
  }, [], who)

  const tags = () => raw.query('SELECT tag FROM entry_tags WHERE entry_id = ? ORDER BY tag').all(id).map((r: any) => r.tag)
  expect(tags()).not.toContain('n:unseen')

  expect(await removeEntry(db, id, 1, who, 'other', 'mistake')).toBe('done')
  expect(await putBackEntry(db, id, who)).toBe('done')
  expect(tags()).not.toContain('n:unseen')
})

test('retiring a number takes a signed-in account with more than 100 saved changes, a moderator aside', async () => {
  const { db, raw, id, event } = await fixture()
  const person = await createPerson(db, 'newcomer', 'Newcomer')
  const saved = (n: number, of = person.id) => raw.exec(`UPDATE people SET changes = ${n} WHERE id = '${of}'`)
  const mark = String((await load(event()) as any).mark)
  const remove = (by: Person | null) => actions.default(event({ rev: '1', mark, reason: 'none' }, id, by))

  await expect(remove(null)).rejects.toMatchObject({ status: 403 })
  saved(100)
  expect((await load(event({}, id, person)) as any).standing).toEqual({ may: false, changes: 100, signedIn: true, own: false })
  expect((await loadRecord(event({}, id, person)) as any).standing).toMatchObject({ may: false, changes: 100 })
  await expect(remove(person)).rejects.toMatchObject({ status: 403 })
  // A browser that never signed in has no account, however much it saved.
  const anonymous = await createPerson(db)
  saved(500, anonymous.id)
  await expect(remove(anonymous)).rejects.toMatchObject({ status: 403 })
  // An agent counts as the account it acts for.
  const { actor } = await resolveAgentActor(db, { agent: 'Harness', commander: person.id })
  expect(await retiring(db, { ...person, id: actor })).toMatchObject({ may: false, changes: 100 })
  expect((await getEntry(db, id))!.entry.hidden_at).toBeNull()

  saved(101)
  expect(await retiring(db, { ...person, id: actor })).toMatchObject({ may: true, changes: 101 })
  expect(await retiring(db, { ...person, banned: true })).toMatchObject({ may: false, own: false })
  await expect(remove(person)).rejects.toMatchObject({ status: 303 })
  const moderator = await createPerson(db, 'moderator')
  expect(await retiring(db, { ...moderator, moderator: true })).toMatchObject({ may: true, changes: 0 })
})

test('a retired number asks for a reason, and is put back by an editor or by whoever retired it', async () => {
  const { db, raw, id, event } = await fixture()
  const person = await createPerson(db, 'remover')
  const newcomer = await createPerson(db, 'newcomer')
  const mark = String((await load(event()) as any).mark)
  expect(await actions.default(event({ rev: '1', mark, reason: 'other', summary: '  ' }))).toMatchObject({ status: 400, data: { error: 'reason' } })
  expect(await removeEntry(db, id, 1, { actor: person.id, ip: null }, 'other', ' ')).toBe('reason')

  expect(await removeEntry(db, id, 1, { actor: person.id, ip: null }, 'other', 'mistake')).toBe('done')
  expect((await loadRecord(event({}, id, newcomer)) as any).mayPutBack).toBe(false)
  for (const act of [recordActions.putBack, historyActions.putBack]) {
    await expect(act(event({}, id, newcomer))).rejects.toMatchObject({ status: 403 })
    await expect(act(event({}, id, null))).rejects.toMatchObject({ status: 403 })
  }
  // The remover's own agent took it out: it is still theirs.
  const { actor } = await resolveAgentActor(db, { agent: 'Harness', commander: person.id })
  raw.exec(`UPDATE entries SET removed_by = '${actor}' WHERE id = ${id}`)
  expect((await loadHistory(event({}, id, person)) as any)).toMatchObject({ mayPutBack: true, standing: { may: false, own: true } })
  await expect(historyActions.putBack(event({}, id, person))).rejects.toMatchObject({ status: 303 })
  expect((await getEntry(db, id))!.entry.hidden_at).toBeNull()
})

test('someone below the threshold proposes the removal to the moderators', async () => {
  const { db, id, event } = await fixture()
  const person = await createPerson(db, 'newcomer')
  expect(await reportActions.default(event({ removal: 'none' }, id, person))).toEqual({ sent: true, removal: 'none', mergeWith: null })
  expect(await reportActions.default(event({ removal: 'other' }, id, person))).toMatchObject({ status: 400, data: { error: 'reason', removal: 'other' } })
  expect(await reportActions.default(event({ reason: 'spam' }, id, person))).toEqual({ sent: true, removal: null, mergeWith: null })
  expect((await openReports(db, 0)).reports.map(report => [report.reason, report.removal])).toEqual([['', 'none'], ['spam', null]])
  expect((await getEntry(db, id))!.entry.hidden_at).toBeNull()
})

test('retired numbers are listed with filters, open by their code, and are never given again', async () => {
  const { db, raw, id, who, other, moderator, event } = await fixture()
  const make = (claims: Claim[] = []) => createEntry(db, { radical: null, strokes: null, claims, description: null }, seen('Shelf'), [], who)
  const second = await make([newClaim('ids', '⿰山東')]), hidden = await make(), kept = await make(), merged = await make()
  await removeEntry(db, id, 1, who, 'none', 'No source')
  await removeEntry(db, second, 1, other, 'other', 'Printing error')
  await setHidden(db, { entry: hidden }, true, moderator, 'spam')
  expect(await mergeEntry(db, merged, kept, moderator, 'same form')).toEqual({ ok: true })

  const listed = async (options = {}) => (await retiredPage(db, options)).records.map(record => record.id)
  expect(await listed()).toEqual([merged, second, id])
  expect(await listed({ kind: 'removed' })).toEqual([second, id])
  expect(await listed({ kind: 'merged' })).toEqual([merged])
  expect(await listed({ reason: 'none' })).toEqual([id])
  expect(await listed({ query: recordCode(kept) })).toEqual([merged])
  expect(await listed({ by: who.actor })).toEqual([id])
  expect(await listed({ query: 'no source' })).toEqual([id])
  expect(await listed({ query: '⿰ 山 東' })).toEqual([second])
  expect(await listed({ query: recordCode(id) })).toEqual([id])
  expect(await listed({ before: second })).toEqual([id])
  expect(await retiredPage(db)).toMatchObject({ kinds: { removed: 2, merged: 1 }, reasons: { none: 1, other: 1, self: 0 } })
  // A merged number says where its record went.
  expect(await loadRecord(event({}, merged))).toMatchObject({ removed: true, mayPutBack: true, removal: { kind: 'merged', into_id: kept, reason: null, note: 'same form' } })
  // A reason taken out of the history is neither shown nor found.
  await redactRevision(db, id, (raw.query("SELECT id FROM revisions WHERE entry_id = ? AND kind = 'hide'").get(id) as { id: number }).id, moderator, null)
  expect((await retiredPage(db, { by: who.actor })).records[0]).toMatchObject({ reason: 'none', note: null, redacted: true })
  expect(await listed({ query: 'no source' })).toEqual([])

  const browse = (q: string) => loadBrowse({ ...event(), url: new URL(`https://example.test/en?q=${encodeURIComponent(q)}`), params: { locale: 'en' } } as any)
  await expect(browse(recordCode(id))).rejects.toMatchObject({ status: 303, location: `/en/${recordCode(id)}` })
  expect(await make()).toBeGreaterThan(kept)
  expect(() => raw.exec(`DELETE FROM entries WHERE id = ${id}`)).toThrow()
})

test('what joined a record a moderator hid stays out of sight, however far on', async () => {
  const { db, raw, id: first, who, moderator, event } = await fixture()
  const make = () => createEntry(db, { radical: null, strokes: null, claims: [], description: null }, seen('Shelf'), [], who)
  const second = await make(), third = await make(), fourth = await make()
  expect(await mergeEntry(db, third, second, moderator, 'private words')).toEqual({ ok: true })
  expect(await mergeEntry(db, fourth, second, moderator, 'other words')).toEqual({ ok: true })
  expect(await mergeEntry(db, second, first, moderator, null)).toEqual({ ok: true })
  // The middle record is out of use too, so the merge into it cannot be undone from either page.
  expect(await loadRecord(event({}, third))).toMatchObject({ removal: { into_id: second, into_stands: 0 } })
  expect(await loadHistory(event({}, second))).toMatchObject({ duplicates: [], locked: null })

  // Redacting the words of a merge takes them from both journals.
  const told = (raw.query("SELECT id FROM revisions WHERE entry_id = ? AND kind = 'merge' ORDER BY id").get(second) as { id: number }).id
  expect(await redactRevision(db, second, told, moderator, null)).toBe(true)
  expect(raw.query("SELECT count(*) AS n FROM revisions WHERE summary = 'private words'").get()).toEqual({ n: 0 })
  expect(await loadRecord(event({}, third))).toMatchObject({ removal: { note: null, redacted: true } })
  expect(await loadRecord(event({}, fourth))).toMatchObject({ removal: { note: 'other words', redacted: false } })

  expect((await retiredPage(db)).kinds.merged).toBe(3)
  await setHidden(db, { entry: first }, true, moderator, null)
  for (const number of [second, third]) {
    await expect(loadRecord(event({}, number))).rejects.toMatchObject({ status: 404 })
    await expect(loadHistory(event({}, number))).rejects.toMatchObject({ status: 404 })
  }
  expect(await retiredPage(db)).toMatchObject({ records: [], kinds: { merged: 0 } })
})

test('leave to undo a removal or a merge holds for that one alone', async () => {
  const { db, id, who, moderator } = await fixture()
  const next = await createEntry(db, { radical: null, strokes: null, claims: [], description: null }, seen('Shelf'), [], who)
  await removeEntry(db, id, 1, who, 'none', null)
  let read = await retiredAt(db, id)
  await putBackEntry(db, id, moderator)
  await removeEntry(db, id, 1, moderator, 'invalid', null)
  expect(await putBackEntry(db, id, who, read)).toBe('conflict')
  expect(await putBackEntry(db, id, moderator, await retiredAt(db, id))).toBe('done')

  await mergeEntry(db, next, id, who, null)
  read = await retiredAt(db, next)
  await unmergeEntry(db, next, moderator)
  await mergeEntry(db, next, id, moderator, null)
  expect(await unmergeEntry(db, next, who, read)).toBe(false)
  expect((await getEntry(db, next))!.entry.merged_into).toBe(id)
})

test('redacting the words of a merge leaves those of another merge of the same two', async () => {
  const { db, raw, id, who, moderator } = await fixture()
  const next = await createEntry(db, { radical: null, strokes: null, claims: [], description: null }, seen('Shelf'), [], who)
  for (const words of ['first', 'second']) {
    await mergeEntry(db, next, id, who, words)
    await unmergeEntry(db, next, who)
  }
  const told = raw.query("SELECT id, entry_id FROM revisions WHERE kind = 'merge' ORDER BY id").all() as { id: number; entry_id: number }[]
  const words = () => (raw.query("SELECT summary FROM revisions WHERE kind = 'merge' ORDER BY id").all() as { summary: string | null }[]).map(row => row.summary)
  expect(told.map(row => row.entry_id)).toEqual([next, id, next, id])
  // As left by an earlier redaction, which took the words from one journal only.
  raw.exec(`UPDATE revisions SET summary = NULL, redacted_at = 'x' WHERE id = ${told[0].id}`)
  expect(await redactRevision(db, id, told[1].id, moderator, null)).toBe(true)
  expect(words()).toEqual([null, null, 'second', 'second'])
  // The record that stayed keeps its state, so its own row can still be redacted.
  raw.exec(`UPDATE entries SET rev = rev + 1 WHERE id = ${next}`)
  expect(await redactRevision(db, next, told[2].id, moderator, null)).toBe(true)
  expect(words()).toEqual([null, null, null, null])
  expect(raw.query('SELECT redacted_at FROM revisions WHERE id = ?').get(told[3].id)).toEqual({ redacted_at: null })
})
