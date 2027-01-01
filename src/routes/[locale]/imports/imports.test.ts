import { expect, test } from 'bun:test'
import { newClaim } from '$lib/claims'
import { recordCode } from '$lib/code'
import { counts, createEntry, editEntry, exportPage, getEntry, list, mergeEntry, refresh, setHidden, unmergeEntry, type EntryFields, type SightingFields } from '$lib/server/entries'
import {
  adjustImportCounts,
  findOrCreateImport,
  getImport,
  getImportStatement,
  IMPORT_ENTRIES_PAGE,
  IMPORTS_PAGE,
  importEntriesStatement,
  listImportsStatement,
  postponedImportEntriesStatement,
  recountImport,
  rejectedImportCountStatement,
  rejectedImportEntriesStatement,
  setEntryReviewed,
} from '$lib/server/imports'
import { writeLimitFor } from '$lib/server/guard'
import { createPerson } from '$lib/server/people'
import { openTestDb } from '$lib/server/testdb'
import { load as browseLoad } from '../+page.server'
import { actions as entryActions, load as entryLoad } from '../[code=recordCode]/+page.server'
import { load as indexLoad } from './+page.server'
import { actions as importActions, load as importLoad } from './[id]/+page.server'

const fields = (ids: string, tags: string[] = []): EntryFields => ({
  description: null, radical: null, strokes: null,
  claims: [newClaim('ids', ids), ...tags.map(tag => newClaim('tag', tag))],
})
const seen: SightingFields = {
  place: 'Imported list', url: 'https://example.test/list', title: null, author: null, publisher: null,
  report_date: null, container: null, source_kind: null, publication_kind: null, volume: null, number: null, vias: [], closeness: null, original_date: null, page: null,
  contexts: null, style: null, types: null, note: null, quotes: null,
}

async function fixture() {
  const { db, raw } = openTestDb()
  const person = await createPerson(db)
  const reviewer = await createPerson(db)
  const who = { actor: person.id, ip: null }
  const add = (ids: string, importId: number | null = null, tags: string[] = []) =>
    createEntry(db, fields(ids, tags), seen, [], who, [], importId)
  const openIndex = (query = '') =>
    indexLoad({ url: new URL(`https://example.test/en/imports${query}`), params: { locale: 'en' }, locals: {}, platform: { env: { DB: db } } } as never) as Promise<{ imports: { id: number; name: string; total: number; pending: number }[]; next: number | null }>
  const openImport = (id: number | string, query = '') =>
    importLoad({ url: new URL(`https://example.test/en/imports/${id}${query}`), params: { locale: 'en', id: String(id) }, locals: { glyphStyle: 'sans' }, platform: { env: { DB: db } } } as never) as Promise<{ batch: { id: number; name: string; total: number; pending: number }; view: 'pending' | 'all'; entries: { id: number; awaitingReview: boolean; reviewed: boolean }[]; next: number | null }>
  const openBrowse = (query = '') =>
    browseLoad({ url: new URL(`https://example.test/en${query}`), params: { locale: 'en' }, locals: { glyphStyle: 'sans' }, platform: { env: { DB: db } } } as never) as Promise<{ tiles: { id: number; awaitingReview: boolean }[]; counts: Record<string, number> }>
  return { db, raw, person, reviewer, who, add, openIndex, openImport, openBrowse }
}

test('bulk imported records are marked awaiting review, listed by import, and filterable in browse', async () => {
  const { db, who, add, openIndex, openImport, openBrowse } = await fixture()
  const batch = await findOrCreateImport(db, '2026-11-26 Unencoded List', who)
  const first = await add('⿰山東', batch.id)
  const second = await add('⿱木木', batch.id, ['signboard'])
  const regular = await add('⿰木木', null)

  const index = await openIndex()
  expect(index.imports).toMatchObject([{ id: batch.id, name: '2026-11-26 Unencoded List', total: 2, pending: 2 }])

  const detail = await openImport(batch.id)
  expect(detail.view).toBe('pending')
  expect(detail.batch).toMatchObject({ id: batch.id, name: '2026-11-26 Unencoded List', total: 2, pending: 2 })
  expect(detail.entries.map(entry => [entry.id, entry.awaitingReview])).toEqual([[second, true], [first, true]])

  // Browse ?filter=review returns only awaiting-review records, and tiles carry awaitingReview.
  const reviewBrowse = await openBrowse('?filter=review')
  expect(reviewBrowse.tiles.map(tile => [tile.id, tile.awaitingReview])).toEqual([[second, true], [first, true]])
  expect(reviewBrowse.counts['n:review']).toBe(2)

  const signs = await list(db, { facet: 't:signboard', filter: 'review' })
  expect(signs?.tiles.map(tile => tile.id)).toEqual([second])

  const allBrowse = await openBrowse('')
  expect(allBrowse.tiles.find(tile => tile.id === regular)?.awaitingReview).toBe(false)
  expect(allBrowse.tiles.find(tile => tile.id === first)?.awaitingReview).toBe(true)

  const loaded = await entryLoad({ params: { locale: 'en', code: recordCode(first) }, url: new URL(`https://example.test/en/${recordCode(first)}`), locals: { person: null }, platform: { env: { DB: db } } } as never) as any
  expect(loaded.entry).toMatchObject({ id: first, import_id: batch.id, import_name: '2026-11-26 Unencoded List', reviewed_at: null })
})

