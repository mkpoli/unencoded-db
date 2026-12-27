import { expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { newClaim } from '$lib/claims'
import { addSighting, createEntry, editEntry, editSighting, getEntry, getSighting, mergeEntry, setHidden, unmergeEntry, type EntryFields, type SightingFields } from '$lib/server/entries'
import { contributors, contributorsStatement, contributorStanding, createPerson, joinAtlas, LEADERBOARD_KINDS, PEOPLE_PAGES, standingPlaceStatements, startSession, type LeaderboardKind } from '$lib/server/people'
import { d1Over, openTestDb } from '$lib/server/testdb'
import { load } from './+page.server'

const fields: EntryFields = { description: null, radical: null, strokes: null, claims: [newClaim('ids', '⿰木木')] }
const sighting: SightingFields = { place: 'Source', url: null, title: null, source_kind: null, publication_kind: null, volume: null, number: null, author: null, publisher: null, report_date: null, container: null, vias: [], closeness: null, original_date: null, page: null, contexts: null, style: null, types: null, quotes: null, note: null }
const list = async (db: D1Database, query = '', person: { id: string } | null = null) =>
  await load({ params: { locale: 'en' }, url: new URL(`http://localhost/en/u${query}`), locals: { person }, platform: { env: { DB: db } } } as any) as any
const who = (person: { id: string }) => ({ actor: person.id, ip: null })
const shown = async (db: D1Database, query = '') => (await list(db, query)).people.map((person: any) => [person.name, person.total])

test('people are listed by how many changes they made, without those who made none', async () => {
  const { db } = openTestDb()
  const first = await createPerson(db, null, 'First'), second = await createPerson(db, null, 'Second')
  await createPerson(db, null, 'Reader')
  const id = await createEntry(db, fields, sighting, [], who(first))
  await editEntry(db, id, 1, { ...fields, description: 'Later' }, who(second), null)
  expect(await shown(db)).toEqual([['First', 2], ['Second', 1]])
})

test('an anonymous person\'s changes count for the account they sign in to, before and after', async () => {
  const { db } = openTestDb()
  await createPerson(db, 'atlas-1', 'Named')
  const anon = await createPerson(db)
  const id = await createEntry(db, fields, sighting, [], who(anon))
  await joinAtlas(db, anon, 'atlas-1', 'Named', await startSession(db, anon.id))
  expect(await shown(db)).toEqual([['Named', 2]])
  await editEntry(db, id, 1, { ...fields, description: 'Later' }, who(anon), null)
  expect(await shown(db)).toEqual([['Named', 3]])
})

test('only bans and visibility affect inclusion, even for names once used by jobs', async () => {
  const { db, raw } = openTestDb()
  const spammer = await createPerson(db, null, 'Spam'), banned = await createPerson(db, null, 'Banned')
  const maintenance = await createPerson(db, null, 'Catalogue maintenance'), irg = await createPerson(db, null, 'IRG ORT'), moderator = await createPerson(db, null, 'Moderator')
  const hidden = await createEntry(db, fields, sighting, [], who(spammer))
  for (const person of [banned, maintenance, irg, moderator]) await createEntry(db, fields, sighting, [], who(person))
  raw.query("UPDATE people SET banned_at = '2026' WHERE id = ?").run(banned.id)
  await setHidden(db, { entry: hidden }, true, who(moderator), null)
  expect((await shown(db)).sort()).toEqual([['Catalogue maintenance', 2], ['IRG ORT', 2], ['Moderator', 2]])
  expect(await contributorStanding(db, maintenance.id)).toBeTruthy()
})

test('the page number and kind are bounded', async () => {
  const { db } = openTestDb()
  for (const query of ['?page=0', '?page=x', '?page=2', `?page=${PEOPLE_PAGES + 1}`, '?kind=bogus']) {
    await expect(list(db, query)).rejects.toMatchObject({ status: 404 })
  }
  expect((await list(db)).people).toEqual([])
})

test('category tabs rank contributors by each kind of contribution', async () => {
  const { db } = openTestDb()
  const creator = await createPerson(db, null, 'Creator')
  const spotter = await createPerson(db, null, 'Spotter')
  const editor = await createPerson(db, null, 'Editor')
  const curator = await createPerson(db, null, 'Curator')
  const a = await createEntry(db, fields, sighting, [], who(creator))
  const b = await createEntry(db, fields, sighting, [], who(creator))
  await addSighting(db, a, { ...sighting, place: 'Sign 1' }, [], who(spotter))
  await addSighting(db, a, { ...sighting, place: 'Sign 2' }, [], who(spotter))
  await addSighting(db, a, { ...sighting, place: 'Sign 3' }, [], who(spotter))
  await editEntry(db, a, 1, { ...fields, description: 'Edit 1' }, who(editor), null)
  await editEntry(db, a, 2, { ...fields, description: 'Edit 2' }, who(editor), null)
  await mergeEntry(db, b, a, who(curator), null)

  expect(await shown(db, '?kind=records')).toEqual([['Creator', 1]])
  expect(await shown(db, '?kind=evidence')).toEqual([['Spotter', 3], ['Creator', 1]])
  expect(await shown(db, '?kind=edits')).toEqual([['Editor', 2]])
  expect(await shown(db, '?kind=curation')).toEqual([['Curator', 1]])
})

test('daily streaks count consecutive UTC days and expire after a missed day', async () => {
  const { db, raw } = openTestDb()
  const active = await createPerson(db, null, 'Active')
  const yesterday = await createPerson(db, null, 'Yesterday')
  const stale = await createPerson(db, null, 'Stale')
  const entryId = await createEntry(db, fields, sighting, [], who(active))
  // Reset and insert deterministic UTC revision timestamps.
  raw.exec('DELETE FROM revisions; UPDATE people SET changes = 0, records_created = 0, evidence_added = 0, edits_made = 0, curation_actions = 0, streak = 0, last_active_day = NULL')
  const rev = raw.prepare("INSERT INTO revisions(entry_id, kind, rev, snapshot, actor, at) VALUES (?, 'edit', 1, '{}', ?, ?)")
  // Active: 3 consecutive days ending 2026-12-15 (with two edits on one day).
  for (const at of ['2026-12-13T08:00:00.000Z', '2026-12-14T09:00:00.000Z', '2026-12-14T18:00:00.000Z', '2026-12-15T10:00:00.000Z']) rev.run(entryId, active.id, at)
  // Yesterday: 2 consecutive days ending 2026-12-14 (still active on 2026-12-15).
  for (const at of ['2026-12-13T10:00:00.000Z', '2026-12-14T10:00:00.000Z']) rev.run(entryId, yesterday.id, at)
  // Stale: 4 consecutive days ending 2026-12-13 (expired on 2026-12-15).
  for (const at of ['2026-12-10T10:00:00.000Z', '2026-12-11T10:00:00.000Z', '2026-12-12T10:00:00.000Z', '2026-12-13T10:00:00.000Z']) rev.run(entryId, stale.id, at)

  const nowMs = Date.parse('2026-12-15T12:00:00.000Z')
  const board = await contributors(db, 1, 'streak', nowMs)
  expect(board.people.map(p => [p.name, p.total, p.streak])).toEqual([['Active', 3, 3], ['Yesterday', 2, 2]])
  const allBoard = await contributors(db, 1, 'all', nowMs)
  expect(allBoard.people.map(p => [p.name, p.streak])).toContainEqual(['Stale', 0])
  expect(await contributorStanding(db, active.id, 'streak', nowMs)).toMatchObject({ place: 1, total: 3, streak: 3 })
  expect(await contributorStanding(db, yesterday.id, 'streak', nowMs)).toMatchObject({ place: 2, total: 2, streak: 2 })
  expect(await contributorStanding(db, stale.id, 'streak', nowMs)).toMatchObject({ place: null, total: 0, streak: 0 })
})

test('your place reports exact rank across tabs and unranked categories', async () => {
  const { db } = openTestDb()
  const first = await createPerson(db, null, 'First')
  const second = await createPerson(db, null, 'Second')
  const id = await createEntry(db, fields, sighting, [], who(first))
  await editEntry(db, id, 1, { ...fields, description: 'Later' }, who(second), null)

  const secondAll = await list(db, '', second)
  expect(secondAll.mine).toMatchObject({ place: 2, total: 1, changes: 1, edits_made: 1, records_created: 0 })
  const secondRecords = await list(db, '?kind=records', second)
  expect(secondRecords.mine).toMatchObject({ place: null, total: 0, changes: 1 })
  const secondEdits = await list(db, '?kind=edits', second)
  expect(secondEdits.mine).toMatchObject({ place: 1, total: 1 })
})

test('every leaderboard tab and standing query is read from its index alone', () => {
  const indexOf: Record<LeaderboardKind, string> = {
    all: 'people_by_changes',
    records: 'people_by_records',
    evidence: 'people_by_evidence',
    edits: 'people_by_edits',
    curation: 'people_by_curation',
    streak: 'people_by_streak',
  }
  const explain = (raw: Database, statement: D1PreparedStatement) => {
    const { sql, values } = statement as unknown as { sql: string; values: unknown[] }
    return (raw.query(`EXPLAIN QUERY PLAN ${sql}`).all(...(values as never[])) as { detail: string }[]).map(row => row.detail).join('\n')
  }
  for (const kind of LEADERBOARD_KINDS) {
    const index = indexOf[kind]
    const withIndex = openTestDb()
    const listPlan = explain(withIndex.raw, contributorsStatement(withIndex.db, 1, kind))
    expect(listPlan).toMatch(new RegExp(`SEARCH p USING INDEX ${index}`))
    expect(listPlan).not.toMatch(/TEMP B-TREE FOR ORDER BY|SCAN/)

    const standing = standingPlaceStatements(withIndex.db, kind, 5, 'abcdef012345')
    for (const stmt of [standing.ahead, standing.tied]) {
      const plan = explain(withIndex.raw, stmt)
      expect(plan).toMatch(new RegExp(`SEARCH people USING INDEX ${index}`))
      expect(plan).not.toMatch(/SCAN/)
    }

    const withoutIndex = openTestDb()
    withoutIndex.raw.exec(`DROP INDEX ${index}`)
    expect(explain(withoutIndex.raw, contributorsStatement(withoutIndex.db, 1, kind))).toMatch(/TEMP B-TREE FOR ORDER BY/)
  }
})

test('a count reads only the changes of the record it concerns', () => {
  const { raw } = openTestDb()
  const plan = (where: string) => (raw.query(`EXPLAIN QUERY PLAN SELECT account, COUNT(*) FROM visible_revisions WHERE ${where} GROUP BY account`).all() as { detail: string }[]).map(row => row.detail).join('\n')
  expect(plan('id = 1')).toMatch(/SEARCH r USING INTEGER PRIMARY KEY/)
  for (const where of ['entry_id = 1', 'entry_id IN (1, 2)']) {
    expect(plan(where)).toMatch(/SEARCH r USING INDEX revisions_by_entry/)
    expect(plan(where)).not.toMatch(/SCAN/)
  }
})

test('the migrations count changes, breakdowns and streaks already made', async () => {
  const migrations = join(import.meta.dir, '../../../../migrations')
  const names = readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()
  const raw = new Database(':memory:')
  for (const name of names.filter(name => name < '0050')) raw.exec(readFileSync(join(migrations, name), 'utf8'))
  raw.exec(`INSERT INTO people(id, name, created_at) VALUES ('account', 'Account', '2026-12-10'), ('quiet', 'Quiet', '2026-12-10');
    INSERT INTO people(id, name, merged_into, created_at) VALUES ('anon', 'anon-1', 'account', '2026-12-10');
    INSERT INTO entries(id, script, created_by, created_at, updated_at) VALUES (1, 'han', 'anon', '2026-12-10', '2026-12-10');
    INSERT INTO revisions(entry_id, kind, rev, snapshot, actor, at) VALUES
      (1, 'create', 1, '{}', 'anon', '2026-12-10T10:00:00.000Z'),
      (1, 'edit', 2, '{}', 'account', '2026-12-12T10:00:00.000Z'),
      (1, 'edit', 3, '{}', 'account', '2026-12-13T10:00:00.000Z')`)
  for (const name of names.filter(name => name >= '0050')) raw.exec(readFileSync(join(migrations, name), 'utf8'))
  expect(raw.query('SELECT id, changes, records_created, evidence_added, edits_made, curation_actions, streak, last_active_day FROM people ORDER BY id').all()).toEqual([
    { id: 'account', changes: 3, records_created: 1, evidence_added: 0, edits_made: 2, curation_actions: 0, streak: 2, last_active_day: '2026-12-13' },
    { id: 'anon', changes: 0, records_created: 0, evidence_added: 0, edits_made: 0, curation_actions: 0, streak: 0, last_active_day: null },
    { id: 'quiet', changes: 0, records_created: 0, evidence_added: 0, edits_made: 0, curation_actions: 0, streak: 0, last_active_day: null },
  ])
  expect(await shown(d1Over(raw) as any)).toEqual([['Account', 3]])
})

test('the counts and breakdowns stay what a person\'s page shows through hiding, merging and signing in', async () => {
  const { db, raw } = openTestDb()
  const account = await createPerson(db, 'atlas-1', 'Named'), other = await createPerson(db, null, 'Other'), moderator = await createPerson(db, null, 'Moderator')
  const agrees = () => {
    const counted = raw.query('SELECT id, changes AS n, records_created AS rc, evidence_added AS ea, edits_made AS em, curation_actions AS ca FROM people WHERE changes <> 0 OR records_created <> 0 OR evidence_added <> 0 OR edits_made <> 0 OR curation_actions <> 0 ORDER BY id').all()
    expect(counted).toEqual(raw.query(`SELECT account AS id, COUNT(*) AS n,
      SUM(CASE WHEN kind = 'create' THEN 1 ELSE 0 END) AS rc,
      SUM(CASE WHEN kind = 'sighting' THEN 1 ELSE 0 END) AS ea,
      SUM(CASE WHEN kind IN ('edit','revert','sighting_edit') THEN 1 ELSE 0 END) AS em,
      SUM(CASE WHEN kind IN ('merge','unmerge','hide','unhide','redact') THEN 1 ELSE 0 END) AS ca
      FROM visible_revisions GROUP BY account ORDER BY account`).all())
  }
  // A fixed sequence, so that a failure repeats.
  let seed = 7
  const pick = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
  let anon = await createPerson(db)
  const entries: number[] = []
  const merged: number[] = []
  for (let step = 0; step < 400; step++) {
    const actor = who([account, other, anon][pick(3)])
    const id = entries.length ? entries[pick(entries.length)] : 0
    const found = id ? (await getEntry(db, id))! : null
    const evidence = found?.sightings.length ? found.sightings[pick(found.sightings.length)] : null
    const move = pick(9)
    if (!found || move === 0) entries.push(await createEntry(db, fields, sighting, [], actor))
    else if (move === 1) await editEntry(db, id, found.entry.rev, { ...fields, description: `step ${step}` }, actor, null)
    else if (move === 2) await addSighting(db, id, { ...sighting, place: `Step ${step}` }, [], actor)
    else if (move === 3 && evidence) { const held = (await getSighting(db, evidence.id))!; await editSighting(db, evidence.id, held.rev, { ...sighting, note: `step ${step}` }, null, actor, null, id) }
    else if (move === 4) await setHidden(db, { entry: id }, !found.entry.hidden_at, who(moderator), null)
    else if (move === 5 && evidence) await setHidden(db, { entry: id, sighting: evidence.id }, !evidence.hidden_at, who(moderator), null)
    else if (move === 6 && entries.length > 1) { const into = entries[pick(entries.length)]; if ((await mergeEntry(db, id, into, who(moderator), null)).ok) merged.push(id) }
    else if (move === 7 && merged.length) await unmergeEntry(db, merged[pick(merged.length)], who(moderator))
    else if (move === 8 && step % 5 === 0) { await joinAtlas(db, anon, 'atlas-1', 'Named', await startSession(db, anon.id)); anon = await createPerson(db) }
    agrees()
  }
  expect(merged.length).toBeGreaterThan(0)
  expect((raw.query("SELECT COUNT(DISTINCT kind) AS n FROM revisions").get() as { n: number }).n).toBe(8)
})

test('a person who signed in is told apart, without the account itself', async () => {
  const { db } = openTestDb()
  const anon = await createPerson(db, null, 'Anon'), account = await createPerson(db, 'atlas-1', 'Account')
  const id = await createEntry(db, fields, sighting, [], who(anon))
  await editEntry(db, id, 1, { ...fields, description: 'Later' }, who(account), null)
  const { people } = await list(db)
  expect(people.map((person: any) => [person.name, person.atlas])).toEqual([['Anon', 0], ['Account', 1]])
  expect(JSON.stringify(people)).not.toContain('atlas-1')
})
