import { expect, test } from 'bun:test'
import { addSighting, createEntry, editEntry, editSighting, getEntry, mergeEntry, readSightingFields, setHidden } from './entries'
import { addComment, setCommentHidden } from './comments'
import { abstractStructureRows, partRowsOf } from '../structure'
import { prepareDates } from './date-readings'
import { openTestDb } from './testdb'
import { createPerson } from './people'
import { newClaim } from '../claims'

const wanli = '明萬曆34年'
const reply = (answer: (url: URL) => string) => (async (url: string) => new Response(answer(new URL(url)))) as typeof fetch

test('scoped prepareDates repair updates only affected entries and keeps unaffected entries untouched', async () => {
  const { raw, db } = openTestDb()
  const person = await createPerson(db)
  const who = { actor: person.id, ip: null }
  const blank = { radical: null, strokes: null, claims: [], description: null }

  // Entry A has a failed/null date transcription + a fallback report_date (1935).
  raw.prepare('INSERT INTO date_readings VALUES (?, NULL)').run(wanli)
  const formA = new FormData()
  formA.set('place', 'Book A')
  formA.set('original_date', wanli)
  formA.set('report_date', '1935')
  const entryA = await createEntry(db, blank, readSightingFields(formA), [], who)

  // Entry B is completely unrelated (1950).
  const formB = new FormData()
  formB.set('place', 'Book B')
  formB.set('report_date', '1950')
  const entryB = await createEntry(db, blank, readSightingFields(formB), [], who)

  expect((await getEntry(db, entryA))!.entry.first_year).toBe('1935')
  expect((await getEntry(db, entryB))!.entry.first_year).toBe('1950')

  const recovered = await prepareDates(
    db,
    [wanli],
    reply(url => url.searchParams.get('ocal') === '1005.1' ? '明 神宗 萬曆34年丙午 1月1日' : '1606-02-07 // 1607-01-27'),
  )
  expect(recovered.reindex.length).toBeGreaterThan(0)
  await db.batch([...recovered.save, ...recovered.reindex])

  expect((await getEntry(db, entryA))!.entry.first_year).toBe('1606')
  expect((await getEntry(db, entryB))!.entry.first_year).toBe('1950')
  expect(raw.query("SELECT tag, n FROM tag_counts WHERE tag GLOB 'y:*' ORDER BY tag").all()).toEqual([
    { tag: 'y:1600', n: 1 },
    { tag: 'y:1950', n: 1 },
  ])
  expect(raw.query("SELECT entry_id, tag FROM entry_tags WHERE tag GLOB 'y:*' ORDER BY entry_id, tag").all()).toEqual([
    { entry_id: entryA, tag: 'y:1600' },
    { entry_id: entryB, tag: 'y:1950' },
  ])
})

test('reindex skips entry_fts and t:* tag rewrites when unchanged, and diffs t:* tags when edited', async () => {
  const { raw, db } = openTestDb()
  const person = await createPerson(db)
  const who = { actor: person.id, ip: null }
  raw.prepare("INSERT OR IGNORE INTO tags(name, type, position) VALUES ('tag-a', 'topic', 1), ('tag-b', 'topic', 2)").run()

  const form = new FormData()
  form.set('place', 'Book')
  form.set('report_date', '1935')
  const claimsA = [newClaim('tag', 'tag-a')]
  const entryId = await createEntry(db, { radical: '木', strokes: 4, claims: claimsA, description: 'Initial note' }, readSightingFields(form), [], who)

  const seenSql: string[] = []
  const origBatch = db.batch.bind(db)
  db.batch = async statements => {
    for (const s of statements) seenSql.push((s as unknown as { sql: string }).sql)
    return origBatch(statements)
  }

  // Edit a non-FTS, non-tag field (strokes 4 -> 5): entry_fts must not be rewritten, and t:* counts must stay 1.
  const beforeChanges = (raw.query('SELECT total_changes() AS n').get() as { n: number }).n
  expect(await editEntry(db, entryId, 1, { radical: '木', strokes: 5, claims: claimsA, description: 'Initial note' }, who, null)).toMatchObject({ ok: true })
  const afterChanges = (raw.query('SELECT total_changes() AS n').get() as { n: number }).n

  expect(seenSql.some(sql => sql.includes('entry_fts'))).toBe(false)
  expect(raw.query("SELECT tag, n FROM tag_counts WHERE tag = 't:tag-a'").get()).toEqual({ tag: 't:tag-a', n: 1 })
  // Only entries UPDATE + revisions INSERT + people counter updates (no FTS / t:* churn).
  expect(afterChanges - beforeChanges).toBeLessThan(15)

  // Now swap tag-a -> tag-b: tag_counts and entry_tags must diff cleanly.
  const claimsB = [newClaim('tag', 'tag-b')]
  expect(await editEntry(db, entryId, 2, { radical: '木', strokes: 5, claims: claimsB, description: 'Initial note' }, who, null)).toMatchObject({ ok: true })
  expect(raw.query("SELECT tag FROM entry_tags WHERE entry_id = ? AND tag >= 't:' AND tag < 't;' ORDER BY tag").all(entryId)).toEqual([{ tag: 't:tag-b' }])
  expect(raw.query("SELECT tag, n FROM tag_counts WHERE tag IN ('t:tag-a', 't:tag-b') ORDER BY tag").all()).toEqual([
    { tag: 't:tag-a', n: 0 },
    { tag: 't:tag-b', n: 1 },
  ])
})

