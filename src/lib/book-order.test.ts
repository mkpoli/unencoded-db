import { expect, test } from 'bun:test'
import { charOrderOf, pageOrderOf, parseChineseNumeral, UNBOXED, UNPAGED } from './book-order'

test('parseChineseNumeral handles standard and shorthand forms', () => {
  expect(parseChineseNumeral('一')).toBe(1)
  expect(parseChineseNumeral('十')).toBe(10)
  expect(parseChineseNumeral('十二')).toBe(12)
  expect(parseChineseNumeral('二十五')).toBe(25)
  expect(parseChineseNumeral('廿三')).toBe(23)
  expect(parseChineseNumeral('卅二')).toBe(32)
  expect(parseChineseNumeral('一百零三')).toBe(103)
  expect(parseChineseNumeral('一〇三')).toBe(103)
  expect(parseChineseNumeral('invalid')).toBeNull()
})

test('pageOrderOf sorts natural page numbers, sides, volumes, Chinese, and Roman front matter', () => {
  const ordered = [
    'p. ii',
    'p. iv',
    '1',
    'p. 2',
    'p. 2a',
    'p. 2b',
    '第2頁裏',
    'p. 10',
    'pp. 12-15',
    '12表',
    '12裏',
    '第十二頁',
    '１５',
    '二十五',
    '巻1 p. 200',
    '巻2 p. 1',
    '卷三 第5頁',
    'cover',
    '',
    null,
  ]
  const keys = ordered.map(pageOrderOf)
  // Front matter sorts before page 1
  expect(keys[0]).toBeLessThan(keys[1])
  expect(keys[1]).toBeLessThan(keys[2])
  // Natural numeric order (2 < 10 < 12 < 15 < 25)
  expect(pageOrderOf('p. 2')).toBeLessThan(pageOrderOf('p. 10'))
  expect(pageOrderOf('p. 10')).toBeLessThan(pageOrderOf('pp. 12-15'))
  expect(pageOrderOf('pp. 12-15')).toBeLessThan(pageOrderOf('１５'))
  expect(pageOrderOf('１５')).toBeLessThan(pageOrderOf('二十五'))
  // Folio sides: bare < recto/a/表/上/右 < 中 < verso/b/裏/下/左
  expect(pageOrderOf('12')).toBeLessThan(pageOrderOf('12a'))
  expect(pageOrderOf('12a')).toBeLessThan(pageOrderOf('12b'))
  expect(pageOrderOf('12r')).toBeLessThan(pageOrderOf('12v'))
  expect(pageOrderOf('12表')).toBeLessThan(pageOrderOf('12裏'))
  expect(pageOrderOf('12オ')).toBeLessThan(pageOrderOf('12ウ'))
  expect(pageOrderOf('12上')).toBeLessThan(pageOrderOf('12中'))
  expect(pageOrderOf('12中')).toBeLessThan(pageOrderOf('12下'))
  expect(pageOrderOf('12右')).toBeLessThan(pageOrderOf('12左'))
  // Volume order overrides page number
  expect(pageOrderOf('巻1 p. 200')).toBeLessThan(pageOrderOf('巻2 p. 1'))
  expect(pageOrderOf('上巻 99')).toBeLessThan(pageOrderOf('下巻 1'))
  expect(pageOrderOf('Vol. 2, p. 15')).toBeLessThan(pageOrderOf('Vol. 3, p. 1'))
  // Unpaged sorts last
  expect(pageOrderOf('cover')).toBe(UNPAGED)
  expect(pageOrderOf('')).toBe(UNPAGED)
  expect(pageOrderOf(null)).toBe(UNPAGED)
  expect(pageOrderOf('卷三 第5頁')).toBeLessThan(UNPAGED)
})

test('charOrderOf orders boxes right-to-left by column and top-to-bottom within a column', () => {
  const mk = (box: [number, number, number, number]) =>
    charOrderOf([{ image_w: 1000, image_h: 1000, box: JSON.stringify([box]) }])
  const rightTop = mk([850, 100, 40, 40])
  const rightBottom = mk([845, 700, 40, 40])
  const leftTop = mk([150, 100, 40, 40])
  const leftBottom = mk([155, 700, 40, 40])

  expect(rightTop).toBeLessThan(rightBottom)
  expect(rightBottom).toBeLessThan(leftTop)
  expect(leftTop).toBeLessThan(leftBottom)
  expect(leftBottom).toBeLessThan(UNBOXED)
  expect(charOrderOf([])).toBe(UNBOXED)
  expect(charOrderOf([{ image_w: 1000, image_h: 1000, box: null }])).toBe(UNBOXED)
})
