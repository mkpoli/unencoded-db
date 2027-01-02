import { expect, test } from 'bun:test'
import { newClaim } from './claims'
import { linkedCodeRow, linkedCodeRows, searchedCode } from './linked-codes'

const related = (value: string, relationship: string) => newClaim('relation', value, { relationship })

test('a homograph and an uncertain match are filed under the code, other relations are not', () => {
  expect(linkedCodeRows([related('哦', 'homograph'), related('U+54E6', 'uncertain'), related('𣱷', 'homograph'), related('囗', 'variant'), newClaim('reading', '哦')])).toEqual(['p:u:54E6', 'p:u:23C77'])
})

test('a record, a description and a private-use character have no code to be found by', () => {
  expect(linkedCodeRows([related('R+0022', 'homograph'), related('⿰口我', 'uncertain'), related('\ue000', 'homograph'), related('哦哦', 'homograph')])).toEqual([])
})

test('a searched word is a code only when it is one whole', () => {
  expect([...['U+54E6', 'u+23c77'].map(searchedCode)].map(linkedCodeRow)).toEqual(['p:u:54E6', 'p:u:23C77'])
  expect(['54E6', 'U+54E', 'U+54E6x', 'U+D800', 'R+0022', '哦'].map(searchedCode)).toEqual(['', '', '', '', '', ''])
})
