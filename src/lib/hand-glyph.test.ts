import { expect, test } from 'bun:test'
import { cleanHandGlyph, HAND_GLYPH_MAX, splitHandStrokes, strokesToPath } from './hand-glyph'

test('strokesToPath encodes strokes cleanly and round-trips through cleanHandGlyph', () => {
  const path = strokesToPath([
    [[100, 200], [300, 220], [500, 200]],
    [[300, 150], [300, 800]],
  ])
  expect(path).toBe('M100 200Q300 220 400 210L500 200M300 150L300 800')
  expect(cleanHandGlyph(path)).toBe(path)
  expect(splitHandStrokes(path)).toEqual([
    'M100 200Q300 220 400 210L500 200',
    'M300 150L300 800',
  ])
})

test('cleanHandGlyph rejects unsafe commands, out-of-range coordinates, empty paths, and oversize input', () => {
  expect(cleanHandGlyph('')).toBeNull()
  expect(cleanHandGlyph(null)).toBeNull()
  expect(cleanHandGlyph('M100 100')).toBeNull()
  expect(cleanHandGlyph('M-1 100L200 200')).toBeNull()
  expect(cleanHandGlyph('M100 1001L200 200')).toBeNull()
  expect(cleanHandGlyph('M100 100C200 200 300 300 400 400')).toBeNull()
  expect(cleanHandGlyph('M100 100L200 200" onclick="alert(1)')).toBeNull()
  expect(cleanHandGlyph('M100 100' + 'L200 200'.repeat(HAND_GLYPH_MAX))).toBeNull()
})
