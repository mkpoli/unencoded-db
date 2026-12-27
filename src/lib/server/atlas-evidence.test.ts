import { expect, test } from 'bun:test'
import {
  AtlasTransientError,
  createAtlasClient,
  isOpenImageLicence,
  mapContexts,
  mapCropToSighting,
  mapStyle,
  selectPrefillCrop,
  toCodePointSlug,
  type AtlasCropDetail,
  type AtlasListingItem,
} from './atlas-evidence'

test('toCodePointSlug represents supplementary characters and IDS operators', () => {
  expect(toCodePointSlug('⿱艹𠂉')).toBe('U+2FF1-U+8279-U+20089')
})

test('selectPrefillCrop picks the earliest checked, visible crop and prefers local sources on a tie', () => {
  const items: AtlasListingItem[] = [
    { id: 'c-unreviewed', state: 'pending', document: 'book-0', year: 1500, origin: 'local' },
    { id: 'c-withheld', state: 'checked', withheld: true, document: 'book-1', year: 1550, origin: 'local' },
    { id: 'c-late', state: 'checked', document: 'book-a', year: 1850, origin: 'local' },
    { id: 'c-early-corpus', state: 'checked', document: 'book-b', year: 1700, origin: 'corpus' },
    { id: 'c-early-local', state: 'checked', document: 'book-b', year: 1700, origin: 'local' },
    { id: 'c-earliest', state: 'checked', document: 'book-c', year: 1620, origin: 'local' },
    { id: 'c-undated', state: 'checked', document: 'book-d', year: null, origin: 'local' },
  ]
  expect(selectPrefillCrop(items)?.id).toBe('c-earliest')
  expect(selectPrefillCrop(items.filter(item => item.id !== 'c-earliest'))?.id).toBe('c-early-local')
  expect(selectPrefillCrop([])).toBeUndefined()
})

test('isOpenImageLicence allows CC BY-SA-compatible licences and rejects NC, ND, RS-NOC-CR, restricted and unknown', () => {
  for (const ok of ['CC0-1.0', 'PD', 'PDM-1.0', 'CC-BY-4.0', 'CC-BY-SA-4.0', 'CC-BY-SA-2.1-JP', 'KOGL-1', 'MIT', 'Apache-2.0', 'bespoke-free', 'https://creativecommons.org/licenses/by-sa/4.0/deed.ja', 'https://creativecommons.org/publicdomain/mark/1.0/deed.ja']) {
    expect(isOpenImageLicence(ok)).toBe(true)
  }
  for (const bad of [null, undefined, '', 'unknown', 'none stated', 'restricted', 'RS-NOC-CR', 'CC-BY-NC-4.0', 'CC-BY-ND-4.0', 'CC-BY-NC-SA-4.0', 'https://creativecommons.org/licenses/by-nc/4.0/', 'https://da.library.ryukoku.ac.jp/support2.html']) {
    expect(isOpenImageLicence(bad)).toBe(false)
  }
})

test('mapStyle, mapContexts and mapCropToSighting translate Glyph Atlas records accurately', () => {
  expect(mapStyle('regular')).toBe('regular')
  expect(mapStyle('ming')).toBe('regular')
  expect(mapStyle('running')).toBe('semi_cursive')
  expect(mapStyle('cursive')).toBe('semi_cursive')
  expect(mapStyle('seal')).toBe('seal')
  expect(mapStyle('clerical')).toBe('clerical')
  expect(mapStyle('mixed')).toBe('other')
  expect(mapStyle('unassessed')).toBeNull()

  expect(mapContexts({ production: 'manuscript' })).toBe('["handwriting"]')
  expect(mapContexts({ production: 'woodblock' })).toBe('["running_text"]')

  const crop: AtlasCropDetail = {
    id: 'k3x9a2',
    state: 'checked',
    label: '⿰山東',
    source: '和漢三才図会',
    holder: '国立国会図書館',
    shelfmark: '特1-123',
    page_number: 42,
    style: 'regular',
    production: 'woodblock',
    dating: { witness: { text: '正徳2年', start: 1712, end: 1712 } },
    record_url: 'https://dl.ndl.go.jp/pid/123456',
    honkoku_url: 'https://honkoku.org/app/#/transcription/abc/1/42',
    attribution: 'NDL Digital Collections',
    licence: 'PDM-1.0',
  }
  const mapped = mapCropToSighting(crop, 'https://glyphatlas.org')
  expect(mapped.title).toBe('和漢三才図会')
  expect(mapped.publisher).toBe('国立国会図書館')
  expect(mapped.original_date).toBe('正徳2年')
  expect(mapped.page).toBe('42')
  expect(mapped.url).toBe('https://dl.ndl.go.jp/pid/123456')
  expect(mapped.style).toBe('regular')
  expect(mapped.contexts).toBe('["running_text"]')
  expect(mapped.types).toBe('["attestation"]')
  // A crop can come from a compilation such as this encyclopaedia, so its closeness is left unsaid.
  expect(mapped.closeness).toBeNull()
  expect(mapped.vias).toHaveLength(2)
  expect(mapped.vias[0]).toMatchObject({ url: 'https://honkoku.org/app/#/transcription/abc/1/42', container: 'みんなで翻刻' })
  expect(mapped.vias[1]).toMatchObject({ url: 'https://glyphatlas.org/crop/k3x9a2', container: 'Glyph Atlas', publisher: 'Glyph Atlas' })
  expect(mapped.note).toContain('Shelfmark: 特1-123')
  expect(mapped.note).toContain('Licence: PDM-1.0')
})

test('createAtlasClient follows pagination cursors, sends rate-limit pass, handles 404s, follows same-origin redirects, and rejects off-origin redirects', async () => {
  const seenHeaders: string[] = []
  const service = {
    async fetch(req: Request) {
      seenHeaders.push(req.headers.get('x-rate-limit-pass') ?? '')
      const url = new URL(req.url)
      if (url.pathname === '/layers/occurrences') {
        const after = url.searchParams.get('after')
        if (!after) return Response.json({ items: [{ id: 'old-id', state: 'checked', origin: 'local' }], next: 'cursor-2' })
        if (after === 'cursor-2') return Response.json({ items: [{ id: 'page2-id', state: 'checked', origin: 'local' }], next: null })
      }
      if (url.pathname === '/layers/candidates') return new Response('Not found', { status: 404 })
      if (url.pathname === '/atlas/characters/old-id') return new Response(null, { status: 302, headers: { location: '/atlas/characters/new-id' } })
      if (url.pathname === '/atlas/characters/new-id') return Response.json({ id: 'new-id', state: 'checked', source: 'Book' })
      if (url.pathname === '/atlas/characters/off-site') return new Response(null, { status: 302, headers: { location: 'https://example.org/' } })
      return new Response('nope', { status: 404 })
    },
  } as unknown as Fetcher

  const client = createAtlasClient({ origin: 'https://glyphatlas.org', service, pass: 'secret-pass' })
  const list = await client.listCheckedCrops('U+5650')
  expect(list.map(i => i.id)).toEqual(['old-id', 'page2-id'])
  const detail = await client.getCrop('old-id')
  expect(detail?.id).toBe('new-id')
  expect(seenHeaders.every(h => h === 'secret-pass')).toBe(true)

  await expect(client.getCrop('off-site')).rejects.toBeInstanceOf(AtlasTransientError)
})