test('marking a record as reviewed clears the mark and pending count while keeping the import name', async () => {
  const { db, reviewer, who, add, openImport, openBrowse } = await fixture()
  const batch = await findOrCreateImport(db, 'List A', who)
  const first = await add('⿰山東', batch.id)
  const second = await add('⿱木木', batch.id)

  // Review first via the record page action.
  const entryForm = new FormData()
  entryForm.set('reviewed', '1')
  await expect(entryActions.review({
    request: new Request(`https://example.test/en/${recordCode(first)}?/review`, { method: 'POST', body: entryForm }),
    params: { locale: 'en', code: recordCode(first) },
    url: new URL(`https://example.test/en/${recordCode(first)}?/review`),
    locals: { person: reviewer },
    platform: { env: { DB: db } },
    cookies: { set() {} },
    getClientAddress: () => '127.0.0.1',
  } as never)).rejects.toMatchObject({ status: 303, location: `/en/${recordCode(first)}` })

  // The record keeps its import name permanently, and reviewed_at is set.
  const record = (await getEntry(db, first))!.entry
  expect(record.import_id).toBe(batch.id)
  expect(record.import_name).toBe('List A')
  expect(record.reviewed_at).not.toBeNull()
  expect(record.reviewed_by_id).toBe(reviewer.id)

  // Pending list and ?filter=review now only include second; ?view=all still shows both.
  const pendingPage = await openImport(batch.id)
  expect(pendingPage.batch).toMatchObject({ total: 2, pending: 1 })
  expect(pendingPage.entries.map(entry => entry.id)).toEqual([second])

  const allPage = await openImport(batch.id, '?view=all')
  expect(allPage.view).toBe('all')
  expect(allPage.entries.map(entry => [entry.id, entry.awaitingReview, entry.reviewed])).toEqual([[second, true, false], [first, false, true]])

  // One that waits for nobody and that nobody marked is not called reviewed.
  await db.prepare('UPDATE entries SET reviewed_by = NULL WHERE id = ?').bind(first).run()
  expect((await openImport(batch.id, '?view=all')).entries.map(entry => [entry.id, entry.awaitingReview, entry.reviewed])).toEqual([[second, true, false], [first, false, false]])
  await db.prepare('UPDATE entries SET reviewed_by = ? WHERE id = ?').bind(reviewer.id, first).run()

  expect((await openBrowse('?filter=review')).tiles.map(tile => tile.id)).toEqual([second])
  expect((await counts(db))['n:review']).toBe(1)

  // Review second directly from the import page action.
  const rowForm = new FormData()
  rowForm.set('entry', String(second))
  rowForm.set('reviewed', '1')
  rowForm.set('view', 'pending')
  await expect(importActions.review({
    request: new Request(`https://example.test/en/imports/${batch.id}?/review`, { method: 'POST', body: rowForm }),
    params: { locale: 'en', id: String(batch.id) },
    url: new URL(`https://example.test/en/imports/${batch.id}?/review`),
    locals: { person: reviewer },
    platform: { env: { DB: db } },
    cookies: { set() {} },
    getClientAddress: () => '127.0.0.1',
  } as never)).rejects.toMatchObject({ status: 303, location: `/en/imports/${batch.id}` })

  expect(await getImport(db, batch.id)).toMatchObject({ total: 2, pending: 0 })
  expect((await openImport(batch.id)).entries).toEqual([])
  expect((await counts(db))['n:review']).toBeUndefined()

  // Unmarking reviewed restores it to pending and ?filter=review.
  const unmarkForm = new FormData()
  unmarkForm.set('entry', String(first))
  unmarkForm.set('reviewed', '0')
  unmarkForm.set('view', 'all')
  await expect(importActions.review({
    request: new Request(`https://example.test/en/imports/${batch.id}?/review`, { method: 'POST', body: unmarkForm }),
    params: { locale: 'en', id: String(batch.id) },
    url: new URL(`https://example.test/en/imports/${batch.id}?/review`),
    locals: { person: reviewer },
    platform: { env: { DB: db } },
    cookies: { set() {} },
    getClientAddress: () => '127.0.0.1',
  } as never)).rejects.toMatchObject({ status: 303, location: `/en/imports/${batch.id}?view=all` })

  expect(await getImport(db, batch.id)).toMatchObject({ total: 2, pending: 1 })
  expect((await openBrowse('?filter=review')).tiles.map(tile => tile.id)).toEqual([first])

  // Reviewing an entry not from an import fails cleanly.
  const regular = await add('⿰水火', null)
  expect(await setEntryReviewed(db, regular, true, { actor: reviewer.id, ip: null })).toEqual({ ok: false, code: 'notImported' })
})

