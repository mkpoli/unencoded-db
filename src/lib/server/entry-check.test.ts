import { expect, test } from 'bun:test'
import { encode } from 'fast-png'
import { checkInk } from './entry-check'

test('a box is cut to its picture, and one wholly outside is told', async () => {
  const side = 100, data = new Uint8Array(side * side * 3).fill(255)
  for (let y = 20; y < 60; y++) for (let x = 0; x < 30; x++) if ((x + y) % 8 < 3) data.fill(0, (y * side + x) * 3, (y * side + x) * 3 + 3)
  const bytes = encode({ width: side, height: side, data, channels: 3 })
  const check = (box: number[]) => checkInk([{ key: 'a', type: 'image/png', width: side, height: side, box: JSON.stringify([box]), bytes: async () => bytes }], true)
  const cut = await check([-10.4, 18.5, 42.2, 43])
  expect(cut.refused).toEqual([])
  expect(cut.views.map(view => view.box)).toEqual([[0, 19, 32, 43]])
  for (const box of [[150, 150, 20, 20], [-50, 0, 20, 20], [10, 10, 0, 0]]) {
    const found = await check(box)
    expect(found).toMatchObject({ refused: [], views: [] })
    expect(found.warnings).toEqual([expect.stringContaining('outside the picture')])
  }
})
