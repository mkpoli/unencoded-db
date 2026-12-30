import { expect, test } from 'bun:test'
import { idsLevels } from 'ids-input'
import { canonicalizeIds, cleanIds, codePointCharacters, composeKeepingShapes, encodedCharacter, idsSpellingVariants, splitIds } from './ids'
import { plain } from './similar'
import { structurePattern } from './structure'

test('cleanIds preserves full-form positional components verbatim', () => {
  expect(cleanIds('⿱竹⿰竹竹')).toBe('⿱竹⿰竹竹')
  expect(cleanIds('⿱竹允')).toBe('⿱竹允')
  expect(cleanIds('⿱𥫗允')).toBe('⿱𥫗允')
})

test('idsLevels derives plain and abstract structure layers without altering stored IDS', () => {
  expect(idsLevels('⿱𥫗允')).toEqual({ detailed: '⿱𥫗允', plain: '⿱𥫗允', structure: '⿱竹允' })
  expect(idsLevels('⿰氵⿱艹\uFE00木')).toEqual({ detailed: '⿰氵⿱艹\uFE00木', plain: '⿰氵⿱艹木', structure: '⿰水⿱艸木' })
  expect(idsLevels('⿱竹⿰竹竹')).toEqual({ detailed: '⿱竹⿰竹竹', plain: '⿱竹⿰竹竹', structure: '⿱竹⿰竹竹' })
})

test('a Unicode code names its character', () => {
  expect(encodedCharacter('U+5D20')).toBe('崠')
  expect(encodedCharacter('u+2d6dd (Ext. J)')).toBe('\u{2D6DD}')
  expect(encodedCharacter('U+D800')).toBe('')
  expect(encodedCharacter('1-23-45')).toBe('')
})

test('a text of Unicode codes names its characters', () => {
  expect(codePointCharacters('U+9050')).toBe('遐')
  expect(codePointCharacters('u+0041 U+0042')).toBe('AB')
  expect(codePointCharacters('U+4E00 U+E0100')).toBe('\u4E00\u{E0100}')
  expect(codePointCharacters('遐')).toBe('')
  expect(codePointCharacters('U+9050 遐')).toBe('')
  expect(codePointCharacters('U+D800')).toBe('')
  expect(codePointCharacters('U+110000')).toBe('')
})

test('headless 鬼 normalises to ⿷⿱田儿厶 and both spellings resolve to each other', () => {
  expect(canonicalizeIds('⿱田⿺儿厶')).toBe('⿷⿱田儿厶')
  expect(cleanIds('⿰云⿱田⿺儿厶')).toBe('⿰云⿷⿱田儿厶')
  expect(cleanIds('⿰云⿱⽥⿺⼉⼛')).toBe('⿰云⿷⿱田儿厶')
  expect(cleanIds('⿷⿱田儿厶')).toBe('⿷⿱田儿厶')
  expect(splitIds('⿰云⿱田⿺儿厶 ⿰云⿷⿱田儿厶')).toEqual(['⿰云⿷⿱田儿厶'])
  expect(idsSpellingVariants('⿰云⿱田⿺儿厶')).toEqual(['⿰云⿷⿱田儿厶', '⿰云⿱田⿺儿厶'])
  expect(idsSpellingVariants('⿰云⿷⿱田儿厶')).toEqual(['⿰云⿷⿱田儿厶', '⿰云⿱田⿺儿厶'])
  expect(idsSpellingVariants('⿰木木')).toEqual(['⿰木木'])
})

test('a compatibility ideograph keeps its shape where NFC would fold it', () => {
  // 䕃 U+4543 U+E0103 (MJ004167) is described with the split grass head 艹 U+FA5E.
  const split = '⿱\uFA5E隂\u{E0100}', kept = '⿱艹\uFE01隂\u{E0100}'
  expect(composeKeepingShapes(split)).toBe(kept)
  expect(cleanIds(split)).toBe(kept)
  expect(plain(split)).toBe(kept)
  expect(plain(split)).not.toBe(plain('⿱\u8279隂\u{E0100}'))
  expect(structurePattern('⿱\uFA5E')).not.toEqual(structurePattern('⿱\u8279'))
})

test('the rest of a text still composes', () => {
  expect(composeKeepingShapes('か\u3099')).toBe('が')
  expect(composeKeepingShapes('⿰亻哥')).toBe('⿰亻哥')
})