test('hiding, unhiding, merging and unmerging imported records keep import counts accurate', async () => {
  const { db, who, add } = await fixture()
  const batch = await findOrCreateImport(db, 'List B', who)
  const first = await add('⿰山東', batch.id)
  const second = await add('⿱木木', batch.id)
  expect(await getImport(db, batch.id)).toMatchObject({ total: 2, pending: 2 })

  // Hiding a pending record reduces both total and pending; unhiding restores both.
  await setHidden(db, { entry: second }, true, who, 'spam')
  expect(await getImport(db, batch.id)).toMatchObject({ total: 1, pending: 1 })
  expect((await counts(db))['n:review']).toBe(1)

  await setHidden(db, { entry: second }, false, who, 'restored')
  expect(await getImport(db, batch.id)).toMatchObject({ total: 2, pending: 2 })
  expect((await counts(db))['n:review']).toBe(2)

  // Merging second into first reduces total and pending; unmerging restores them.
  expect((await mergeEntry(db, second, first, who, 'dup')).ok).toBe(true)
  expect(await getImport(db, batch.id)).toMatchObject({ total: 1, pending: 1 })
  expect((await counts(db))['n:review']).toBe(1)

  expect(await unmergeEntry(db, second, who)).toBe(true)
  expect(await getImport(db, batch.id)).toMatchObject({ total: 2, pending: 2 })
  expect((await counts(db))['n:review']).toBe(2)
})

test('imports index and detail paginate by cursor and reject malformed parameters', async () => {
  const { db, who, add, openIndex, openImport } = await fixture()
  for (let i = 1; i <= IMPORTS_PAGE + 2; i++) await add('⿰木木', (await findOrCreateImport(db, `Import ${i}`, who)).id)
  const firstImports = await openIndex()
  expect(firstImports.imports).toHaveLength(IMPORTS_PAGE)
  expect(firstImports.next).toBe(3)
  const secondImports = await openIndex(`?after=${firstImports.next}`)
  expect(secondImports.imports.map(item => item.id)).toEqual([2, 1])
  expect(secondImports.next).toBeNull()

  const batch = firstImports.imports[0]
  for (let i = 1; i < IMPORT_ENTRIES_PAGE + 2; i++) await add('⿰山東', batch.id)
  const firstPage = await openImport(batch.id)
  expect(firstPage.entries).toHaveLength(IMPORT_ENTRIES_PAGE)
  expect(firstPage.next).not.toBeNull()
  const secondPage = await openImport(batch.id, `?after=${firstPage.next}`)
  expect(secondPage.entries).toHaveLength(2)
  expect(secondPage.next).toBeNull()

  await expect(openIndex('?after=0')).rejects.toMatchObject({ status: 404 })
  await expect(openIndex('?after=abc')).rejects.toMatchObject({ status: 404 })
  await expect(openImport(9999)).rejects.toMatchObject({ status: 404 })
  await expect(openImport('abc')).rejects.toMatchObject({ status: 404 })
  await expect(openImport(batch.id, '?view=unknown')).rejects.toMatchObject({ status: 404 })
  await expect(openImport(batch.id, '?after=0')).rejects.toMatchObject({ status: 404 })
})

