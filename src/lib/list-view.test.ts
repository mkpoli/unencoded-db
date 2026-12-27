import { expect, test } from 'bun:test'
import { listViewOf } from './list-view'
import { pageSizeOf } from './order'
import { pageColumns } from './tile-size'

test('a list is shown whole unless the reader chose pages', () => {
  expect([undefined, null, '', 'all', 'paged', 'pages'].map(listViewOf)).toEqual(['all', 'all', 'all', 'all', 'paged', 'all'])
})

test('a page can hold 10 by 10 or 16 by 16 records, laid out evenly when they fit', () => {
  expect(pageSizeOf('100')).toBe(100)
  expect(pageSizeOf('256')).toBe(256)
  expect(pageColumns(10 * 96 + 9 * 16, 96, 16, 100)).toBe(10)
  expect(pageColumns(16 * 64 + 15 * 8, 64, 8, 256)).toBe(16)
})
