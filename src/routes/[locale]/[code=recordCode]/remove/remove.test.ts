import { expect, test } from 'bun:test'
import { recordCode } from '$lib/code'
import { createPerson } from '$lib/server/people'
import { addSighting, createEntry, getEntry, globalHistory, globalScope, list, mediaVisible, openReports, putBackEntry, redactRevision, removeEntry, report, setHidden, type SightingFields } from '$lib/server/entries'
import { feedPage } from '$lib/server/revisions'
import { notificationsOf, unreadCount } from '$lib/server/notifications'
import { openTestDb } from '$lib/server/testdb'
import { actions as recordActions, load as loadRecord } from '../+page.server'
import { actions as historyActions, load as loadHistory } from '../history/+page.server'
import { load as loadReport } from '../report/+page.server'
import { actions, load } from './+page.server'

const seen = (place: string, original_date: string | null = null) => ({
  place, url: null, title: null, container: null, source_kind: null, publication_kind: null, volume: null, number: null,
  author: null, publisher: null, report_date: null, vias: [], closeness: null, original_date, page: null, contexts: null,
  style: null, types: null, quotes: null, note: null,
}) as SightingFields

async function fixture() {
  const { db, raw } = openTestDb()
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
  const event = (form: Record<string, string> = {}, entry: number | string = id) => {
    const data = new FormData()
    for (const [name, value] of Object.entries(form)) data.set(name, value)
    const code = typeof entry === 'number' ? recordCode(entry) : entry
    return {
      request: { formData: async () => data },
      url: new URL(`https://example.test/en/${code}/remove`),
      params: { locale: 'en', code },
      locals: { person: null },
      platform: { env: { DB: db } },
      cookies: { set() {} },
      getClientAddress: () => '127.0.0.1',
    } as any
  }
  const rows = async (entry: number = id) => ((await loadHistory(event({}, entry))) as any).rows as { id: number; kind: string; sighting_id: number | null; summary: string | null; removed: boolean }[]
  return { db, raw, who, other, moderator, id, event, rows }
}

test('removing a record takes it out of the catalogue, blocks its media, keeps history and code, and can be put back', async () => {
  const { db, raw, id, event, rows } = await fixture()
  const loaded = await load(event()) as any
  expect(loaded).toMatchObject({ id, rev: 1, sightings: 1 })
  expect((await list(db, {}))!.tiles).toHaveLength(1)
  expect(await mediaVisible(db, 'img-1')).toBe(true)
  expect(raw.query('SELECT entry_id FROM atlas_sync_state WHERE entry_id = ?').get(id)).toEqual({ entry_id: id })

  await expect(actions.default(event({ rev: '1', mark: String(loaded.mark), summary: '  unsourced screenshot ' }))).rejects.toMatchObject({
    status: 303,
    location: `/en/${recordCode(id)}/history`,
  })

  // Gone from catalogue, public media, and Atlas sync queue; permanent row and code remain.
  expect((await list(db, {}))!.tiles).toHaveLength(0)
  expect(await mediaVisible(db, 'img-1')).toBe(false)
  expect(raw.query('SELECT entry_id FROM atlas_sync_state WHERE entry_id = ?').get(id)).toBeNull()
  const stored = raw.query('SELECT hidden_at, removed_by FROM entries WHERE id = ?').get(id) as { hidden_at: string | null; removed_by: string | null }
  expect(stored.hidden_at).not.toBeNull()
  expect(stored.removed_by).not.toBeNull()

  // Tombstone record page and history page stay reachable for contributors with undo.
  const tombstone = await loadRecord(event()) as any
  expect(tombstone).toMatchObject({ removed: true, removal: { summary: 'unsourced screenshot', redacted: false }, sightings: [], claims: [] })
  expect(tombstone.entry.description).toBeNull()
  expect((await loadHistory(event())) as any).toMatchObject({ removedEntry: true })
  expect((await rows())[0]).toMatchObject({ kind: 'remove_record', sighting_id: null, summary: 'unsourced screenshot', removed: true })
  expect((await globalHistory(db)).rows[0]).toMatchObject({ kind: 'hide', entry_id: id, sighting_id: null })

  // Put back via history action restores catalogue listing, public media, and Atlas sync queue.
  await expect(historyActions.putBack(event())).rejects.toMatchObject({ status: 303, location: `/en/${recordCode(id)}` })
  expect((await list(db, {}))!.tiles).toHaveLength(1)
  expect(await mediaVisible(db, 'img-1')).toBe(true)
  expect(raw.query('SELECT entry_id FROM atlas_sync_state WHERE entry_id = ?').get(id)).toEqual({ entry_id: id })
  expect(raw.query('SELECT hidden_at, removed_by FROM entries WHERE id = ?').get(id)).toEqual({ hidden_at: null, removed_by: null })
  expect((await rows()).slice(0, 2).map(r => r.kind)).toEqual(['put_back_record', 'remove_record'])

  // Putting back again fails with 404.
  await expect(historyActions.putBack(event())).rejects.toMatchObject({ status: 404 })
  await expect(recordActions.putBack(event())).rejects.toMatchObject({ status: 404 })
})