test('every imports query uses its index without temporary sorts or unindexed scans', async () => {
  const { db, raw, who, add } = await fixture()
  const batch = await findOrCreateImport(db, 'Indexed import', who)
  await add('⿰山東', batch.id)

  const statements = [
    listImportsStatement(db, null),
    listImportsStatement(db, 10),
    getImportStatement(db, batch.id),
    importEntriesStatement(db, batch.id, { pendingOnly: true, after: null }),
    importEntriesStatement(db, batch.id, { pendingOnly: true, after: 10 }),
    importEntriesStatement(db, batch.id, { pendingOnly: false, after: null }),
    importEntriesStatement(db, batch.id, { pendingOnly: false, after: 10 }),
    postponedImportEntriesStatement(db, batch.id, { after: null }),
    postponedImportEntriesStatement(db, batch.id, { after: 10 }),
    rejectedImportCountStatement(db, batch.id),
    rejectedImportEntriesStatement(db, batch.id, { after: null }),
    rejectedImportEntriesStatement(db, batch.id, { after: 10 }),
    adjustImportCounts(db, batch.id, 0, -1),
    recountImport(db, batch.id),
  ]

  for (const statement of statements) {
    const { sql, values } = statement as unknown as { sql: string; values: unknown[] }
    const details = (raw.query(`EXPLAIN QUERY PLAN ${sql}`).all(...(values as never[])) as { detail: string }[]).map(row => row.detail)
    const plan = details.join('\n')
    expect(plan).not.toMatch(/TEMP B-TREE/)
    for (const detail of details) expect(detail).not.toMatch(/^SCAN (?!.*USING)/)
  }

  // Verify the partial indexes are actually used in the plans and required by the queries.
  const pendingPlan = (() => {
    const { sql, values } = importEntriesStatement(db, batch.id, { pendingOnly: true }) as unknown as { sql: string; values: unknown[] }
    return (raw.query(`EXPLAIN QUERY PLAN ${sql}`).all(...(values as never[])) as { detail: string }[]).map(row => row.detail).join('\n')
  })()
  expect(pendingPlan).toContain('entries_import_awaiting')
  const allPlan = (() => {
    const { sql, values } = importEntriesStatement(db, batch.id, { pendingOnly: false }) as unknown as { sql: string; values: unknown[] }
    return (raw.query(`EXPLAIN QUERY PLAN ${sql}`).all(...(values as never[])) as { detail: string }[]).map(row => row.detail).join('\n')
  })()
  expect(allPlan).toContain('entries_by_import')
  const rejectedPlan = (() => {
    const { sql, values } = rejectedImportEntriesStatement(db, batch.id) as unknown as { sql: string; values: unknown[] }
    return (raw.query(`EXPLAIN QUERY PLAN ${sql}`).all(...(values as never[])) as { detail: string }[]).map(row => row.detail).join('\n')
  })()
  expect(rejectedPlan).toContain('entries_import_rejected')
  const postponedPlan = (() => {
    const { sql, values } = postponedImportEntriesStatement(db, batch.id) as unknown as { sql: string; values: unknown[] }
    return (raw.query(`EXPLAIN QUERY PLAN ${sql}`).all(...(values as never[])) as { detail: string }[]).map(row => row.detail).join('\n')
  })()
  expect(postponedPlan).toContain('entries_import_postponed')

  for (const [index, pendingOnly] of [['entries_import_awaiting', true], ['entries_by_import', false]] as const) {
    const missing = await fixture()
    const b = await findOrCreateImport(missing.db, 'Drop check', missing.who)
    missing.raw.exec(`DROP INDEX ${index}`)
    expect(() => importEntriesStatement(missing.db, b.id, { pendingOnly })).toThrow(/no such index/)
  }
  {
    const missing = await fixture()
    const b = await findOrCreateImport(missing.db, 'Drop postponed check', missing.who)
    missing.raw.exec('DROP INDEX entries_import_postponed')
    expect(() => postponedImportEntriesStatement(missing.db, b.id)).toThrow(/no such index/)
  }
  {
    const missing = await fixture()
    const b = await findOrCreateImport(missing.db, 'Drop rejected check', missing.who)
    missing.raw.exec('DROP INDEX entries_import_rejected')
    expect(() => rejectedImportEntriesStatement(missing.db, b.id)).toThrow(/no such index/)
    expect(() => rejectedImportCountStatement(missing.db, b.id)).toThrow(/no such index/)
  }
})

test('import review action refuses entries belonging to another import without mutating them', async () => {
  const { db, reviewer, who, add } = await fixture()
  const firstBatch = await findOrCreateImport(db, 'Import One', who)
  const secondBatch = await findOrCreateImport(db, 'Import Two', who)
  const entryId = await add('⿰山東', firstBatch.id)

  const form = new FormData()
  form.set('entry', String(entryId))
  form.set('reviewed', '1')
  await expect(importActions.review({
    request: new Request(`https://example.test/en/imports/${secondBatch.id}?/review`, { method: 'POST', body: form }),
    params: { locale: 'en', id: String(secondBatch.id) },
    url: new URL(`https://example.test/en/imports/${secondBatch.id}?/review`),
    locals: { person: reviewer },
    platform: { env: { DB: db } },
    cookies: { set() {} },
    getClientAddress: () => '127.0.0.1',
  } as never)).rejects.toMatchObject({ status: 404 })

  // The entry in Import One must remain unreviewed with pending count unchanged.
  expect((await getEntry(db, entryId))!.entry.reviewed_at).toBeNull()
  expect(await getImport(db, firstBatch.id)).toMatchObject({ total: 1, pending: 1 })
})

