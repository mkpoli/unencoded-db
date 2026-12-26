import { expect, test } from 'bun:test'
import { foundPageStatement, foundStatements, listStatement, totalStatement, type Listing } from './entries'
import { openTestDb } from './testdb'

type Prepared = { sql: string; values: unknown[] }

test('a search reads each full-text match once, not once for every record it tests', () => {
  const { raw, db } = openTestDb()
  const fullText = raw.query("SELECT name FROM sqlite_master WHERE name = 'entry_fts'").get()
  expect(fullText).not.toBeNull()
  const listings: Listing[] = [
    { query: 'kyoto' },
    { query: 'kyoto', filter: 'variant', within: ['glyphwiki'], without: ['zitools'] },
    { query: 'kyoto', decade: '1930', order: 'random', seed: 7 },
    { query: '百', filter: 'homograph' },
    { query: '木 口', decade: '1930' },
    { query: '亻 kyoto', order: 'latest' },
  ]
  for (const listing of listings) {
    const from = { tag: 'all', size: 1000 }
    const statements = [
      listStatement(db, listing),
      foundPageStatement(db, listing, from),
      totalStatement(db, listing, from),
      ...foundStatements(db, listing, from, 50)!,
    ] as unknown as Prepared[]
    expect(statements).toHaveLength(4)
    for (const { sql, values } of statements) {
      const plan = raw.query(`EXPLAIN QUERY PLAN ${sql}`).all(...(values as never[])) as { id: number; parent: number; detail: string }[]
      const matches = plan.filter(row => /entry_fts VIRTUAL TABLE/.test(row.detail))
      expect(matches.length).toBeGreaterThan(0)
      for (const match of matches) {
        const holder = plan.find(row => row.id === match.parent)?.detail ?? ''
        expect(holder).toMatch(/^LIST SUBQUERY/)
      }
    }
  }
})
