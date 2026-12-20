import { describe, expect, test } from 'bun:test'
import { newClaim } from './claims'
import { translate } from './i18n'
import { changedEntryLabels, diffEntry, diffSighting, diffText, type FormatContext } from './revision-diff'
import type { EntryFields, SightingFields } from './server/entries'

const ctx: FormatContext = {
  locale: 'en',
  t: (key, values) => translate('en', key, values),
  labels: new Map([
    ['hanzi', '漢字'],
    ['dialect', '方言字'],
  ]),
}

const emptyEntry: EntryFields = { description: null, radical: null, strokes: null, claims: [] }
const emptySighting: SightingFields = {
  place: 'Source',
  url: null,
  title: null,
  author: null,
  publisher: null,
  report_date: null,
  container: null,
  source_kind: null,
  publication_kind: null,
  volume: null,
  number: null,
  vias: [],
  closeness: null,
  original_date: null,
  page: null,
  contexts: null,
  style: null,
  types: null,
  quotes: null,
  note: null,
  location: null,
  lat: null,
  lng: null,
}

describe('diffText', () => {
  test('highlights a single-character CJK edit inline', () => {
    expect(diffText('在江西抚州方言里读ha', '在江西抚州方言中读ha')).toEqual([
      { kind: 'same', text: '在江西抚州方言' },
      { kind: 'del', text: '里' },
      { kind: 'add', text: '中' },
      { kind: 'same', text: '读ha' },
    ])
  })

  test('highlights word-level Latin edits', () => {
    expect(diffText('old quick brown fox', 'old fast brown fox')).toEqual([
      { kind: 'same', text: 'old ' },
      { kind: 'del', text: 'quick' },
      { kind: 'add', text: 'fast' },
      { kind: 'same', text: ' brown fox' },
    ])
  })

  test('handles empty strings and identical strings', () => {
    expect(diffText('same', 'same')).toEqual([{ kind: 'same', text: 'same' }])
    expect(diffText('', 'added')).toEqual([{ kind: 'add', text: 'added' }])
    expect(diffText('gone', '')).toEqual([{ kind: 'del', text: 'gone' }])
  })
})