test('concurrent edit and review keep n:review tags and counts consistent', async () => {
  const { db, reviewer, who, add, openBrowse } = await fixture()
  const batch = await findOrCreateImport(db, 'Concurrent Import', who)
  const entryId = await add('⿰山東', batch.id)

  const [editResult, reviewResult] = await Promise.all([
    editEntry(db, entryId, 1, { ...fields('⿰山東'), description: 'Updated note' }, who, 'desc'),
    setEntryReviewed(db, entryId, true, { actor: reviewer.id, ip: null }),
  ])
  expect(editResult.ok).toBe(true)
  expect(reviewResult).toEqual({ ok: true, importId: batch.id })
  expect((await getEntry(db, entryId))!.entry).toMatchObject({ description: 'Updated note' })
  expect((await getEntry(db, entryId))!.entry.reviewed_at).not.toBeNull()
  expect((await openBrowse('?filter=review')).tiles).toEqual([])
  expect((await counts(db))['n:review']).toBeUndefined()
  expect(await getImport(db, batch.id)).toMatchObject({ total: 1, pending: 0 })
})

test('hiding a reviewed or already-merged imported record keeps total and pending accurate', async () => {
  const { db, reviewer, who, add } = await fixture()
  const batch = await findOrCreateImport(db, 'Counter Edge Cases', who)
  const first = await add('⿰山東', batch.id)
  const second = await add('⿱木木', batch.id)
  await setEntryReviewed(db, first, true, { actor: reviewer.id, ip: null })
  expect(await getImport(db, batch.id)).toMatchObject({ total: 2, pending: 1 })

  // Hiding the reviewed record decrements total only, not pending.
  await setHidden(db, { entry: first }, true, who, 'hide reviewed')
  expect(await getImport(db, batch.id)).toMatchObject({ total: 1, pending: 1 })
  await setHidden(db, { entry: first }, false, who, 'unhide reviewed')
  expect(await getImport(db, batch.id)).toMatchObject({ total: 2, pending: 1 })

  // Merging second into first decrements total and pending; hiding the already-merged second does not decrement again.
  expect((await mergeEntry(db, second, first, who, 'dup')).ok).toBe(true)
  expect(await getImport(db, batch.id)).toMatchObject({ total: 1, pending: 0 })
  await setHidden(db, { entry: second }, true, who, 'hide merged')
  expect(await getImport(db, batch.id)).toMatchObject({ total: 1, pending: 0 })
  await setHidden(db, { entry: second }, false, who, 'unhide merged')
  expect(await getImport(db, batch.id)).toMatchObject({ total: 1, pending: 0 })
})

// Runs `change` once, right after the first read whose SQL matches.
function after(db: D1Database, matches: (sql: string) => boolean, change: () => Promise<unknown>) {
  let done = false
  return new Proxy(db, { get(target, key) {
    if (key !== 'prepare') { const value = Reflect.get(target, key); return typeof value === 'function' ? value.bind(target) : value }
    return (sql: string) => {
      const statement = target.prepare(sql)
      if (!matches(sql)) return statement
      return { ...statement, bind: (...values: unknown[]) => {
        const bound = statement.bind(...values)
        return new Proxy(bound, { get(own, name) {
          if (name !== 'first') { const value = Reflect.get(own, name); return typeof value === 'function' ? value.bind(own) : value }
          return async () => { const row = await own.first(); if (!done) { done = true; await change() } return row }
        } })
      } }
    }
  } })
}

test('a record hidden while it is unmerged stays out of the counts of its import', async () => {
  const { db, who, add } = await fixture()
  const batch = await findOrCreateImport(db, 'Hidden meanwhile', who)
  const first = await add('⿰山東', batch.id), second = await add('⿱木木', batch.id)
  expect((await mergeEntry(db, second, first, who, 'dup')).ok).toBe(true)
  const racing = after(db, sql => sql === 'SELECT * FROM entries WHERE id = ?', () => setHidden(db, { entry: second }, true, who, 'hidden meanwhile'))
  expect(await unmergeEntry(racing, second, who)).toBe(false)
  expect(await getImport(db, batch.id)).toMatchObject({ total: 1, pending: 1 })
})

test('a review during a refresh keeps the record out of the review filter', async () => {
  const { db, reviewer, who, add } = await fixture()
  const batch = await findOrCreateImport(db, 'Reviewed meanwhile', who)
  const id = await add('⿰山東', batch.id)
  const racing = after(db, sql => sql === 'SELECT * FROM entries WHERE id = ?', () => setEntryReviewed(db, id, true, { actor: reviewer.id, ip: null }))
  await refresh(racing, id)
  expect((await counts(db))['n:review']).toBeUndefined()
  expect(await getImport(db, batch.id)).toMatchObject({ total: 1, pending: 0 })
})

test('the dataset leaves out the review of an import', async () => {
  const { db, who, add } = await fixture()
  const batch = await findOrCreateImport(db, 'Exported', who)
  await add('⿰山東', batch.id)
  const [entry] = (await exportPage(db, 0, 10)).entries
  expect(entry.ids).toBe('⿰山東')
  for (const key of ['import_id', 'reviewed_at', 'reviewed_by', 'review_rev', 'postponed_at', 'postponed_by', 'postponed_reason', 'postponed_note']) expect(entry).not.toHaveProperty(key)
})

