import { describe, expect, test } from 'bun:test'
import { nextPrefix, normalizeShapeInput, parseShapeQuery } from './shape-codes'
import { deriveShapeCodeCandidates, deriveShapeCodes, deriveShapeCodesForIds, resolveShapeCodeIndex } from './server/shape-codes'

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

  test('uses Wubi component roots and identification rules independently of standalone codes', () => {
    const fixtures = {
      '⿰氵皮': 'ihcy', '⿰衤皮': 'puhc', '⿰牙阝': 'ahtb',
      '⿱巛火': 'vou', '⿺辶力': 'lpv', '⿸𠂇月': 'def', '⿴囗木': 'lsi',
    }
    for (const [ids, expected] of Object.entries(fixtures)) {
      expect(deriveShapeCodes(ids).find(c => c.method === 'wb86')?.code).toBe(expected)
    }
  })

  test('preserves Cangjie enclosure boundaries in a split body', () => {
    expect(deriveShapeCodes('⿰亻⿱夭⿵冂口').find(c => c.method === 'cj5')?.code).toBe('ohkb')
  })

  test('uses Ashide positional forms and its five-key budget', () => {
    expect(deriveShapeCodes('⿰言炎').find(c => c.method === 'ashide')?.code).toBe('ユロソイイ')
    expect(deriveShapeCodes('⿰氵龍').find(c => c.method === 'ashide')?.code).toBe('シユタミ')
    expect(normalizeShapeInput('ashide', 'ユロソイイイ')).toBe('')
  })

  test('closes stroke enclosures after the interior and normalizes radical identities', () => {
    for (const [ids, equivalent, stroke, corner] of [
      ['⿴囗木', '⿴⼞木', '2512341', '6090'],
      ['⿷匚口', '⿷⼕口', '12515', '7171'],
    ]) {
      const codes = deriveShapeCodes(ids)
      expect(deriveShapeCodes(equivalent)).toEqual(codes)
      expect(codes.find(c => c.method === 'stroke')?.code).toBe(stroke)
      expect(codes.find(c => c.method === '4c')?.code).toBe(corner)
    }
    expect(deriveShapeCodes('⿸厂人').find(c => c.method === '4c')?.code).toBe('7128')
    expect(deriveShapeCodes('⿴囗口').find(c => c.method === '4c')?.code).toBe('6060')
  })

  test('joins overlapping parts in order and abstains on unsupported or excessive IDS', () => {
    expect(deriveShapeCodes('⿻木一').find(c => c.method === 'stroke')?.code).toBe('12341')
    expect(deriveShapeCodes('⿾木')).toEqual([])
    expect(deriveShapeCodes('⿰木'.repeat(100) + '木')).toEqual([])
    expect(deriveShapeCodes('⿰木'.repeat(2000) + '木')).toEqual([])
    expect(deriveShapeCodes('木')).toEqual([])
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

  test('derives bounded candidates with primary first and respects manual overrides in search index', () => {
    const primary = Object.fromEntries(deriveShapeCodes('⿺辶首').map(c => [c.method, c.code]))
    const candidates = deriveShapeCodeCandidates('⿺辶首', 2)
    for (const [method, code] of Object.entries(primary)) {
      expect(candidates[method as keyof typeof candidates][0]).toBe(code)
      expect(candidates[method as keyof typeof candidates].length).toBeLessThanOrEqual(2)
    }
    const indexed = resolveShapeCodeIndex(['⿺辶首'], [{ method: 'wb86', code: 'zzzz' }], 2)
    expect(indexed.filter(item => item.method === 'wb86')).toEqual([{ method: 'wb86', code: 'zzzz' }])
    expect(indexed.some(item => item.method === 'cj5' && item.code === primary.cj5)).toBe(true)
  })
})
