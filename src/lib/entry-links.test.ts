import { expect, test } from 'bun:test'
import { applyDraftToSightings, detectBatchCycles, initialLinkDraft, sortSightingsChronologically } from './entry-links'
import { buildEntryStemma } from './stemma'
import type { Sighting } from './server/entries'

const sighting = (id: number, overrides: Partial<Sighting> = {}): Sighting => ({
  id,
  entry_id: 1,
  first_entry: 1,
  source_id: id,
  rev: 1,
  place: `Place ${id}`,
  url: `https://example.test/${id}`,
  title: `Work ${id}`,
  author: null,
  publisher: null,
  report_date: null,
  container: null,
  source_kind: null, publication_kind: null, volume: null, number: null,
  original_date: null,
  page: null,
  contexts: null,
  style: null,
  closeness: null,
  types: null,
  note: null,
  quotes: null,
  hidden_at: null,
  removed_by: null,
  created_by: 'u1',
  created_at: '2026',
  updated_at: '2026',
  media: [],
  vias: [],
  cites: [],
  cited_by: [],
  ...overrides,
})

test('sortSightingsChronologically orders earliest first, respects closeness, and places undated last', () => {
  const list = [
    sighting(1, { report_date: null }),
    sighting(2, { report_date: '1990', original_date: '1666', closeness: 'secondary_cited' }),
    sighting(3, { report_date: '1716' }),
    sighting(4, { report_date: '1666' }),
  ]
  // Sighting 2 has closeness 'secondary_cited' so original_date (1666) is not treated as the witness date; it sorts by 1990.
  expect(sortSightingsChronologically(list).map(s => s.id)).toEqual([4, 3, 2, 1])
})

test('detectBatchCycles distinguishes DAGs from self-loops, 2-cycles, and longer cycles', () => {
  expect(detectBatchCycles(new Map([[3, [2]], [2, [1]], [1, []]]))).toBe(false)
  expect(detectBatchCycles(new Map([[1, [1]]]))).toBe(true)
  expect(detectBatchCycles(new Map([[1, [2]], [2, [1]]]))).toBe(true)
  expect(detectBatchCycles(new Map([[1, [2]], [2, [3]], [3, [1]]]))).toBe(true)
})

test('applyDraftToSightings updates live Stemma preview while preserving unseen stubs', () => {
  const s1 = sighting(1, { title: '字彙補', report_date: '1666', cites: [{ kind: 'quotes', sighting: null, url: null, title: '龍龕手鑑', author: null, publisher: null, report_date: '997', container: null, source_kind: null, publication_kind: null, volume: null, number: null, quote: '見《龍龕》', note: null, source_id: 99, status: 'unseen', target: null }] })
  const s2 = sighting(2, { title: '康熙字典', report_date: '1716' })
  const s3 = sighting(3, { title: '漢語大字典', report_date: '1990' })
  const draft = initialLinkDraft([s1, s2, s3])
  draft[2].edges[1] = { kind: 'quotes', note: '' }
  draft[3].edges[2] = { kind: 'edition', note: '' }

  const preview = applyDraftToSightings([s1, s2, s3], draft)
  // Unseen stub on s1 preserved alongside new witness links.
  expect(preview[0].cites).toHaveLength(1)
  expect(preview[0].cites[0].status).toBe('unseen')
  const graph = buildEntryStemma(1, preview)
  expect(graph).not.toBeNull()
  expect(graph!.edges).toHaveLength(3)
  expect(graph!.edges.map(e => `${e.from}->${e.to}:${e.kind}`).sort()).toEqual([
    's:1->s:2:quotes',
    's:2->s:3:edition',
    'u:99->s:1:quotes',
  ])
})
