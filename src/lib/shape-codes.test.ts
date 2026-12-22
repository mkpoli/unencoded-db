import { describe, expect, test } from 'bun:test'
import { nextPrefix, normalizeShapeInput, parseShapeQuery } from './shape-codes'
import { deriveShapeCodes, deriveShapeCodesForIds } from './server/shape-codes'

describe('shape-codes derivation from IDS', () => {
  test('derives Cangjie 5, Wubi 86, Four-Corner, Ashide, and Five-Stroke for ⿰氵青 (清)', () => {
    const codes = Object.fromEntries(deriveShapeCodes('⿰氵青').map(c => [c.method, c.code]))
    expect(codes.cj5).toBe('eqmb')
    expect(codes.wb86).toBe('igeg')
    expect(codes['4c']).toBe('3512')
    expect(codes.stroke).toBe('44411213511')
    expect(codes.ashide).toBeTruthy()
  })

  test('derives codes for unencoded compounds with no Unicode codepoint', () => {
    const codes = Object.fromEntries(deriveShapeCodes('⿰氵⿰木木').map(c => [c.method, c.code]))
    expect(codes.cj5).toBe('edd')
    expect(codes.wb86).toBe('issy')
    expect(codes['4c']).toBe('3419')
    expect(codes.stroke).toBe('44412341234')
  })

  test('handles 辶 enclosure stroke order and Four-Corner rule (⿺辶首)', () => {
    const codes = Object.fromEntries(deriveShapeCodes('⿺辶首').map(c => [c.method, c.code]))
    expect(codes.cj5).toBe('ythu')
    expect(codes['4c']).toBe('3830')
    expect(codes.wb86).toBe('uthp')
    expect(codes.stroke?.endsWith('4554')).toBe(true)
  })

  test('deduplicates codes across multiple IDS claims', () => {
    const items = deriveShapeCodesForIds(['⿰氵青', '⿰氵青'])
    const methods = items.map(i => i.method)
    expect(new Set(methods).size).toBe(methods.length)
  })

  test('normalizes inputs for every method', () => {
    expect(normalizeShapeInput('cj5', 'EQMB')).toBe('eqmb')
    expect(normalizeShapeInput('wb86', 'IGEG')).toBe('igeg')
    expect(normalizeShapeInput('4c', '3512')).toBe('3512')
    expect(normalizeShapeInput('ashide', 'あし')).toBe('アシ')
    expect(normalizeShapeInput('stroke', 'hspnz')).toBe('12345')
    expect(normalizeShapeInput('stroke', '一丨丿丶乙')).toBe('12345')
    expect(normalizeShapeInput('cj5', '123')).toBe('')
    expect(normalizeShapeInput('4c', 'abcd')).toBe('')
  })

  test('parses method-prefixed queries', () => {
    expect(parseShapeQuery('cj:EQMB')).toEqual({ method: 'cj5', code: 'eqmb' })
    expect(parseShapeQuery('倉頡：eqmb')).toEqual({ method: 'cj5', code: 'eqmb' })
    expect(parseShapeQuery('wb:igeg')).toEqual({ method: 'wb86', code: 'igeg' })
    expect(parseShapeQuery('4c:3512')).toEqual({ method: '4c', code: '3512' })
    expect(parseShapeQuery('ashide:あし')).toEqual({ method: 'ashide', code: 'アシ' })
    expect(parseShapeQuery('stroke:hspn')).toEqual({ method: 'stroke', code: '1234' })
    expect(parseShapeQuery('hello world')).toBeNull()
  })

  test('computes exclusive prefix upper bound', () => {
    expect(nextPrefix('abc')).toBe('abd')
    expect(nextPrefix('35')).toBe('36')
    expect(nextPrefix('アシ')).toBe('アジ')
  })
})
