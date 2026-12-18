import { expect, test } from 'bun:test'
import type { Claim } from './claims'
import { incomingRelationship } from './related'
import { statusClaim, statusOf } from './status'

const claim = (kind: Claim['kind'], value: string, data: Claim['data'] = null): Claim => ({ key: 'aaaaaaaa', kind, value, data, sightings: [], under: [] })
const relation = (value: string, relationship: string) => claim('relation', value, { relationship })
const unicode = claim('encoding', 'U+54E6', { charset: 'unicode' })

test('a record with no claim that decides has no status', () => {
  expect(statusOf([])).toBeNull()
  expect(statusOf([claim('ids', '⿰口我'), claim('meaning', 'oh'), relation('哦', 'similar'), relation('哦', 'not_variant')])).toBeNull()
})

test('a Unicode code makes a record encoded, and another set does not', () => {
  expect(statusOf([unicode])).toBe('encoded')
  expect(statusOf([claim('encoding', 'A140', { charset: 'big5' })])).toBeNull()
})

test('unifiable needs no encoded value', () => {
  expect(statusOf([relation('⿰乂也', 'unifiable')])).toBe('unifiable')
})

test('a relation to another record decides nothing', () => {
  for (const relationship of ['unifiable', 'homograph', 'variant', 'erroneous']) expect(statusOf([relation('R+087A', relationship)])).toBeNull()
  expect(statusOf([relation('R+087A', 'unifiable'), relation('衛', 'variant')])).toBe('variant')
})

test('a homograph, variant or erroneous form of an encoded character takes that status', () => {
  expect(statusOf([relation('哦', 'homograph')])).toBe('homograph')
  expect(statusOf([relation('哦', 'variant')])).toBe('variant')
  expect(statusOf([relation('哦', 'erroneous')])).toBe('variant')
  expect(statusOf([relation('𲎿', 'variant')])).toBe('variant')
})

test('a relation to a description sequence, a private use character or several characters decides nothing', () => {
  for (const value of ['⿰乂也', '', '哦哦', '']) for (const relationship of ['homograph', 'variant', 'erroneous']) expect(statusOf([relation(value, relationship)])).toBeNull()
})

test('only the source of a simplification supplies variant status', () => {
  const source = relation('礦', 'simplified')
  const model = relation('广', 'analogical')
  expect(statusOf([model])).toBeNull()
  expect(statusOf([source, model])).toBe('variant')
  expect(statusOf([source, model, unicode])).toBe('encoded')
  expect(statusOf([relation('R+19E8', 'simplified')])).toBeNull()
})

test('the first rule that matches wins', () => {
  const homograph = relation('哦', 'homograph'), variant = relation('哦', 'variant'), unifiable = relation('我', 'unifiable')
  expect(statusOf([variant, homograph, unifiable, unicode])).toBe('encoded')
  expect(statusOf([variant, homograph, unifiable])).toBe('unifiable')
  expect(statusOf([variant, homograph])).toBe('homograph')
  expect(statusOf([variant])).toBe('variant')
})

test('incoming links describe the reverse direction of each simplification', () => {
  expect(incomingRelationship('simplified')).toBe('simplifiedTo')
  expect(incomingRelationship('analogical')).toBe('modelFor')
  expect(incomingRelationship('variant')).toBe('variant')
})

test('a variant or homograph names the encoded character that decided it', () => {
  expect(statusClaim([relation('R+087A', 'variant'), relation('衛', 'variant'), relation('卫', 'variant')])).toEqual({ status: 'variant', of: '衛' })
  expect(statusClaim([relation('衛', 'variant'), relation('哦', 'homograph')])).toEqual({ status: 'homograph', of: '哦' })
  expect(statusClaim([relation('⿰乂也', 'unifiable')])).toEqual({ status: 'unifiable', of: '⿰乂也' })
  expect(statusClaim([relation('衛', 'variant'), unicode])).toEqual({ status: 'encoded', of: null })
  expect(statusClaim([])).toBeNull()
})