test('authorized reviewers can reject and restore imported records directly from the import page', async () => {
  const { db, raw, reviewer, who, add } = await fixture()
  const moderator = { ...(await createPerson(db, 'sub-mod', 'Mod')), moderator: true }
  raw.prepare("UPDATE people SET role = 'moderator' WHERE id = ?").run(moderator.id)

  const batch = await findOrCreateImport(db, 'Taboo Batch', who)
  const otherBatch = await findOrCreateImport(db, 'Other Batch', who)
  const first = await add('⿰山東', batch.id)
  const second = await add('⿱木木', batch.id)
  const foreign = await add('⿰木木', otherBatch.id)

  const loadAs = (person: unknown, query = '') =>
    importLoad({
      url: new URL(`https://example.test/en/imports/${batch.id}${query}`),
      params: { locale: 'en', id: String(batch.id) },
      locals: { glyphStyle: 'sans', person },
      platform: { env: { DB: db } },
    } as never) as Promise<any>

  const post = (action: 'refuse' | 'restore', person: unknown, fields: Record<string, string>) => {
    const form = new FormData()
    for (const [k, v] of Object.entries(fields)) form.set(k, v)
    return importActions[action]({
      request: new Request(`https://example.test/en/imports/${batch.id}?/${action}`, { method: 'POST', body: form }),
      params: { locale: 'en', id: String(batch.id) },
      url: new URL(`https://example.test/en/imports/${batch.id}?/${action}`),
      locals: { person },
      platform: { env: { DB: db } },
      cookies: { set() {} },
      getClientAddress: () => '127.0.0.1',
    } as never)
  }

  // Unqualified member cannot refuse (canRefuse=false, action returns 403).
  expect((await loadAs(reviewer)).canRefuse).toBe(false)
  await expect(post('refuse', reviewer, { entry: String(first), rev: '1', reason: 'invalid' })).rejects.toMatchObject({ status: 403 })

  // Moderator sees canRefuse=true.
  const initial = await loadAs(moderator)
  expect(initial.canRefuse).toBe(true)
  expect(initial.rejectedCount).toBe(0)

  // Reason 'other' without note returns 400 fail.
  expect(await post('refuse', moderator, { entry: String(first), rev: '1', reason: 'other', note: '   ' })).toMatchObject({
    status: 400,
    data: { error: 'reason', entry: first },
  })

  // Stale rev returns 409 conflict.
  expect(await post('refuse', moderator, { entry: String(first), rev: '99', reason: 'invalid' })).toMatchObject({
    status: 409,
    data: { error: 'conflict', entry: first },
  })

  // Entry from another import batch returns 404.
  await expect(post('refuse', moderator, { entry: String(foreign), rev: '1', reason: 'invalid' })).rejects.toMatchObject({ status: 404 })

  // Refusing first succeeds, updates counts, records revision, and moves it to view=rejected.
  await expect(post('refuse', moderator, { entry: String(first), rev: '1', reason: 'invalid', note: 'Wrong crop', view: 'pending' })).rejects.toMatchObject({
    status: 303,
    location: `/en/imports/${batch.id}`,
  })

  const afterRefuse = await loadAs(moderator)
  expect(afterRefuse.batch).toMatchObject({ total: 1, pending: 1 })
  expect(afterRefuse.rejectedCount).toBe(1)
  expect(afterRefuse.entries.map((e: any) => e.id)).toEqual([second])

  const rejectedTab = await loadAs(moderator, '?view=rejected')
  expect(rejectedTab.view).toBe('rejected')
  expect(rejectedTab.rejected).toHaveLength(1)
  expect(rejectedTab.rejected[0]).toMatchObject({
    id: first,
    reason: 'invalid',
    note: 'Wrong crop',
    retired_by_name: 'Mod',
    canRestore: true,
  })

  // Unqualified reviewer cannot restore.
  expect((await loadAs(reviewer, '?view=rejected')).rejected[0].canRestore).toBe(false)
  await expect(post('restore', reviewer, { entry: String(first) })).rejects.toMatchObject({ status: 403 })

  // Moderator restores first cleanly back into the batch.
  await expect(post('restore', moderator, { entry: String(first) })).rejects.toMatchObject({
    status: 303,
    location: `/en/imports/${batch.id}?view=rejected`,
  })

  const afterRestore = await loadAs(moderator)
  expect(afterRestore.batch).toMatchObject({ total: 2, pending: 2 })
  expect(afterRestore.rejectedCount).toBe(0)
  expect(afterRestore.entries.map((e: any) => e.id)).toEqual([second, first])

  // writeLimitFor guards review, batchReview, postpone, unpostpone, refuse, and restore as EDITS (even with view/after query params).
  for (const query of ['?/review', '?/batchReview', '?/batchReview&view=all', '?/postpone', '?/unpostpone&view=postponed', '?/refuse', '?/refuse&view=all', '?/restore&view=rejected']) {
    expect(writeLimitFor({
      request: new Request(`https://example.test/en/imports/${batch.id}${query}`, { method: 'POST' }),
      url: new URL(`https://example.test/en/imports/${batch.id}${query}`),
      route: { id: '/[locale]/imports/[id]' },
    } as never)).toBe('EDITS')
  }
  expect(writeLimitFor({
    request: new Request(`https://example.test/en/imports/${batch.id}?/unknown`, { method: 'POST' }),
    url: new URL(`https://example.test/en/imports/${batch.id}?/unknown`),
    route: { id: '/[locale]/imports/[id]' },
  } as never)).toBeNull()
})

