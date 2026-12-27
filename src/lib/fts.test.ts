import { describe, expect, test } from 'bun:test'
import { buildFtsQuery, ftsIndexText, ftsOrTerms, ftsTokens } from './fts'

describe('fts tokenization and query building', () => {
  test('space-separates CJK/kana/strokes while keeping Latin/Hangul/Cyrillic/number words intact', () => {
    expect(ftsIndexText('明治時代の看板 in Tōkyō 1895')).toBe('明 治 時 代 の 看 板 in tōkyō 1895')
    expect(ftsIndexText('⿰木口 ⺾時 ㇇')).toBe('木 口 艹 時 ㇇')
    expect(ftsIndexText('한글 Кириллица L2/25-056')).toBe('한글 кириллица l2 25 056')
  })

  test('builds exact CJK phrases, Latin prefixes, and quoted phrases safely', () => {
    expect(buildFtsQuery('康熙字典補遺')).toEqual({ match: '"康 熙 字 典 補 遺"', clauses: 1 })
    expect(buildFtsQuery('sign kyoto')).toEqual({ match: '"sign"* "kyoto"*', clauses: 2 })
    expect(buildFtsQuery('"wooden signboard" 1895')).toEqual({ match: '"wooden signboard" "1895"', clauses: 2 })
    expect(buildFtsQuery('L2/25-056')).toEqual({ match: '"l2"* "25" "056"', clauses: 3 })
    expect(buildFtsQuery('⺾時')).toEqual({ match: '"艹 時"', clauses: 1 })
    expect(buildFtsQuery('㇇')).toEqual({ match: '"㇇"', clauses: 1 })
    expect(buildFtsQuery('... 、')).toEqual({ match: null, clauses: 0 })
    // FTS5 operators are quoted so they cannot cause syntax errors
    expect(buildFtsQuery('NOT OR AND NEAR:foo')).toEqual({ match: '"not"* "or"* "and"* "near"* "foo"*', clauses: 5 })
  })

  test('ftsOrTerms builds deduplicated OR expressions for single tokens', () => {
    expect(ftsOrTerms(['木', '𠀀', '木'])).toBe('("木" OR "𠀀")')
    expect(ftsOrTerms(['木'])).toBe('"木"')
    expect(ftsOrTerms([])).toBeNull()
    expect(ftsTokens('𠀀\uFE00')).toEqual(['𠀀'])
  })
})
