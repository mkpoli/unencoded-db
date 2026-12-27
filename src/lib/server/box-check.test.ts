import { expect, test } from 'bun:test'
import { decode, encode } from 'fast-png'
import type { Box } from '$lib/picture'
import { around, boxFaults, READ_SIDE } from './box-check'
import { checkInk } from './entry-check'
import { boxView, grayRegion } from './pixels'

const W = 400, H = 400
/** A page of 田-shaped characters, 40 pixels a side, on a grid 60 pixels apart: strokes 4 pixels wide. */
function page({ paper = 235, ink = 30, rule = false, only }: { paper?: number; ink?: number; rule?: boolean; only?: [number, number] } = {}) {
  const data = new Uint8Array(W * H).fill(paper)
  const bar = (x: number, y: number, w: number, h: number) => { for (let v = y; v < y + h; v++) for (let u = x; u < x + w; u++) data[v * W + u] = ink }
  for (let row = 0; row < 6; row++) for (let column = 0; column < 6; column++) {
    if (only && (only[0] !== column || only[1] !== row)) continue
    const x = 20 + column * 60, y = 20 + row * 60
    for (const at of [0, 18, 36]) { bar(x, y + at, 40, 4); bar(x + at, y, 4, 40) }
  }
  if (rule) for (let column = 0; column <= 6; column++) bar(9 + column * 60, 0, 2, H)
  return encode({ width: W, height: H, data, channels: 1 })
}
const judge = async (png: Uint8Array, box: Box) => {
  const region = around(box, W, H)
  return boxFaults(await grayRegion(png, 'image/png', { width: W, height: H }, region, READ_SIDE), region, box)
}

test('a box around one whole character has no fault, in dark or light ink and beside column lines', async () => {
  for (const png of [page(), page({ paper: 20, ink: 220 }), page({ rule: true })]) expect(await judge(png, [137, 137, 46, 46])).toEqual([])
})

test('a box half off the character cuts strokes, and the answer names a place where it does not', async () => {
  const [fault, ...rest] = await judge(page(), [157, 141, 46, 46])
  expect(rest).toEqual([])
  if (fault?.kind !== 'cuts') throw new Error(JSON.stringify(fault))
  // The nearest characters stand at x 140 and 200; a box free of cuts holds one of them whole.
  const [x, y] = fault.free
  expect([140, 200].some(left => x <= left && x + 46 >= left + 40)).toBe(true)
  expect(y <= 140 && y + 46 >= 180).toBe(true)
})

test('blank paper is told apart from a picture without contrast', async () => {
  expect(await judge(page({ only: [2, 2] }), [190, 150, 30, 30])).toEqual([{ kind: 'blank' }])
  expect(await judge(page({ only: [0, 0] }), [300, 300, 40, 40])).toEqual([{ kind: 'faint' }])
})

test('a thin or pale stroke beside heavy ink is not blank paper', async () => {
  const draw = (strokes: [number, number, number, number, number][]) => {
    const data = new Uint8Array(W * H).fill(235)
    for (const [x, y, w, h, ink] of strokes) for (let v = y; v < y + h; v++) for (let u = x; u < x + w; u++) data[v * W + u] = ink
    return encode({ width: W, height: H, data, channels: 1 })
  }
  const heavy: [number, number, number, number, number] = [50, 50, 20, 100, 20]
  for (const strokes of [[heavy, [87, 100, 25, 1, 20]], [heavy, [85, 90, 30, 3, 180], [98, 85, 3, 30, 180]]] as [number, number, number, number, number][][]) {
    expect((await judge(draw(strokes), [80, 80, 40, 40])).map(fault => fault.kind)).not.toContain('blank')
  }
})

test('a box close around one solid stroke is not blank paper', async () => {
  const data = new Uint8Array(W * H).fill(235)
  for (let v = 100; v < 104; v++) data.fill(30, v * W + 80, v * W + 120)
  const kinds = async (box: Box) => (await judge(encode({ width: W, height: H, data, channels: 1 }), box)).map(fault => fault.kind)
  expect(await kinds([80, 100, 40, 4])).not.toContain('blank')
  expect(await kinds([80, 60, 40, 30])).toContain('blank')
})

test('any ink in a box, a line at its edge included, keeps it from being called blank', async () => {
  const kinds = async (...strokes: [number, number, number, number][]) => {
    const data = new Uint8Array(W * H).fill(235)
    for (const [x, y, w, h] of [[20, 20, 100, 100], ...strokes]) for (let v = y; v < y + h; v++) data.fill(20, v * W + x, v * W + x + w)
    return (await judge(encode({ width: W, height: H, data, channels: 1 }), [150, 150, 100, 100])).map(fault => fault.kind)
  }
  expect(await kinds()).toEqual(['blank'])
  expect(await kinds([160, 151, 80, 3])).not.toContain('blank')
  expect(await kinds([247, 100, 3, 200])).not.toContain('blank')
})