test('batchReview marks selected entries on the current import as reviewed and ignores foreign entries', async () => {
  const { db, reviewer, who, add } = await fixture()
  const batch = await findOrCreateImport(db, 'Batch Review Import', who)
  const otherBatch = await findOrCreateImport(db, 'Other Import', who)
  const first = await add('⿰山東', batch.id)
  const second = await add('⿱木木', batch.id)
  const third = await add('⿰木木', batch.id)
  const foreign = await add('⿰水火', otherBatch.id)

  const postBatch = (entries: string[], view = 'pending') => {
    const form = new FormData()
    for (const id of entries) form.append('entry', id)
    form.set('view', view)
    return importActions.batchReview({
      request: new Request(`https://example.test/en/imports/${batch.id}?/batchReview`, { method: 'POST', body: form }),
      params: { locale: 'en', id: String(batch.id) },
      url: new URL(`https://example.test/en/imports/${batch.id}?/batchReview`),
      locals: { person: reviewer },
      platform: { env: { DB: db } },
      cookies: { set() {} },
      getClientAddress: () => '127.0.0.1',
    } as never)
  }

  // Empty selection returns 400.
  await expect(postBatch([])).rejects.toMatchObject({ status: 400 })

  // Batch-review first, second, duplicate first, and a foreign entry.
  await expect(postBatch([String(first), String(second), String(first), String(foreign)], 'pending')).rejects.toMatchObject({
    status: 303,
    location: `/en/imports/${batch.id}`,
  })

  expect(await getImport(db, batch.id)).toMatchObject({ total: 3, pending: 1 })
  expect((await getEntry(db, first))!.entry.reviewed_at).not.toBeNull()
  expect((await getEntry(db, second))!.entry.reviewed_at).not.toBeNull()
  expect((await getEntry(db, third))!.entry.reviewed_at).toBeNull()
  // Foreign entry remains untouched.
  expect((await getEntry(db, foreign))!.entry.reviewed_at).toBeNull()
  expect(await getImport(db, otherBatch.id)).toMatchObject({ total: 1, pending: 1 })
  expect((await counts(db))['n:review']).toBe(2)

  // Rate limiter rejects large batch reviews when EDITS allowance is exhausted without mutating.
  const fourth = await add('⿰火水', batch.id)
  const fifth = await add('⿰金木', batch.id)
  const sixth = await add('⿰土水', batch.id)
  const seventh = await add('⿰日月', batch.id)
  let remaining = 1
  const rateForm = new FormData()
  for (const id of [third, fourth, fifth, sixth, seventh]) rateForm.append('entry', String(id))
  await expect(importActions.batchReview({
    request: new Request(`https://example.test/en/imports/${batch.id}?/batchReview`, { method: 'POST', body: rateForm }),
    params: { locale: 'en', id: String(batch.id) },
    url: new URL(`https://example.test/en/imports/${batch.id}?/batchReview`),
    locals: { person: reviewer },
    platform: { env: { DB: db, EDITS: { limit: async () => ({ success: remaining-- > 0 }) } } },
    cookies: { set() {} },
    getClientAddress: () => '127.0.0.1',
  } as never)).rejects.toMatchObject({ status: 429 })
  expect((await getEntry(db, third))!.entry.reviewed_at).toBeNull()
})

