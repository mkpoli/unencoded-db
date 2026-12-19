import { expect, test } from 'bun:test'
import { newClaim } from './claims'
import {
  isPlannedBlock,
  isUnicodeBlock,
  sortUnicodeBlockSlices,
  statusUnicodeBlocks,
  unicodeBlockOfChar,
  unicodeBlockOfCodePoint,
  unicodeBlockRange,
} from './unicode-blocks'

test('classifies every CJK Unified and Compatibility Ideographs block and falls back to other', () => {
  expect(unicodeBlockOfCodePoint(0x4E00)).toBe('uro')
  expect(unicodeBlockOfCodePoint(0x9FFF)).toBe('uro')
  expect(unicodeBlockOfCodePoint(0x3400)).toBe('ext-a')
  expect(unicodeBlockOfCodePoint(0x4DBF)).toBe('ext-a')
  expect(unicodeBlockOfCodePoint(0x20000)).toBe('ext-b')
  expect(unicodeBlockOfCodePoint(0x2A6DF)).toBe('ext-b')
  expect(unicodeBlockOfCodePoint(0x2A700)).toBe('ext-c')
  expect(unicodeBlockOfCodePoint(0x2B73F)).toBe('ext-c')
  expect(unicodeBlockOfCodePoint(0x2B740)).toBe('ext-d')
  expect(unicodeBlockOfCodePoint(0x2B81F)).toBe('ext-d')
  expect(unicodeBlockOfCodePoint(0x2B820)).toBe('ext-e')
  expect(unicodeBlockOfCodePoint(0x2CEAF)).toBe('ext-e')
  expect(unicodeBlockOfCodePoint(0x2CEB0)).toBe('ext-f')
  expect(unicodeBlockOfCodePoint(0x2EBEF)).toBe('ext-f')
  expect(unicodeBlockOfCodePoint(0x30000)).toBe('ext-g')
  expect(unicodeBlockOfCodePoint(0x3134F)).toBe('ext-g')
  expect(unicodeBlockOfCodePoint(0x31350)).toBe('ext-h')
  expect(unicodeBlockOfCodePoint(0x323AF)).toBe('ext-h')
  expect(unicodeBlockOfCodePoint(0x2EBF0)).toBe('ext-i')
  expect(unicodeBlockOfCodePoint(0x2EE5F)).toBe('ext-i')
  expect(unicodeBlockOfCodePoint(0x323B0)).toBe('ext-j')
  expect(unicodeBlockOfCodePoint(0x3347F)).toBe('ext-j')
  expect(unicodeBlockOfCodePoint(0xF900)).toBe('compat')
  expect(unicodeBlockOfCodePoint(0xFAFF)).toBe('compat')
  expect(unicodeBlockOfCodePoint(0x2F800)).toBe('compat-supp')
  expect(unicodeBlockOfCodePoint(0x2FA1F)).toBe('compat-supp')
  expect(unicodeBlockOfCodePoint(0x3042)).toBe('other') // Hiragana あ
  expect(unicodeBlockOfChar('𠀀')).toBe('ext-b')
  expect(unicodeBlockOfChar('ab')).toBeNull()
})

test('derives status Unicode blocks matching statusOf rules', () => {
  expect(statusUnicodeBlocks('encoded', [
    newClaim('encoding', 'U+20000', { charset: 'unicode' }),
    newClaim('encoding', 'U+4E00', { charset: 'unicode' }),
    newClaim('encoding', 'pending', { charset: 'unicode' }),
  ])).toEqual(['uro', 'ext-b'])

  expect(statusUnicodeBlocks('homograph', [
    newClaim('relation', '𪜀', { relationship: 'homograph' }), // U+2A700 Ext C
    newClaim('relation', '哦', { relationship: 'variant' }), // ignored because status is homograph
    newClaim('relation', 'R+0001', { relationship: 'homograph' }),
  ])).toEqual(['ext-c'])

  expect(statusUnicodeBlocks('variant', [
    newClaim('relation', '㐀', { relationship: 'erroneous' }), // U+3400 Ext A
    newClaim('relation', '一', { relationship: 'variant' }), // U+4E00 URO
    newClaim('relation', '⿰木木', { relationship: 'variant' }), // IDS ignored
  ])).toEqual(['uro', 'ext-a'])

  expect(statusUnicodeBlocks('variant', [
    newClaim('relation', '礦', { relationship: 'simplified' }),
    newClaim('relation', 'R+19E8', { relationship: 'analogical' }),
  ])).toEqual(['uro'])

  expect(statusUnicodeBlocks('unifiable', [
    newClaim('relation', '𲎿', { relationship: 'unifiable' }), // U+323BF Ext J
  ])).toEqual(['ext-j'])

  expect(statusUnicodeBlocks(null, [newClaim('relation', '一', { relationship: 'homograph' })])).toEqual([])
})

test('validates block ids, ranges, and sorts slices descending with canonical tie-break', () => {
  expect(isUnicodeBlock('ext-j')).toBe(true)
  expect(isUnicodeBlock('other')).toBe(true)
  expect(isUnicodeBlock('ext-k')).toBe(false)
  expect(isPlannedBlock('ext-k')).toBe(true)
  expect(isPlannedBlock('ext-j')).toBe(false)
  expect(isPlannedBlock(null)).toBe(false)
  expect(unicodeBlockRange('uro')).toBe('U+4E00–9FFF')
  expect(unicodeBlockRange('other')).toBeNull()
  expect(sortUnicodeBlockSlices([
    { block: 'ext-b', n: 5 },
    { block: 'uro', n: 5 },
    { block: 'ext-a', n: 12 },
    { block: 'ext-c', n: 0 },
  ])).toEqual([
    { block: 'ext-a', n: 12 },
    { block: 'uro', n: 5 },
    { block: 'ext-b', n: 5 },
  ])
})
