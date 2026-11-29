import { expect, test } from 'bun:test'
import { extractQuoteBookSuggestions, type CiteSuggestionSibling } from './cite-suggestions'

const siblings: CiteSuggestionSibling[] = [
  { id: 1, title: '龍龕手鑑', place: '卷一', report_date: '997', original_date: null },
  { id: 2, title: '字彙補', place: '寅集', report_date: '1666', original_date: null },
  { id: 3, title: '玉篇（宋本）', place: '卷上', report_date: '1013', original_date: null },
  { id: 4, title: '玉篇（元本）', place: '卷上', report_date: '1320', original_date: null },
]

test('extracts multiple distinct 《X》 and 『X』 titles with surrounding clauses', () => {
  const result = extractQuoteBookSuggestions([
    '《字彙補》音某，見山部。又『集韻』云同某。',
    '《字彙補》重複提及，不應重複建議。',
  ])
  expect(result).toEqual([
    { key: '字彙補', title: '字彙補', quote: '《字彙補》音某，見山部。', sibling: null },
    { key: '集韻', title: '集韻', quote: '又『集韻』云同某。', sibling: null },
  ])
})

test('matches unique exact or prefix sibling sighting and leaves ambiguous prefixes unlinked', () => {
  const result = extractQuoteBookSuggestions(
    ['《龍龕》音某；《玉篇》未載；《字彙補》收之。'],
    { siblings },
  )
  expect(result.map(item => [item.title, item.sibling?.id ?? null])).toEqual([
    ['龍龕', 1],
    ['玉篇', null],
    ['字彙補', 2],
  ])
})

test('skips self title symmetrically, already cited titles, already linked siblings, and punctuation-only matches', () => {
  const result = extractQuoteBookSuggestions(
    ['《康熙字典》按：《康熙》引《龍龕》、《字彙補》及《廣韻》，又《……》。'],
    {
      selfTitle: '康熙字典',
      existingTitles: new Set(['字彙補']),
      existingSightings: new Set([1]),
      siblings,
    },
  )
  expect(result.map(item => item.title)).toEqual(['廣韻'])

  const reverseSelf = extractQuoteBookSuggestions(['《康熙字典》引《廣韻》。'], { selfTitle: '康熙' })
  expect(reverseSelf.map(item => item.title)).toEqual(['廣韻'])

  // If a full sibling title is already cited without a sighting id, a short prefix mentioning it is also skipped.
  const citedSiblingTitle = extractQuoteBookSuggestions(['《龍龕》音某；《廣韻》音某。'], {
    existingTitles: new Set(['龍龕手鑑']),
    siblings,
  })
  expect(citedSiblingTitle.map(item => item.title)).toEqual(['廣韻'])
})

test('caps extracted clause length without crossing detected clause boundaries', () => {
  const longText = `前句。${'《切韻》'}${'乙'.repeat(300)}`
  const [item] = extractQuoteBookSuggestions([longText])
  expect(item.title).toBe('切韻')
  expect([...item.quote].length).toBeLessThanOrEqual(240)
  expect(item.quote).toContain('《切韻》')
  expect(item.quote).not.toContain('前句')
})