test('put back also works directly from the removed record page', async () => {
  const { db, id, who, event } = await fixture()
  expect(await removeEntry(db, id, 1, who, 'test')).toBe('done')
  await expect(recordActions.putBack(event())).rejects.toMatchObject({ status: 303, location: `/en/${recordCode(id)}` })
  expect((await getEntry(db, id))!.entry.hidden_at).toBeNull()
})

test('refuses stale rev, stale mark after new evidence or put-back, missing, already removed, and merged records', async () => {
  const { db, raw, id, who, other, event } = await fixture()
  const loaded = await load(event()) as any
  expect(await actions.default(event({ rev: '9', mark: String(loaded.mark) }))).toMatchObject({ status: 409, data: { error: 'conflict' } })
  expect(await actions.default(event({ rev: '1' }))).toMatchObject({ status: 409, data: { error: 'conflict' } })
  expect(await actions.default(event())).toMatchObject({ status: 409, data: { error: 'conflict' } })
  await expect(actions.default(event({ rev: '1', mark: String(loaded.mark) }, 999))).rejects.toMatchObject({ status: 404 })

  // Adding evidence leaves entry.rev = 1, but advances mark so an open remove form conflicts.
  await addSighting(db, id, seen('Solid source'), [], other)
  expect(await actions.default(event({ rev: '1', mark: String(loaded.mark) }))).toMatchObject({ status: 409, data: { error: 'conflict' } })

  // Removing and putting back also advances mark so an older remove form conflicts.
  const fresh = await load(event()) as any
  expect(await removeEntry(db, id, 1, who, null)).toBe('done')
  expect(await putBackEntry(db, id, who)).toBe('done')
  expect(await actions.default(event({ rev: '1', mark: String(fresh.mark) }))).toMatchObject({ status: 409, data: { error: 'conflict' } })

  expect(await removeEntry(db, id, 1, who, null)).toBe('done')
  await expect(load(event())).rejects.toMatchObject({ status: 404 })
  expect(await removeEntry(db, id, 1, who, null)).toBe('missing')

  const dup = await createEntry(db, { radical: null, strokes: null, claims: [], description: null }, seen('Dup'), [], who)
  raw.exec(`UPDATE entries SET merged_into = ${id} WHERE id = ${dup}`)
  expect(await removeEntry(db, dup, 1, who, null)).toBe('merged')
  expect(await putBackEntry(db, dup, who)).toBe('missing')
})

test('grouped history feed labels consecutive contributor record removals as remove_record', async () => {
  const { db, who, other } = await fixture()
  const ids: number[] = []
  for (let i = 0; i < 4; i++) ids.push(await createEntry(db, { radical: null, strokes: null, claims: [], description: null }, seen(`E${i}`), [], who))
  for (const entryId of ids) expect(await removeEntry(db, entryId, 1, other, 'cleanup')).toBe('done')
  const grouped = await feedPage(db, globalScope(), {})
  const first = grouped.items[0] as any
  expect(first.run).toBeDefined()
  expect(first.kinds).toEqual([['remove_record', 4]])
})

test('moderator hide takes over a contributor removal, closes history, and blocks contributor put-back', async () => {
  const { db, raw, id, who, moderator, event, rows } = await fixture()
  const agree = () => {
    const counted = raw.query('SELECT id, changes FROM people ORDER BY id').all()
    const actual = raw.query('SELECT p.id, COALESCE(v.n, 0) AS changes FROM people p LEFT JOIN (SELECT account, COUNT(*) AS n FROM visible_revisions GROUP BY account) v ON v.account = p.id ORDER BY p.id').all()
    expect(counted).toEqual(actual)
  }
  agree()

  // Contributor removes record: history stays open and people.changes stays consistent.
  expect(await removeEntry(db, id, 1, who, 'private reason')).toBe('done')
  agree()
  expect(await loadReport(event())).toMatchObject({ target: { entry: id, sighting: null } })
  await report(db, { entry: id }, 'spam', who.actor)
  expect((await openReports(db, 0)).reports[0]).toMatchObject({ entry_id: id, sighting_id: null, target_hidden_at: null })

  // Moderator can redact the removal reason.
  const removeRow = (await rows())[0]
  expect(await redactRevision(db, id, removeRow.id, moderator, 'pii')).toBe(true)
  expect((await loadRecord(event()) as any).removal).toMatchObject({ summary: null, redacted: true })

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

  expect(await removeEntry(db, id, 1, third, 'not a real glyph')).toBe('done')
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

  expect(await removeEntry(db, id, 1, who, 'mistake')).toBe('done')
  expect(await putBackEntry(db, id, who)).toBe('done')
  expect(tags()).not.toContain('n:unseen')
})
