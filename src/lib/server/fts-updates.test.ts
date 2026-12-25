import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import { ftsUpdates, type HeldDocument } from '../../../scripts/fts-updates'
import type { FtsDocument } from './entries'

const doc = (description: string, comments = ''): FtsDocument => ({ description, claims: '⿰亻龍', sources: "it's; a source", mentions: '', comments })
const read = (db: Database) => db.query<HeldDocument, []>('SELECT rowid AS id, description, claims, sources, mentions, comments FROM entry_fts ORDER BY rowid').all()

function store() {
  const db = new Database(':memory:')
  db.exec(`CREATE TABLE entries(id INTEGER PRIMARY KEY, merged_into INTEGER, hidden_at TEXT);
    INSERT INTO entries(id) VALUES (1), (2), (3);
    CREATE VIRTUAL TABLE entry_fts USING fts5(description, claims, sources, mentions, comments);`)
  return db
}

test('the first run files every record and the next one writes nothing', () => {
  const db = store(), wanted = new Map([[1, doc('one')], [2, doc('two', 'a comment')], [3, doc('three')]])
  const first = ftsUpdates(wanted, read(db))
  expect(first.written).toBe(3)
  db.exec(first.statements.join('\n'))
  expect(read(db)).toEqual([...wanted].map(([id, fields]) => ({ id, ...fields })))
  expect(ftsUpdates(wanted, read(db))).toEqual({ statements: [], written: 0 })
})

test('only a record whose text changed is written again, and the search finds its new text', () => {
  const db = store(), wanted = new Map([[1, doc('one')], [2, doc('two')], [3, doc('three')]])
  db.exec(ftsUpdates(wanted, read(db)).statements.join('\n'))
  wanted.set(2, doc('second'))
  const next = ftsUpdates(wanted, read(db))
  expect(next.written).toBe(1)
  expect(next.statements).toHaveLength(2)
  db.exec(next.statements.join('\n'))
  const found = (text: string) => db.query<{ rowid: number }, [string]>('SELECT rowid FROM entry_fts WHERE entry_fts MATCH ?').all(text).map(row => row.rowid)
  expect(found('second')).toEqual([2])
  expect(found('two')).toEqual([])
})

test('a hidden record loses its row, and one created since the read keeps it', () => {
  const db = store(), wanted = new Map([[1, doc('one')], [2, doc('two')], [3, doc('three')]])
  db.exec(ftsUpdates(wanted, read(db)).statements.join('\n'))
  db.exec("UPDATE entries SET hidden_at = '2026-12-25' WHERE id = 3")
  wanted.delete(3)
  const held = read(db)
  db.exec("INSERT INTO entries(id) VALUES (4); INSERT INTO entry_fts(rowid, description) VALUES (4, 'four')")
  db.exec(ftsUpdates(wanted, held).statements.join('\n'))
  expect(read(db).map(row => row.id)).toEqual([1, 2, 4])
})

test('a row filed by an edit since the read does not stop the run', () => {
  const db = store(), wanted = new Map([[1, doc('one')], [2, doc('two')]])
  const { statements } = ftsUpdates(wanted, read(db))
  db.exec("INSERT INTO entry_fts(rowid, description) VALUES (1, 'edited meanwhile')")
  db.exec(statements.join('\n'))
  expect(read(db).map(row => row.id)).toEqual([1, 2])
})
