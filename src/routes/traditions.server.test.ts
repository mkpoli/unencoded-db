import { expect, test } from 'bun:test'
import { assertAgentActor, createPerson, resolveAgentActor } from '$lib/server/people'
import { openTestDb } from '$lib/server/testdb'
import { TAG_WINDOW, traditionData, traditionStatement } from '$lib/server/traditions'
import { overlaps } from '$lib/traditions'
import { GET } from './[locale]/traditions/shared.csv/+server'

async function fixture() {
  const { db, raw } = openTestDb()
  const commander = (await createPerson(db)).id
  const { actor } = await resolveAgentActor(db, { agent: 'Test', model: 'fixture', commander })
  await assertAgentActor(db, actor)
  const entry = raw.prepare(`INSERT INTO entries(id, ids, created_by, created_at, updated_at, hidden_at, merged_into)
    VALUES (?, ?, ?, '2026', '2026', ?, ?)`)
  const claim = raw.prepare('INSERT INTO claims(entry_id, position, key, kind, value) VALUES (?, ?, ?, ?, ?)')
  const tags = [['布依字', '毛南土俗字', '古毛南字'], ['布依方塊字', '古壯字', 'nom'], ['sawndip'], ['miao', 'yao'], ['miao', 'yao']]
  tags.forEach((values, index) => {
    const id = index + 1
    entry.run(id, id === 2 ? '=1+1' : null, actor, id === 4 ? 'hidden' : null, id === 5 ? 1 : null)
    values.forEach((tag, i) => claim.run(id, i, 'tag' + i, 'tag', tag))
  })
  claim.run(1, 3, 'reading', 'reading', 'gaul')
  claim.run(1, 4, 'meaning', 'meaning', '貓頭鷹')
  return { raw, db }
}

test('direct overlap counts each record once per pair and excludes withdrawn records', async () => {
  const { db } = await fixture()
  const data = await traditionData(db)
  expect(data.partial).toBeFalse()
  expect(data.records.map(record => record.id)).toEqual([1, 2])
  expect(data.coverage).toEqual([
    { group: 'zhuang', count: 2, both: 0 }, { group: 'bouyei', count: 2, both: 1 },
    { group: 'nom', count: 1, both: 0 }, { group: 'maonan', count: 1, both: 1 },
    { group: 'miao', count: 0, both: 0 }, { group: 'yao', count: 0, both: 0 },
  ])
  const keys = (combined: boolean) => overlaps(data.records, combined).pairs.map(p => p.key)
  expect(keys(false)).toEqual(['bouyei-maonan', 'bouyei-nom', 'zhuang-bouyei', 'zhuang-nom'])
  expect(keys(true)).toEqual(['sawndip-maonan', 'sawndip-nom'])
  expect(overlaps([{ ...data.records[0], tags: ['布依字', 'sawndip'] }], true).shared).toBeEmpty()
})

test('the CSV retains explicit labels and uses the selected grouping', async () => {
  const { db } = await fixture()
  const response = await GET({ platform: { env: { DB: db } }, params: { locale: 'en' }, url: new URL('https://example.org/en/traditions/shared.csv?group=sawndip') } as Parameters<typeof GET>[0])
  expect(response.headers.get('cache-control')).toBe('no-store')
  const csv = await response.text()
  expect(csv.trim().split('\r\n')).toHaveLength(3)
  expect(csv).toContain('sawndip | maonan')
  expect(csv).toContain('布依字')
  expect(csv).toContain("'=1+1")
  expect(csv).toContain('https://example.org/en/R+0001')
})

test('a bounded covering index walk precedes primary key and per-entry lookups', async () => {
  const { db, raw } = await fixture()
  const { sql, values } = traditionStatement(db, 'nom') as unknown as { sql: string; values: (number | string)[] }
  const plan = () => raw.prepare('EXPLAIN QUERY PLAN ' + sql).all(...values).map(row => (row as { detail: string }).detail).join('\n')
  expect(plan()).toContain('SEARCH claims USING COVERING INDEX claims_by_value')
  expect(plan()).toContain('SEARCH e USING INTEGER PRIMARY KEY')
  expect(plan()).toContain('claims_by_entry')
  expect(plan()).not.toMatch(/TEMP B-TREE|SCAN (entries|claims)\b/)
  raw.exec(`WITH RECURSIVE n(i) AS (VALUES(10) UNION ALL SELECT i + 1 FROM n WHERE i < ${TAG_WINDOW + 10})
    INSERT INTO entries(id, created_by, created_at, updated_at) SELECT i, created_by, '2026', '2026' FROM n, entries WHERE entries.id = 3`)
  raw.exec(`INSERT INTO claims(entry_id, position, key, kind, value) SELECT id, 0, 't', 'tag', 'nom' FROM entries WHERE id >= 10`)
  raw.exec(`INSERT INTO claims(entry_id, position, key, kind, value) SELECT MAX(id), 1, 's', 'tag', 'sawndip' FROM entries`)
  const capped = await traditionData(db)
  expect(capped.partial).toBeTrue()
  expect(capped.records.find(r => r.id === TAG_WINDOW + 10)?.tags).toEqual(['nom', 'sawndip'])
  expect(capped.records.find(r => r.id === 1)?.tags).toContain('毛南土俗字')
  expect(capped.sawndip.count).toBe(4)
  const copy = openTestDb().raw
  copy.exec('DROP INDEX claims_by_value')
  expect(() => copy.prepare(sql)).toThrow('claims_by_value')
})
