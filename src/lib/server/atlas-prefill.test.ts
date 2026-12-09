import { expect, test } from 'bun:test'
import { newClaim } from '$lib/claims'
import { recordCode } from '$lib/code'
import { DEFAULT_ATLAS_ORIGIN, type AtlasClient, type AtlasCropDetail, type AtlasListingItem } from './atlas-evidence'
import { loadAtlasPrefill } from './atlas-prefill'
import { createEntry, type EntryFields, type SightingFields } from './entries'
import { createPerson } from './people'
import { openTestDb } from './testdb'

const baseSighting: SightingFields = {
  place: 'Test book',
  url: 'https://example.org/source',
  title: 'Test book',
  author: null,
  publisher: null,
  report_date: null,
  container: null,
  source_kind: null,
  publication_kind: null,
  volume: null,
  number: null,
  vias: [],
  original_date: null,
  page: null,
  contexts: null,
  style: null,
  types: null,
  note: null,
  quotes: null,
  closeness: null,
}

const entryOf = (claims: EntryFields['claims']): EntryFields => ({
  description: null,
  radical: null,
  strokes: null,
  glyph: null,
  claims,
})

function mockClient(crops: Record<string, AtlasCropDetail>, listed: Record<string, AtlasListingItem[]> = {}): AtlasClient {
  return {
    origin: DEFAULT_ATLAS_ORIGIN,
    async listCheckedCrops(codePoint) { return listed[codePoint] ?? [] },
    async getCrop(cropId) { return crops[cropId] ?? null },
    async fetchImage() { return null },
  }
}

test('loadAtlasPrefill returns null when neither atlas_ids nor atlas_crop is given', async () => {
  const { db } = openTestDb()
  expect(await loadAtlasPrefill(db, {}, {})).toBeNull()
})

test('loadAtlasPrefill maps crop citation, via, open-licence image, grapheme, and detects existing record', async () => {
  const { db } = openTestDb()
  const human = await createPerson(db, null, 'Human')
  const existingId = await createEntry(db, entryOf([newClaim('ids', '⿰月兊')]), baseSighting, [], { actor: human.id, ip: null })

  const client = mockClient({
    '3dh00001': {
      id: '3dh00001',
      state: 'checked',
      document: 'hk:book1',
      source: { title: '說文解字', author: '許慎', page: 12, record_url: 'https://example.org/book1' },
      year: 1700,
      style: 'regular',
      written_character: '⿰月兊',
      licence: 'CC0-1.0',
      context_image: '/atlas/media/ctx-1.webp',
      image: '/atlas/media/crop-1.webp',
    },
  })

  const prefill = await loadAtlasPrefill(
    db,
    { ATLAS_ORIGIN: DEFAULT_ATLAS_ORIGIN },
    { ids: '⿰月兊', crop: '3dh00001', grapheme: '脫' },
    client,
  )
  expect(prefill).not.toBeNull()
  expect(prefill!.ids).toBe('⿰月兊')
  expect(prefill!.grapheme).toBe('脫')
  expect(prefill!.existingCode).toBe(recordCode(existingId))
  expect(prefill!.sighting?.title).toBe('說文解字')
  expect(prefill!.sighting?.vias?.some(v => v.url === 'https://glyphatlas.org/crop/3dh00001')).toBe(true)
  expect(prefill!.pictures).toEqual(['https://glyphatlas.org/atlas/media/ctx-1.webp'])
})

test('loadAtlasPrefill picks the best checked crop when only atlas_ids is provided and skips restricted images', async () => {
  const { db } = openTestDb()
  const client = mockClient(
    {
      'c-1': {
        id: 'c-1',
        state: 'checked',
        document: 'hk:b1',
        source: '古辭書',
        year: 1620,
        licence: 'restricted',
        image: '/atlas/media/crop-1.webp',
      },
    },
    {
      'U+2FF1-U+8279-U+20089': [
        { id: 'c-1', state: 'checked', document: 'hk:b1', year: 1620, origin: 'local' },
      ],
    },
  )

  const prefill = await loadAtlasPrefill(db, { ATLAS_ORIGIN: DEFAULT_ATLAS_ORIGIN }, { ids: '⿱艹𠂉' }, client)
  expect(prefill).not.toBeNull()
  expect(prefill!.ids).toBe('⿱艹𠂉')
  expect(prefill!.existingCode).toBeNull()
  expect(prefill!.sighting?.title).toBe('古辭書')
  expect(prefill!.pictures).toEqual([])
})

test('loadAtlasPrefill falls back to query IDS when Glyph Atlas is unreachable', async () => {
  const { db } = openTestDb()
  const broken: AtlasClient = {
    origin: DEFAULT_ATLAS_ORIGIN,
    async listCheckedCrops() { throw new Error('network down') },
    async getCrop() { throw new Error('network down') },
    async fetchImage() { return null },
  }
  const prefill = await loadAtlasPrefill(db, { ATLAS_ORIGIN: DEFAULT_ATLAS_ORIGIN }, { ids: '⿰水金', crop: 'bad' }, broken)
  expect(prefill).toEqual({
    ids: '⿰水金',
    grapheme: null,
    existingCode: null,
    sighting: null,
    pictures: [],
  })
})