test('a record is saved without word rows, and one that still holds them loses them on its next edit', async () => {
  const { raw, db } = openTestDb()
  const who = { actor: (await createPerson(db)).id, ip: null }
  const form = new FormData()
  form.set('place', 'Book')
  const record = { radical: null, strokes: null, claims: [newClaim('ids', '⿰亻木')], description: 'A note on 休' }
  const id = await createEntry(db, record, readSightingFields(form), [], who)
  const words = () => raw.query("SELECT tag FROM entry_tags WHERE tag GLOB 'w:*'").all()
  expect(words()).toEqual([])
  raw.query("INSERT INTO entry_tags(tag, entry_id) VALUES ('w:note', ?), ('w:休', ?)").run(id, id)
  expect(await editEntry(db, id, 1, { ...record, strokes: 6 }, who, null)).toMatchObject({ ok: true })
  expect(words()).toEqual([])
  expect(raw.query("SELECT tag FROM entry_tags WHERE tag = 'p:木'").all()).toEqual([{ tag: 'p:木' }])
  expect(raw.query("SELECT rowid AS id FROM entry_fts WHERE entry_fts MATCH '休'").all()).toEqual([{ id }])
})

test('every save leaves the rows a search reads: full text in the same batch, part rows of every description, exact counts', async () => {
  const { raw, db } = openTestDb()
  const who = { actor: (await createPerson(db)).id, ip: null }
  const evidence = (place: string, via: string, cite?: string) => {
    const form = new FormData()
    for (const [name, value] of Object.entries({ place, title: 'Book', report_date: '1935', via_title: via, via_author: 'Poster', ...(cite ? { cite_kind: 'follows', cite_title: cite, cite_author: 'Elder' } : {}) })) form.set(name, value)
    return readSightingFields(form)
  }
  const finds = (word: string) => (raw.query('SELECT rowid AS id FROM entry_fts WHERE entry_fts MATCH ? ORDER BY rowid').all(word) as { id: number }[]).map(row => row.id)
  // The batches that write the journal, and whether each also writes the full text.
  const batches: boolean[] = [], send = db.batch.bind(db)
  db.batch = async statements => {
    const sql = statements.map(statement => (statement as unknown as { sql: string }).sql)
    if (sql.some(text => /^INSERT INTO revisions\(entry_id, (sighting_id, )?kind, rev, snapshot, (summary, )?actor, (agent, )?at, ip_hash\)/.test(text))) batches.push(sql.some(text => /^(INSERT INTO|DELETE FROM) entry_fts/.test(text)))
    return send(statements)
  }
  const saved = () => {
    const journal = batches.splice(0)
    expect(journal.length).toBeGreaterThan(0)
    expect(journal).not.toContain(false)
    counted()
  }
  const counted = () => {
    const held = raw.query("SELECT tag, count(*) AS n FROM entry_tags WHERE tag NOT GLOB '[wp]:*' GROUP BY tag ORDER BY tag").all()
    expect(raw.query('SELECT tag, n FROM tag_counts WHERE n != 0 ORDER BY tag').all()).toEqual(held)
  }
  const parts = (id: number) => (raw.query("SELECT tag FROM entry_tags WHERE entry_id = ? AND tag GLOB 'p:*' ORDER BY tag").all(id) as { tag: string }[]).map(row => row.tag).sort()
  const partsOf = (...ids: string[]) => [...new Set(ids.flatMap(value => [...partRowsOf(value), ...abstractStructureRows(value)]))].sort()
  const record = (description: string, ...ids: string[]) => ({ radical: null, strokes: null, description, claims: ids.map(value => newClaim('ids', value)) })

  const id = await createEntry(db, record('firstnote', '⿰亻木', '⿱艹日'), evidence('firstplace', 'firstpost', 'firstcited'), [], who)
  saved()
  for (const word of ['firstnote', 'firstplace', 'firstpost', 'firstcited']) expect(finds(word)).toEqual([id])
  expect(parts(id)).toEqual(partsOf('⿰亻木', '⿱艹日'))

  // A record saved while word rows were still written loses them and keeps every other row.
  raw.query("INSERT INTO entry_tags(tag, entry_id) VALUES ('w:firstnote', ?)").run(id)
  expect(await editEntry(db, id, 1, record('secondnote', '⿰亻木', '⿰氵水'), who, null)).toMatchObject({ ok: true })
  saved()
  expect(raw.query("SELECT tag FROM entry_tags WHERE tag GLOB 'w:*'").all()).toEqual([])
  expect([finds('firstnote'), finds('secondnote')]).toEqual([[], [id]])
  expect(parts(id)).toEqual(partsOf('⿰亻木', '⿰氵水'))

  const first = (await getEntry(db, id))!.sightings[0].id
  expect(await editSighting(db, first, 1, evidence('secondplace', 'secondpost', 'secondcited'), null, who, null, id)).toMatchObject({ ok: true })
  saved()
  for (const word of ['firstplace', 'firstpost', 'firstcited']) expect(finds(word)).toEqual([])
  for (const word of ['secondplace', 'secondpost', 'secondcited']) expect(finds(word)).toEqual([id])

  await addSighting(db, id, evidence('thirdplace', 'thirdpost'), [], who)
  saved()
  expect(finds('thirdpost')).toEqual([id])
  const added = (await getEntry(db, id))!.sightings.find(row => row.id !== first)!.id
  await setHidden(db, { entry: id, sighting: added }, true, who, null)
  saved()
  expect(finds('thirdplace')).toEqual([])

  const comment = await addComment(db, { entry: id }, 'remarkable', who)
  expect(finds('remarkable')).toEqual([id])
  await setCommentHidden(db, id, comment, true, who.actor)
  expect(finds('remarkable')).toEqual([])

  const other = await createEntry(db, record('othernote', '⿰女子'), evidence('otherplace', 'otherpost'), [], who)
  saved()
  expect(await mergeEntry(db, other, id, who, null)).toMatchObject({ ok: true })
  counted()
  expect([finds('otherplace'), parts(other)]).toEqual([[id], []])
  expect(parts(id)).toEqual(partsOf('⿰亻木', '⿰氵水', '⿰女子'))
  await setHidden(db, { entry: id }, true, who, null)
  counted()
  expect([finds('secondnote'), parts(id)]).toEqual([[], []])
})

