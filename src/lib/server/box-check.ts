import type { Box } from '$lib/picture'
import type { Gray } from '$lib/server/pixels'

// Whether a box drawn on a picture holds one whole character, told from the ink alone. The thresholds were set
// on 230 boxes judged by eye in 11 books: of 107 that were off the character `cuts` tells 74, and of 123 right
// ones 9. A box that stands squarely on another character looks right to all of these.

/** How far around a box is read, as a share of its longer side. */
export const MARGIN = 0.75
/** The longer side, in pixels, that a box and its surroundings are read at. */
export const READ_SIDE = 200

/** The part of a picture read to judge a box. */
export function around([x, y, w, h]: Box, width: number, height: number): Box {
  const margin = Math.round(Math.max(w, h) * MARGIN)
  const left = Math.max(0, x - margin), top = Math.max(0, y - margin)
  return [left, top, Math.min(width, x + w + margin) - left, Math.min(height, y + h + margin) - top]
}

export type BoxFault =
  /** Nothing is drawn in the box, and there is ink beside it. */
  | { kind: 'blank' }
  | { kind: 'faint' }
  /** The outline crosses strokes that a box of the same size at `free` does not. */
  | { kind: 'cuts'; free: Box }
  | { kind: 'loose' }
  | { kind: 'several' }

/** The least step in lightness, of 255, that counts as a stroke on paper. */
const STROKE = 30

const middleOf = (values: Uint8Array) => Uint8Array.from(values).sort()[values.length >> 1]

/** Whether a part of a picture is bare: next to none of it differs from its middle lightness, apart from what reaches in
 * at the edges, such as a column rule or a neighbour. Strokes along two edges or more, as of a thin 厂 or 囗, are a
 * character. */
export function bare({ data, width, height }: Pick<Gray, 'data' | 'width' | 'height'>) {
  const middle = middleOf(data), across = Math.floor(width * 0.05), down = Math.floor(height * 0.05)
  const left = new Set<number>(), right = new Set<number>(), top = new Set<number>(), bottom = new Set<number>()
  let within = 0
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (Math.abs(data[y * width + x] - middle) < STROKE) continue
    if (x >= across && x < width - across && y >= down && y < height - down) within++
    if (x < across) left.add(y)
    if (x >= width - across) right.add(y)
    if (y < down) top.add(x)
    if (y >= height - down) bottom.add(x)
  }
  const along = [left.size / height, right.size / height, top.size / width, bottom.size / width].filter(reach => reach > 1 / 3)
  return within <= data.length * 0.002 && along.length < 2
}

/** The two classes of lightness that part a region best (Otsu), and the lightness between them. */
function split(data: Uint8Array) {
  const counts = new Array<number>(256).fill(0)
  for (const value of data) counts[value]++
  const total = counts.reduce((sum, count, value) => sum + count * value, 0)
  let below = 0, sum = 0, best = -1, at = 128, contrast = 0
  for (let value = 0; value < 256; value++) {
    below += counts[value]
    sum += counts[value] * value
    const above = data.length - below
    if (!below) continue
    if (!above) break
    const apart = (total - sum) / above - sum / below, between = below * above * apart ** 2
    if (between > best) { best = between; at = value; contrast = apart }
  }
  return { at, contrast }
}

/** Ink as ones: the rarer of the two classes, so that a rubbing's light strokes count. Frame and column lines, straight
 * runs through most of the region, are left out. */
function inkOf({ data, width, height }: Gray, at: number) {
  let dark = 0
  for (const value of data) if (value <= at) dark++
  const darkInk = dark <= data.length * 0.55
  const ink = Uint8Array.from(data, value => Number(value <= at === darkInk))
  const lines: number[] = []
  const run = (length: number, reach: number, cell: (step: number) => number) => {
    let start = 0
    for (let step = 0; step <= length; step++) {
      if (step < length && ink[cell(step)]) continue
      if (step - start > reach) for (let each = start; each < step; each++) lines.push(cell(each))
      start = step + 1
    }
  }
  for (let x = 0; x < width; x++) run(height, height * 0.6, y => y * width + x)
  for (let y = 0; y < height; y++) run(width, width * 0.6, x => y * width + x)
  for (const cell of lines) ink[cell] = 0
  return ink
}

/** The runs of a profile that hold ink, parted by gaps of at least `gap`. */
function pieces(profile: readonly boolean[], gap: number) {
  let count = 0, empty = gap
  for (const filled of profile) {
    if (filled) { if (empty >= gap) count++; empty = 0 } else empty++
  }
  return count
}

