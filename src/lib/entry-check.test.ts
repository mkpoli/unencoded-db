import { expect, test } from 'bun:test'
import { isDescription } from 'ids-input'
import { descriptionsIn, lettersOf, quotesAnother, READINGS_MIN, strangeLetters } from './entry-check'

const claim = (kind: 'ids' | 'encoding' | 'relation', value: string) => ({ kind, value, data: null })

test('descriptions are read out of running words', () => {
  expect(descriptionsIn('「⿰口杉」：⿱⿰木木火，又⿳士冖亐也')).toEqual(['⿰口杉', '⿱⿰木木火', '⿳士冖亐'])
  expect(descriptionsIn('⿰&CDP-8BB1;木、⿰{12}木')).toEqual(['⿰&CDP-8BB1;木', '⿰{12}木'].filter(isDescription))
  expect(descriptionsIn('⿰口，⿱')).toEqual([])
  expect(descriptionsIn('⿰'.repeat(5000))).toEqual([])
  expect(descriptionsIn('no description')).toEqual([])
})

test('a quotation with another description is told', () => {
  expect(quotesAnother([claim('ids', '⿰口杉')], ['⿰口彬，pin'])).toEqual(['⿰口彬'])
})

test('a quotation that shows the character in another way is left alone', () => {
  const own = claim('ids', '⿰口杉')
  expect(quotesAnother([own], ['⿰口杉與⿰口彬'])).toEqual([])
  expect(quotesAnother([own], ['〓，見⿰口彬'])).toEqual([])
  expect(quotesAnother([own], ['no description'])).toEqual([])
  expect(quotesAnother([own, claim('encoding', 'U+20000')], ['𠀀，見⿰口彬'])).toEqual([])
  expect(quotesAnother([own, claim('relation', '衫')], ['衫，見⿰口彬'])).toEqual([])
  expect(quotesAnother([], ['⿰口彬'])).toEqual([])
  // Another registry's code may lie beyond Unicode.
  expect(quotesAnother([own, claim('encoding', 'U+FFFFFF')], ['⿰口彬'])).toEqual(['⿰口彬'])
})

test('a letter or tone mark the source does not use is told once the source has enough readings', () => {
  const others = Array.from({ length: READINGS_MIN }, (_, index) => ['ngaì', 'pau5', 'tɯ²'][index % 3])
  expect(strangeLetters('ngaï', others)).toEqual(['\u0308'])
  expect(strangeLetters('NGAU³', others)).toEqual([])
  expect(strangeLetters('zu', others)).toEqual(['z'])
  expect(strangeLetters('zu', others.slice(1))).toEqual([])
  expect([...lettersOf('ɑ̀5 [漢]')]).toEqual(['a', '\u0300'])
})