test('postponing an imported record tracks reason, excludes it from pending/approved/rejected counts, and supports resume/approve/reject', async () => {
  const { db, raw, reviewer, who, add } = await fixture()
  const moderator = { ...(await createPerson(db, 'sub-mod-p', 'ModP')), moderator: true }
  raw.prepare("UPDATE people SET role = 'moderator' WHERE id = ?").run(moderator.id)

  const batch = await findOrCreateImport(db, 'Postpone Batch', who)
  const otherBatch = await findOrCreateImport(db, 'Other Postpone Batch', who)
  const first = await add('⿰山東', batch.id)
  const second = await add('⿱木木', batch.id)
  const third = await add('⿰木木', batch.id)
  const foreign = await add('⿰水火', otherBatch.id)

  const loadAs = (person: unknown, query = '') =>
    importLoad({
      url: new URL(`https://example.test/en/imports/${batch.id}${query}`),
      params: { locale: 'en', id: String(batch.id) },
      locals: { glyphStyle: 'sans', person },
      platform: { env: { DB: db } },
    } as never) as Promise<any>

  const post = (action: 'postpone' | 'unpostpone' | 'review' | 'refuse', person: unknown, fields: Record<string, string>) => {
    const form = new FormData()
    for (const [k, v] of Object.entries(fields)) form.set(k, v)
    return importActions[action]({
      request: new Request(`https://example.test/en/imports/${batch.id}?/${action}`, { method: 'POST', body: form }),
      params: { locale: 'en', id: String(batch.id) },
      url: new URL(`https://example.test/en/imports/${batch.id}?/${action}`),
      locals: { person },
      platform: { env: { DB: db } },
      cookies: { set() {} },
      getClientAddress: () => '127.0.0.1',
    } as never)
  }

  // Reason 'other' without note fails 400.
  expect(await post('postpone', reviewer, { entry: String(first), reason: 'other', note: '   ' })).toMatchObject({
    status: 400,
    data: { error: 'reason', action: 'postpone', entry: first },
  })

  // Foreign entry returns 404.
  await expect(post('postpone', reviewer, { entry: String(foreign), reason: 'ids_wrong' })).rejects.toMatchObject({ status: 404 })

  // Postpone first with ids_wrong + note.
  await expect(post('postpone', reviewer, { entry: String(first), reason: 'ids_wrong', note: 'Check right component', view: 'pending' })).rejects.toMatchObject({
    status: 303,
    location: `/en/imports/${batch.id}`,
  })

  // Pending view excludes first; approved (total - batch.pending) stays 0; rejected stays 0; postponedCount is 1.
  const pendingView = await loadAs(moderator)
  expect(pendingView.batch).toMatchObject({ total: 3, pending: 3 })
  expect(pendingView.pendingCount).toBe(2)
  expect(pendingView.postponedCount).toBe(1)
  expect(pendingView.rejectedCount).toBe(0)
  expect(pendingView.entries.map((e: any) => e.id)).toEqual([third, second])

  // Postponed view lists first with reason and note.
  const postponedView = await loadAs(moderator, '?view=postponed')
  expect(postponedView.view).toBe('postponed')
  expect(postponedView.entries).toHaveLength(1)
  expect(postponedView.entries[0]).toMatchObject({
    id: first,
    postponed: true,
    postponed_reason: 'ids_wrong',
    postponed_note: 'Check right component',
    awaitingReview: true,
    reviewed: false,
  })

  // All view includes first marked as postponed.
  const allView = await loadAs(moderator, '?view=all')
  expect(allView.entries.find((e: any) => e.id === first)).toMatchObject({ postponed: true, postponed_reason: 'ids_wrong' })

  // Unpostpone returns first to pending view.
  await expect(post('unpostpone', reviewer, { entry: String(first), view: 'postponed' })).rejects.toMatchObject({
    status: 303,
    location: `/en/imports/${batch.id}?view=postponed`,
  })
  expect((await loadAs(moderator)).pendingCount).toBe(3)
  expect((await loadAs(moderator)).postponedCount).toBe(0)

  // Postpone first and second; approve first -> clears postponed; reject second -> drops postponed and increments rejected.
  await expect(post('postpone', reviewer, { entry: String(first), reason: 'unclear_evidence' })).rejects.toMatchObject({ status: 303 })
  await expect(post('postpone', reviewer, { entry: String(second), reason: 'data_wrong', note: 'Bad citation' })).rejects.toMatchObject({ status: 303 })
  expect((await loadAs(moderator)).postponedCount).toBe(2)

  await expect(post('review', reviewer, { entry: String(first), reviewed: '1', view: 'postponed' })).rejects.toMatchObject({
    status: 303,
    location: `/en/imports/${batch.id}?view=postponed`,
  })
  expect((await loadAs(moderator)).postponedCount).toBe(1)
  expect((await getEntry(db, first))!.entry).toMatchObject({ postponed_at: null, postponed_reason: null, postponed_note: null })
  // Cannot postpone an already-reviewed entry.
  expect(await post('postpone', reviewer, { entry: String(first), reason: 'ids_wrong' })).toMatchObject({
    status: 409,
    data: { error: 'conflict', action: 'postpone', entry: first },
  })

  // Rejecting postponed second hides it and drops postponedCount to 0.
  await expect(post('refuse', moderator, { entry: String(second), rev: '1', reason: 'invalid', note: 'Not attested', view: 'postponed' })).rejects.toMatchObject({
    status: 303,
    location: `/en/imports/${batch.id}?view=postponed`,
  })
  const finalView = await loadAs(moderator)
  expect(finalView.postponedCount).toBe(0)
  expect(finalView.rejectedCount).toBe(1)
  expect(finalView.pendingCount).toBe(1)
  expect(finalView.batch).toMatchObject({ total: 2, pending: 1 })
})
