import { expect, test } from 'bun:test'
import { createEntry, editSighting, getEntry, readSightingFields } from './entries'
import { createPerson } from './people'
import { openTestDb } from './testdb'

test('a save writes only the sources whose record count changed', async () => {
  const { raw, db } = openTestDb()
  const who = { actor: (await createPerson(db)).id, ip: null }
  const seen = (place: string, title: string) => {
    const form = new FormData()
    form.set('place', place)
    form.set('title', title)
    form.set('author', 'Author')
    return readSightingFields(form)
  }
  const record = { radical: null, strokes: null, claims: [], description: null }
  const id = await createEntry(db, record, seen('p. 1', 'Book A'), [], who)
  raw.exec('CREATE TABLE counted(title TEXT); CREATE TRIGGER log_count AFTER UPDATE OF records ON sources BEGIN INSERT INTO counted VALUES (NEW.title); END')
  const written = () => (raw.query('SELECT title FROM counted ORDER BY title').all() as { title: string }[]).map(row => row.title)
  const counts = () => raw.query('SELECT title, records FROM sources ORDER BY title').all()
  const sighting = (await getEntry(db, id))!.sightings[0].id
  expect(await editSighting(db, sighting, 1, seen('p. 2', 'Book A'), null, who, null, id)).toMatchObject({ ok: true })
  expect(written()).toEqual([])
  await createEntry(db, record, seen('p. 3', 'Book A'), [], who)
  expect(written()).toEqual(['Book A'])
  expect(counts()).toEqual([{ title: 'Book A', records: 2 }])
  expect(await editSighting(db, sighting, 2, seen('p. 2', 'Book B'), null, who, null, id)).toMatchObject({ ok: true })
  expect(counts()).toEqual([{ title: 'Book A', records: 1 }, { title: 'Book B', records: 1 }])
})