test('revision_agent triggers skip redundant rewrites on bulk insert and actor updates while preserving identical DB state', async () => {
  const { raw, db } = openTestDb()
  raw.exec(`
    INSERT INTO people(id, name, created_at, agent) VALUES
      ('human1', 'Human 1', '2026-01-01', 0),
      ('human2', 'Human 2', '2026-01-01', 0),
      ('agent1', 'Agent 1', '2026-01-01', 1),
      ('agent2', 'Agent 2', '2026-01-01', 1);
    INSERT INTO entries(id, created_by, created_at, updated_at) VALUES (1, 'agent1', '2026-01-01', '2026-01-01');
  `)
  const changes = () => (raw.query('SELECT total_changes() AS n').get() as { n: number }).n

  // 1) Bulk INSERT supplying agent = 1 for an agent actor skips revision_agent_insert
  //    (2 changes: revisions INSERT + people count_change; without the guard it was 3).
  let before = changes()
  raw.run("INSERT INTO revisions(entry_id, kind, rev, snapshot, actor, agent, at) VALUES (1, 'create', 1, '{}', 'agent1', 1, '2026-01-01')")
  const withAgentChanges = changes() - before
  expect(withAgentChanges).toBe(2)

  // 2) Legacy INSERT omitting agent for an agent actor still sets agent = 1 via trigger (+1 extra UPDATE).
  before = changes()
  raw.run("INSERT INTO revisions(entry_id, kind, rev, snapshot, actor, at) VALUES (1, 'edit', 2, '{}', 'agent1', '2026-01-01')")
  expect(changes() - before).toBe(withAgentChanges + 1)

  // 3) Incorrect agent = 1 supplied for a human actor is still normalized to 0 by the trigger.
  raw.run("INSERT INTO revisions(entry_id, kind, rev, snapshot, actor, agent, at) VALUES (1, 'edit', 3, '{}', 'human1', 1, '2026-01-01')")
  expect((raw.query('SELECT agent FROM revisions WHERE rev = 3').get() as { agent: number }).agent).toBe(0)

  // 4) UPDATE actor between two agents (both agent = 1) skips redundant rewrite (1 change, not 2).
  before = changes()
  raw.run("UPDATE revisions SET actor = 'agent2' WHERE rev = 1")
  expect(changes() - before).toBe(1)

  // 5) UPDATE actor from human -> agent updates agent to 1 (2 changes: UPDATE actor + trigger UPDATE agent).
  before = changes()
  raw.run("UPDATE revisions SET actor = 'agent2' WHERE rev = 3")
  expect(changes() - before).toBe(2)

  // 6) Final DB state & partial indexes match expectations identically.
  expect(raw.query('SELECT rev, actor, agent FROM revisions ORDER BY rev').all()).toEqual([
    { rev: 1, actor: 'agent2', agent: 1 },
    { rev: 2, actor: 'agent1', agent: 1 },
    { rev: 3, actor: 'agent2', agent: 1 },
  ])
  expect((raw.query('SELECT count(*) AS n FROM revisions INDEXED BY revisions_by_agents WHERE agent = 1').get() as { n: number }).n).toBe(3)
  expect((raw.query('SELECT count(*) AS n FROM revisions INDEXED BY revisions_by_people WHERE agent = 0').get() as { n: number }).n).toBe(0)

  // 7) createEntry by an agent actor writes agent = 1 directly on both create & sighting revisions
  //    with the exact same row-write count as a human actor (zero redundant trigger rewrites).
  const formA = new FormData()
  formA.set('place', 'Book A')
  before = changes()
  const agentEntry = await createEntry(db, { radical: null, strokes: null, claims: [], description: 'Agent entry' }, readSightingFields(formA), [], { actor: 'agent1', ip: null })
  const agentCreateChanges = changes() - before

  const formB = new FormData()
  formB.set('place', 'Book B')
  before = changes()
  const humanEntry = await createEntry(db, { radical: null, strokes: null, claims: [], description: 'Human entry' }, readSightingFields(formB), [], { actor: 'human1', ip: null })
  const humanCreateChanges = changes() - before

  expect(agentCreateChanges).toBe(humanCreateChanges)
  expect(raw.query('SELECT kind, actor, agent FROM revisions WHERE entry_id = ? ORDER BY id').all(agentEntry)).toEqual([
    { kind: 'create', actor: 'agent1', agent: 1 },
    { kind: 'sighting', actor: 'agent1', agent: 1 },
  ])
  expect(raw.query('SELECT kind, actor, agent FROM revisions WHERE entry_id = ? ORDER BY id').all(humanEntry)).toEqual([
    { kind: 'create', actor: 'human1', agent: 0 },
    { kind: 'sighting', actor: 'human1', agent: 0 },
  ])
})