describe('diffEntry', () => {
  test('surfaces only layout adjustment when tags are merely reordered (R+2012 case)', () => {
    const idsKey = 'aaaaaaaa'
    const meaningKey = 'bbbbbbbb'
    const readingKey = 'cccccccc'
    const before: EntryFields = {
      description: '呢喃花在知乎回答中说',
      radical: null,
      strokes: null,
      claims: [
        newClaim('ids', '⿺⿱𣅀九⿱不出', null, { key: idsKey }),
        newClaim('meaning', '惊讶', null, { key: meaningKey, sightings: [10028] }),
        newClaim('reading', 'ha', { doculect: 'gan' }, { key: readingKey, sightings: [10028], under: [meaningKey] }),
        newClaim('tag', 'dialect', null, { key: 'dddddddd' }),
        newClaim('tag', 'hanzi', null, { key: 'eeeeeeee' }),
      ],
    }
    const after: EntryFields = {
      description: '呢喃花在知乎回答中说',
      radical: null,
      strokes: null,
      claims: [
        newClaim('ids', '⿺⿱𣅀九⿱不出', { layout: { '1': [0, 0, 1, 1] } }, { key: idsKey }),
        newClaim('meaning', '惊讶', null, { key: meaningKey, sightings: [10028] }),
        newClaim('reading', 'ha', { doculect: 'gan' }, { key: readingKey, sightings: [10028], under: [meaningKey] }),
        newClaim('tag', 'hanzi', null, { key: 'eeeeeeee' }),
        newClaim('tag', 'dialect', null, { key: 'dddddddd' }),
      ],
    }

    const changes = diffEntry(before, after, ctx)
    expect(changes).toHaveLength(1)
    expect(changes[0]).toMatchObject({
      kind: 'claims',
      claimKind: 'ids',
      items: [
        {
          status: 'change',
          textChanged: false,
          afterText: '⿺⿱𣅀九⿱不出',
          layout: 'add',
        },
      ],
    })
    expect(changedEntryLabels(changes)).toEqual(['field.layoutAdjusted'])
  })

  test('diffs description, radical, strokes, scopes, sightings, and relations', () => {
    const m1 = '11111111'
    const r1 = '22222222'
    const rel1 = '33333333'
    const before: EntryFields = {
      description: 'Found in a book',
      radical: '木',
      strokes: 10,
      claims: [
        newClaim('meaning', 'tree', null, { key: m1, sightings: [1] }),
        newClaim('reading', 'mu', { doculect: 'cmn' }, { key: r1, sightings: [1] }),
        newClaim('relation', '林', { relationship: 'variant', difference: 'old diff' }, { key: rel1, sightings: [1] }),
      ],
    }
    const after: EntryFields = {
      description: 'Found in an old book',
      radical: '林',
      strokes: 12,
      claims: [
        newClaim('meaning', 'tree', null, { key: m1, sightings: [1, 2] }),
        newClaim('reading', 'mu', { doculect: 'cmn' }, { key: r1, sightings: [1], under: [m1] }),
        newClaim('relation', '林', { relationship: 'variant', difference: 'new diff' }, { key: rel1, sightings: [1] }),
        newClaim('tag', 'hanzi', null, { key: '44444444' }),
      ],
    }

    const changes = diffEntry(before, after, ctx)
    expect(changes.map(c => (c.kind === 'text' ? c.field : c.claimKind))).toEqual([
      'description',
      'radical',
      'strokes',
      'reading',
      'meaning',
      'relation',
      'tag',
    ])
    const readingChange = changes.find(c => c.kind === 'claims' && c.claimKind === 'reading')
    expect(readingChange?.kind === 'claims' && readingChange.items[0]).toMatchObject({
      status: 'change',
      scopes: [{ status: 'add', kind: 'meaning', text: 'tree' }],
    })
    const meaningChange = changes.find(c => c.kind === 'claims' && c.claimKind === 'meaning')
    expect(meaningChange?.kind === 'claims' && meaningChange.items[0]).toMatchObject({
      status: 'change',
      sightings: [
        { id: 1, status: 'same' },
        { id: 2, status: 'add' },
      ],
    })
    const relChange = changes.find(c => c.kind === 'claims' && c.claimKind === 'relation')
    expect(relChange?.kind === 'claims' && relChange.items[0]).toMatchObject({
      status: 'change',
      relation: {
        difference: { before: 'old diff', after: 'new diff', changed: true },
      },
    })
  })

  test('detects primary IDS reordering', () => {
    const before: EntryFields = {
      ...emptyEntry,
      claims: [newClaim('ids', '⿰木木', null, { key: '11111111' }), newClaim('ids', '⿰林木', null, { key: '22222222' })],
    }
    const after: EntryFields = {
      ...emptyEntry,
      claims: [newClaim('ids', '⿰林木', null, { key: '22222222' }), newClaim('ids', '⿰木木', null, { key: '11111111' })],
    }
    const changes = diffEntry(before, after, ctx)
    expect(changes).toHaveLength(1)
    expect(changes[0]).toMatchObject({
      kind: 'claims',
      claimKind: 'ids',
      reorderedPrimary: { before: '⿰木木', after: '⿰林木' },
    })
  })

  test('returns empty array when snapshots are identical', () => {
    expect(diffEntry(emptyEntry, emptyEntry, ctx)).toEqual([])
  })
})

