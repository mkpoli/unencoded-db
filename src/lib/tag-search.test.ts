import { describe, expect, test } from 'bun:test'
import { exactTagMatches, extractHashTags, matchTags } from './tag-search'
import type { Tag } from './tags'

const makeTag = (over: Partial<Tag> & { name: string; label: string }): Tag => ({
  type: 'general',
  group: null,
  position: 0,
  rev: 1,
  n: 0,
  names: {},
  notes: {},
  implies: [],
  aliases: [],
  ...over,
})

const TAGS: Tag[] = [
  makeTag({ name: 'medicine', label: '醫藥', names: { en: 'Medicine', ja: '医薬' }, aliases: ['medical', '薬学'], n: 12 }),
  makeTag({ name: 'kokuji', label: '國字', names: { en: 'Kokuji', ja: '国字' }, aliases: ['和製漢字'], n: 40 }),
  makeTag({ name: 'music', label: '樂譜', names: { en: 'Music' }, n: 5 }),
]

describe('tag search helpers', () => {
  test('matchTags ranks exact, prefix, then substring across name, label, localized names and aliases', () => {
    expect(matchTags('med', TAGS).map(t => t.name)).toEqual(['medicine'])
    expect(matchTags('医薬', TAGS).map(t => t.name)).toEqual(['medicine'])
    expect(matchTags('#koku', TAGS).map(t => t.name)).toEqual(['kokuji'])
    expect(matchTags('和製', TAGS).map(t => t.name)).toEqual(['kokuji'])
    expect(matchTags('   ', TAGS)).toEqual([])
  })

  test('exactTagMatches matches name, label, localized names and aliases case-insensitively', () => {
    expect(exactTagMatches('醫藥', TAGS)).toEqual(['medicine'])
    expect(exactTagMatches('MEDICINE', TAGS)).toEqual(['medicine'])
    expect(exactTagMatches('薬学', TAGS)).toEqual(['medicine'])
    expect(exactTagMatches('国字', TAGS)).toEqual(['kokuji'])
    expect(exactTagMatches('med', TAGS)).toEqual([])
  })

  test('extractHashTags pulls recognized #tag tokens and leaves unknown tokens and prose intact', () => {
    expect(extractHashTags('#醫藥 看板', TAGS)).toEqual({ tags: ['medicine'], rest: '看板' })
    expect(extractHashTags('#kokuji #medical "exact phrase"', TAGS)).toEqual({ tags: ['kokuji', 'medicine'], rest: '"exact phrase"' })
    expect(extractHashTags('#unknown 看板', TAGS)).toEqual({ tags: [], rest: '#unknown 看板' })
    expect(extractHashTags('"#kokuji"', TAGS)).toEqual({ tags: [], rest: '"#kokuji"' })
  })
})
