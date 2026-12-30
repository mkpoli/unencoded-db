import { describe, expect, it } from 'bun:test'
import { ftsTokens } from './fts'
import { treeOf, write } from './similar'
import { assimilationStructures, partsOf, structureKeys, structurePattern } from './structure'

describe('turned-angle IDS (⿿[angle]) support', () => {
  it('preserves bracket angle notes in treeOf and write', () => {
    for (const seq of ['⿿[90]山', '⿿[270]山', '⿿[-90]山', '⿿[90d]山', '⿿[45]山', '⿰亻⿿[90]山']) {
      const tree = treeOf(seq)
      expect(tree).not.toBeNull()
      expect(write(tree!)).toBe(seq)
    }
  })

  it('excludes operator bracket notes from partsOf and ftsTokens', () => {
    expect(partsOf('⿿[90]山')).toEqual(['山'])
    expect(partsOf('⿰亻⿿[-45]山')).toEqual(['亻', '山'])
    expect(ftsTokens('⿿[90]山')).toEqual(['山'])
  })

  it('indexes and matches structureKeys and structurePattern with angle notes', () => {
    const keys = structureKeys('⿰亻⿿[90]山')
    expect(keys).toContain('⿿')
    expect(keys).toContain('⿿[90]')
    expect(keys).toContain('⿿[90]山')
    expect(keys).toContain('⿰亻⿿[90]山')
    expect(structurePattern('⿿[90]山')).toEqual(['⿿[90]山'])
    expect(structurePattern('⿿[90]？')).toEqual(['⿿[90]'])
  })

  it('normalizes equivalent rotation angles in both structureKeys and structurePattern, including nested operators', () => {
    expect(structureKeys('⿿[-90]山')).toEqual(structureKeys('⿿[270]山'))
    expect(structurePattern('⿿[-90]山')).toEqual(structurePattern('⿿[270]山'))
    expect(structureKeys('⿿[90d]山')).toEqual(structureKeys('⿿[90]山'))
    expect(structurePattern('⿿[90d]山')).toEqual(structurePattern('⿿[90]山'))
    expect(structureKeys('⿿[180]山')).toEqual(structureKeys('⿿山'))
    expect(structurePattern('⿿[180]山')).toEqual(structurePattern('⿿山'))
    expect(structureKeys('⿰亻⿿[-90]山')).toEqual(structureKeys('⿰亻⿿[270]山'))
    expect(structurePattern('⿰亻⿿[-90]山')).toEqual(structurePattern('⿰亻⿿[270]山'))
  })

  it('skips operator notes during assimilation so note digits never hide component matches', () => {
    const mates = assimilationStructures('⿿[90]丅')
    expect(mates).toContain('⿿[90]T')
    expect(mates).toContain('⿿[90]丁')
    expect(mates.every(key => key.startsWith('⿿[90]'))).toBe(true)
  })
})