describe('diffSighting', () => {
  test('diffs text, enum, list, quote, and note fields', () => {
    const before: SightingFields = {
      ...emptySighting,
      place: 'Old book',
      report_date: '2020',
      publication_kind: 'book',
      types: JSON.stringify(['mention']),
      quotes: JSON.stringify([{ text: 'Original quote text', locator: 'p. 1' }]),
      note: 'Initial note',
    }
    const after: SightingFields = {
      ...emptySighting,
      place: 'New book',
      report_date: '2021',
      publication_kind: 'website',
      types: JSON.stringify(['mention', 'reading']),
      quotes: JSON.stringify([{ text: 'Updated quote text', locator: 'p. 1' }]),
      note: 'Updated note',
    }
    const changes = diffSighting(before, after, ctx)
    expect(changes.map(c => (c.kind === 'text' || c.kind === 'list' ? c.field : c.kind))).toEqual([
      'place',
      'publication_kind',
      'report_date',
      'types',
      'quotes',
      'note',
    ])
    const typesChange = changes.find(c => c.kind === 'list' && c.field === 'types')
    expect(typesChange?.kind === 'list' && typesChange.items).toEqual([
      { status: 'same', value: 'mention', label: 'Mention' },
      { status: 'add', value: 'reading', label: 'Reading' },
    ])
    const quoteChange = changes.find(c => c.kind === 'quotes')
    expect(quoteChange?.kind === 'quotes' && quoteChange.items[0]).toMatchObject({
      status: 'change',
      before: { text: 'Original quote text', locator: 'p. 1' },
      after: { text: 'Updated quote text', locator: 'p. 1' },
    })
  })

  test('returns empty array for identical sighting snapshots', () => {
    expect(diffSighting(emptySighting, emptySighting, ctx)).toEqual([])
  })

  test('detects via chain reordering and renders citation metadata changes (date/volume)', () => {
    const viaA = { url: null, title: 'Book A', author: null, container: null, source_kind: null, publication_kind: null, publisher: null, volume: null, number: null, report_date: '1900', quote: null }
    const viaB = { ...viaA, title: 'Book B', report_date: '1950' }

    // Swapping [A, B] -> [B, A] must surface a change.
    const reordered = diffSighting({ ...emptySighting, vias: [viaA, viaB] }, { ...emptySighting, vias: [viaB, viaA] }, ctx)
    expect(reordered).toHaveLength(1)
    expect(reordered[0]).toMatchObject({ kind: 'vias' })

    // Changing only report_date on a titled via must show distinct before/after labels.
    const dated = diffSighting({ ...emptySighting, vias: [viaA] }, { ...emptySighting, vias: [{ ...viaA, report_date: '2000' }] }, ctx)
    expect(dated).toHaveLength(1)
    expect(dated[0].kind === 'vias' && dated[0].items.map(i => i.label)).toEqual(['Book A · 1900', 'Book A · 2000'])
  })

  test('detects composition sub-script-only edits', () => {
    const key = '55555555'
    const before: EntryFields = {
      ...emptyEntry,
      claims: [newClaim('composition', '⿰木木', { roles: ['', ''], formation: null }, { key })],
    }
    const after: EntryFields = {
      ...emptyEntry,
      claims: [newClaim('composition', '⿰木木', { roles: ['', ''], scripts: ['', 'hanzi'], formation: null }, { key })],
    }
    const changes = diffEntry(before, after, ctx)
    expect(changes).toHaveLength(1)
    expect(changes[0]).toMatchObject({ kind: 'claims', claimKind: 'composition' })
  })

  test('builds before/after layout previews for shared, per-face, and IDS-text edits', () => {
    const key = '66666666'
    // Shared flat layout change -> single preview with style: null and moved part name.
    const sharedBefore: EntryFields = { ...emptyEntry, claims: [newClaim('ids', '⿺⿱𣅀九⿱不出', null, { key })] }
    const sharedAfter: EntryFields = { ...emptyEntry, claims: [newClaim('ids', '⿺⿱𣅀九⿱不出', { layout: { '1': [1, 0, 0, 1, 20, -10] } }, { key })] }
    const sharedDiff = diffEntry(sharedBefore, sharedAfter, ctx)
    expect(sharedDiff[0].kind === 'claims' && sharedDiff[0].items[0].status === 'change' && sharedDiff[0].items[0].layoutPreviews).toEqual([
      {
        style: null,
        beforeIds: '⿺⿱𣅀九⿱不出',
        afterIds: '⿺⿱𣅀九⿱不出',
        beforeLayout: null,
        afterLayout: JSON.stringify({ '1': [1, 0, 0, 1, 20, -10] }),
        movedParts: ['⿱不出'],
      },
    ])

    // Per-face layout change -> preview only for the changed font style.
    const faceAfter: EntryFields = {
      ...emptyEntry,
      claims: [newClaim('ids', '⿺⿱𣅀九⿱不出', { layout: { faces: { serif: { '0.1': [1, 0, 0, 1, 15, 0] } } } }, { key })],
    }
    const faceDiff = diffEntry(sharedBefore, faceAfter, ctx)
    expect(faceDiff[0].kind === 'claims' && faceDiff[0].items[0].status === 'change' && faceDiff[0].items[0].layoutPreviews).toEqual([
      {
        style: 'serif',
        beforeIds: '⿺⿱𣅀九⿱不出',
        afterIds: '⿺⿱𣅀九⿱不出',
        beforeLayout: null,
        afterLayout: JSON.stringify({ faces: { serif: { '0.1': [1, 0, 0, 1, 15, 0] } } }),
        movedParts: ['九'],
      },
    ])

    // Combined IDS text change + serif-only layout override -> preview targets serif explicitly.
    const combinedAfter: EntryFields = {
      ...emptyEntry,
      claims: [newClaim('ids', '⿰木日', { layout: { faces: { serif: { '0': [1, 0, 0, 1, 50, 0] } } } }, { key })],
    }
    const combinedDiff = diffEntry(sharedBefore, combinedAfter, ctx)
    expect(combinedDiff[0].kind === 'claims' && combinedDiff[0].items[0].status === 'change' && combinedDiff[0].items[0].layoutPreviews).toEqual([
      {
        style: 'serif',
        beforeIds: '⿺⿱𣅀九⿱不出',
        afterIds: '⿰木日',
        beforeLayout: null,
        afterLayout: JSON.stringify({ faces: { serif: { '0': [1, 0, 0, 1, 50, 0] } } }),
        movedParts: [],
      },
    ])
  })
})
