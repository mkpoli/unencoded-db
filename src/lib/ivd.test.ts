import { expect, test } from 'bun:test'
import { ivdSequence, ivdText } from './ivd'

test('a sequence is copied as the characters it names', () => {
  expect([...ivdText('U+7D43 U+E0102')].map(char => char.codePointAt(0))).toEqual([0x7D43, 0xE0102])
  expect(ivdSequence(ivdText('U+20000 U+E0100'))).toBe('U+20000 U+E0100')
})