/** What is wrong with a box, read on the part of the picture `around` it. */
export function boxFaults(gray: Gray, region: Box, box: Box): BoxFault[] {
  const { width, height, scale, data } = gray
  const w = Math.max(1, Math.round(box[2] * scale)), h = Math.max(1, Math.round(box[3] * scale))
  const x = Math.min(width - 1, Math.max(0, Math.round((box[0] - region[0]) * scale))), y = Math.min(height - 1, Math.max(0, Math.round((box[1] - region[1]) * scale)))
  const { at, contrast } = split(data)
  const ink = inkOf(gray, at)

  // Ink in any rectangle, from sums over the region.
  const sums = new Int32Array((width + 1) * (height + 1))
  for (let v = 0; v < height; v++) for (let u = 0; u < width; u++) sums[(v + 1) * (width + 1) + u + 1] = sums[v * (width + 1) + u + 1] + sums[(v + 1) * (width + 1) + u] - sums[v * (width + 1) + u] + ink[v * width + u]
  const inside = (left: number, top: number, wide: number, tall: number) => {
    const right = Math.min(width, left + wide), bottom = Math.min(height, top + tall)
    return sums[bottom * (width + 1) + right] - sums[top * (width + 1) + right] - sums[bottom * (width + 1) + left] + sums[top * (width + 1) + left]
  }
  const held = inside(x, y, w, h), share = held / (w * h)

  const wide = Math.min(w, width - x), tall = Math.min(h, height - y), values = new Uint8Array(wide * tall)
  for (let v = 0; v < tall; v++) values.set(data.subarray((y + v) * width + x, (y + v) * width + x + wide), v * wide)
  // A box drawn close around one solid stroke is as even as paper, and is ink.
  const middle = middleOf(values), paper = share < 0.5 && Math.abs(middle - middleOf(data)) < STROKE
  if (contrast >= 50 && paper && bare({ data: values, width: wide, height: tall })) {
    // A line or a neighbour goes on outside the box. A stroke that ends inside it may be the character, so what
    // is joined to ink outside is taken away, and the rest has to be next to nothing.
    // Darker than the paper is -1 and lighter 1; only cells of one tone, side by side, are joined.
    const tone = (u: number, v: number) => { const apart = u >= 0 && v >= 0 && u < width && v < height ? data[v * width + u] - middle : 0; return Math.abs(apart) < STROKE ? 0 : Math.sign(apart) }
    const joined = new Set<number>(), next: [number, number][] = []
    const join = (u: number, v: number, from: number) => {
      if (u < x || u >= x + wide || v < y || v >= y + tall || !from || tone(u, v) !== from || joined.has(v * width + u)) return
      joined.add(v * width + u)
      next.push([u, v])
    }
    for (let v = y; v < y + tall; v++) { join(x, v, tone(x - 1, v)); join(x + wide - 1, v, tone(x + wide, v)) }
    for (let u = x; u < x + wide; u++) { join(u, y, tone(u, y - 1)); join(u, y + tall - 1, tone(u, y + tall)) }
    for (let cell = next.pop(); cell; cell = next.pop()) {
      const [u, v] = cell, own = tone(u, v)
      join(u - 1, v, own); join(u + 1, v, own); join(u, v - 1, own); join(u, v + 1, own)
    }
    const left = values.reduce((count, value) => count + Number(Math.abs(value - middle) >= STROKE), 0) - joined.size
    return [{ kind: left <= values.length * 0.002 ? 'blank' : 'faint' }]
  }
  const columns = Array.from({ length: w }, (_, u) => x + u < width && inside(x + u, y, 1, h) > 0)
  const rows = Array.from({ length: h }, (_, v) => y + v < height && inside(x, y + v, w, 1) > 0)
  const extent = (profile: readonly boolean[]) => profile.lastIndexOf(true) - profile.indexOf(true) + 1
  const loose = extent(columns) * extent(rows) < w * h * 0.25
  if (contrast < 25 || share < 0.02) return [{ kind: 'faint' }]
  if (share < 0.06) return [{ kind: loose ? 'loose' : 'faint' }]

  const faults: BoxFault[] = []
  // Ink on both sides of the outline, as a share of each side's length.
  const cell = (u: number, v: number) => u >= 0 && v >= 0 && u < width && v < height ? ink[v * width + u] : 0
  const crossed = (left: number, top: number) => {
    let upright = 0, level = 0
    for (let v = top; v < top + h; v++) upright += (cell(left, v) & cell(left - 1, v)) + (cell(left + w - 1, v) & cell(left + w, v))
    for (let u = left; u < left + w; u++) level += (cell(u, top) & cell(u, top - 1)) + (cell(u, top + h - 1) & cell(u, top + h))
    return upright / (2 * h) + level / (2 * w)
  }
  const now = crossed(x, y)
  let least = now, dx = 0, dy = 0
  const reachX = Math.round(w * 0.6), reachY = Math.round(h * 0.6)
  for (let v = -reachY; v <= reachY; v += 2) for (let u = -reachX; u <= reachX; u += 2) {
    if (x + u < 0 || y + v < 0 || x + u + w > width || y + v + h > height) continue
    if (inside(x + u, y + v, w, h) < held * 0.85) continue
    const there = crossed(x + u, y + v)
    if (there < least - 0.01) { least = there; dx = u; dy = v }
  }
  if (now - least > 0.1 && Math.hypot(dx / w, dy / h) > 0.3) faults.push({ kind: 'cuts', free: [Math.round(box[0] + dx / scale), Math.round(box[1] + dy / scale), box[2], box[3]] })

  if (loose) faults.push({ kind: 'loose' })
  const across = pieces(columns, Math.max(2, w * 0.05)), down = pieces(rows, Math.max(2, h * 0.05))
  if (Math.max(box[2] / box[3], box[3] / box[2]) >= 2.4 || (across >= 2 && down >= 2 && across + down >= 5)) faults.push({ kind: 'several' })
  return faults
}