test('a stroke in a crowded or specked place is not taken for blank paper', async () => {
  const kinds = async (paper: number, box: Box, rects: [number, number, number, number, number][]) => {
    const data = new Uint8Array(W * H).fill(paper)
    for (const [x, y, w, h, tone] of rects) for (let v = y; v < y + h; v++) data.fill(tone, v * W + x, v * W + x + w)
    return (await judge(encode({ width: W, height: H, data, channels: 1 }), box)).map(fault => fault.kind)
  }
  // More ink than paper around a solid stroke; a speck diagonally off a stroke; a bright speck beside a dark one.
  expect(await kinds(235, [80, 100, 40, 20], [[80, 100, 40, 20, 30], [50, 70, 58, 29, 30], [92, 121, 58, 29, 30]])).not.toContain('blank')
  expect(await kinds(235, [80, 100, 40, 20], [[80, 100, 40, 20, 30], [50, 70, 48, 28, 30], [102, 70, 48, 28, 30], [50, 122, 48, 28, 30], [102, 122, 48, 28, 30]])).not.toContain('blank')
  expect(await kinds(235, [80, 100, 40, 20], [[50, 100, 100, 20, 30], [50, 70, 55, 20, 30], [95, 130, 55, 20, 30]])).not.toContain('blank')
  expect(await kinds(235, [150, 150, 90, 90], [[20, 20, 100, 100, 20], [160, 150, 70, 3, 20], [159, 149, 1, 1, 20]])).not.toContain('blank')
  // A white stroke in a dark strip beside a light margin.
  expect(await kinds(235, [80, 100, 40, 8], [[76, 0, 49, 400, 25], [80, 100, 40, 8, 235]])).not.toContain('blank')
  expect(await kinds(235, [150, 150, 80, 80], [[20, 20, 100, 100, 20], [160, 150, 60, 3, 20], [159, 149, 1, 1, 20]])).not.toContain('blank')
  expect(await kinds(215, [150, 150, 80, 80], [[20, 20, 100, 100, 20], [150, 150, 60, 3, 20], [149, 150, 1, 3, 255]])).not.toContain('blank')
})

test('pale and red characters beside dark ink are not refused, and flat paper is', async () => {
  const refused = async (paper: number[], ink: number[] | null) => {
    const data = new Uint8Array(W * H * 3)
    const fill = (x: number, y: number, w: number, h: number, tone: number[]) => { for (let v = y; v < y + h; v++) for (let u = x; u < x + w; u++) data.set(tone, (v * W + u) * 3) }
    fill(0, 0, W, H, paper)
    fill(50, 50, 40, 120, [20, 20, 20])
    if (ink) for (const at of [0, 18, 36]) { fill(100, 100 + at, 40, 4, ink); fill(100 + at, 100, 4, 40, ink) }
    const png = encode({ width: W, height: H, data, channels: 3 })
    return (await checkInk([{ key: 'x', type: 'image/png', width: W, height: H, box: '[[97,97,46,46]]', bytes: async () => png }])).refused.length
  }
  expect(await refused([235, 235, 235], null)).toBe(1)
  expect(await refused([235, 235, 235], [216, 216, 216])).toBe(0)
  expect(await refused([235, 220, 180], [225, 200, 165])).toBe(0)
  expect(await refused([195, 195, 195], [255, 175, 150])).toBe(0)
  expect(await refused([238, 222, 186], [185, 212, 232])).toBe(0)
  expect(await refused([238, 222, 186], [242, 194, 184])).toBe(0)
})

test('a view holds the whole red outline at a picture\'s edge', async () => {
  const red = (view: ReturnType<typeof decode>, x: number, y: number) => { const at = (y * view.width + x) * view.channels; return view.data[at] > 180 && view.data[at + 1] < 60 }
  const view = decode(await boxView(page(), 'image/png', { width: W, height: H }, [0, 0, W, H], [0, 0, W, H], 320))
  const middle = 160, near = Array.from({ length: 8 }, (_, at) => at)
  for (const side of [near.some(at => red(view, at, middle)), near.some(at => red(view, 319 - at, middle)), near.some(at => red(view, middle, at)), near.some(at => red(view, middle, 319 - at))]) expect(side).toBe(true)
})

test('a box much larger than the character, or over several, is told', async () => {
  expect((await judge(page({ only: [2, 2] }), [100, 100, 120, 120])).map(fault => fault.kind)).toEqual(['loose'])
  expect((await judge(page(), [137, 137, 166, 166])).map(fault => fault.kind)).toEqual(['several'])
  expect((await judge(page(), [137, 137, 166, 46])).map(fault => fault.kind)).toEqual(['several'])
})

test('a clear part of a picture is paper', async () => {
  const data = new Uint8Array(W * H * 4)
  for (let v = 20; v < 60; v++) for (let u = 20; u < 60; u++) data[(v * W + u) * 4 + 3] = 255
  const png = encode({ width: W, height: H, data, channels: 4 }), size = { width: W, height: H }
  expect((await grayRegion(png, 'image/png', size, [200, 200, 40, 40], READ_SIDE)).data.every(value => value === 255)).toBe(true)
  expect((await grayRegion(png, 'image/png', size, [30, 30, 10, 10], READ_SIDE)).data.every(value => value === 0)).toBe(true)
})

test('a picture that cannot be decoded is an error, not blank paper', async () => {
  const broken = page().slice(0, 60)
  expect(grayRegion(broken, 'image/png', { width: W, height: H }, [0, 0, 50, 50], READ_SIDE)).rejects.toThrow()
})
