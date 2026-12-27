import decodeWebp, { init as initWebp } from '@jsquash/webp/decode.js'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import { encode as encodePng } from 'fast-png'
import { Buffer } from 'node:buffer'
import type { Box } from '$lib/picture'
import type { ImageType } from '$lib/server/image'
import { compiled } from '$lib/server/wasm'

let initialized: Promise<void> | undefined
let webpInitialized: Promise<void> | undefined

export async function renderer() {
  initialized ??= import('@resvg/resvg-wasm/index_bg.wasm').then(async wasm => initWasm(await compiled(wasm.default))).catch(error => {
    initialized = undefined
    throw error
  })
  await initialized
}

export async function webpPixels(bytes: ArrayBuffer) {
  webpInitialized ??= import('@jsquash/webp/codec/dec/webp_dec.wasm').then(async ({ default: wasm }) => {
    const module = await compiled(wasm)
    await initWebp({
      instantiateWasm(imports: WebAssembly.Imports, receive: (instance: WebAssembly.Instance) => void) {
        const instance = new WebAssembly.Instance(module, imports)
        receive(instance)
        return instance.exports
      },
    })
  }).catch(error => {
    webpInitialized = undefined
    throw error
  })
  await webpInitialized
  return decodeWebp(bytes)
}

/** Lightness from 0 to 255 of a part of a picture, row by row. `scale` is how many of its pixels make one of the picture's. */
export type Gray = { width: number; height: number; scale: number; data: Uint8Array }

const luma = (r: number, g: number, b: number) => (r * 77 + g * 150 + b * 29) >> 8

/** The part of a picture inside `region`, its longer side at most `side` pixels, with clear pixels on white. With
 * `channel`, 0 to 2, it holds the red, green or blue alone: coloured ink can be as light as the paper and still differ there. */
export async function grayRegion(bytes: Uint8Array, type: ImageType, size: { width: number; height: number }, region: Box, side: number, { clear = false, channel }: { clear?: boolean; channel?: 0 | 1 | 2 } = {}): Promise<Gray> {
  const [left, top, w, h] = region, tone = channel === undefined ? luma : (...rgb: [number, number, number]) => rgb[channel]
  const scale = Math.min(1, side / Math.max(w, h))
  const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale))
  const data = new Uint8Array(width * height)
  if (type === 'image/webp') {
    const image = await webpPixels(bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer as ArrayBuffer : bytes.slice().buffer)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const y0 = top + Math.floor(y / scale), y1 = Math.max(y0 + 1, top + Math.floor((y + 1) / scale))
      const x0 = left + Math.floor(x / scale), x1 = Math.max(x0 + 1, left + Math.floor((x + 1) / scale))
      let sum = 0, count = 0
      for (let v = y0; v < Math.min(y1, image.height); v++) for (let u = x0; u < Math.min(x1, image.width); u++) {
        const at = (v * image.width + u) * 4, alpha = image.data[at + 3]
        sum += (tone(image.data[at], image.data[at + 1], image.data[at + 2]) * alpha + 255 * (255 - alpha)) / 255
        count++
      }
      data[y * width + x] = count ? sum / count : 255
    }
    return { width, height, scale, data }
  }
  await renderer()
  const href = `data:${type};base64,${Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')}`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${left} ${top} ${w} ${h}" preserveAspectRatio="none"><image href="${href}" width="${size.width}" height="${size.height}" preserveAspectRatio="none"/></svg>`
  const drawing = new Resvg(svg, { font: { loadSystemFonts: false } })
  try {
    const drawn = drawing.render()
    try {
      // The pixels come multiplied by their alpha. A picture the renderer cannot decode is left out of its drawing.
      const pixels = drawn.pixels
      let opaque = false
      for (let at = 0; at < data.length; at++) {
        const alpha = pixels[at * 4 + 3]
        opaque ||= alpha > 0
        data[at] = Math.min(255, tone(pixels[at * 4], pixels[at * 4 + 1], pixels[at * 4 + 2]) + 255 - alpha)
      }
      // A clear part of a picture is paper when the picture draws anything at all.
      if (!opaque && !clear) {
        const whole = await grayRegion(bytes, type, size, [0, 0, size.width, size.height], 64, { clear: true })
        if (whole.data.every(value => value === 255)) throw new Error('The picture could not be decoded.')
      }
    } finally { drawn.free() }
  } finally { drawing.free() }
  return { width, height, scale, data }
}

/** A PNG of the part of a picture inside `region`, its longer side `side` pixels, with `box` outlined in red. The line
 * runs outside the box, clear of the strokes in it. */
export async function boxView(bytes: Uint8Array, type: ImageType, size: { width: number; height: number }, region: Box, box: Box, side: number): Promise<Uint8Array> {
  // Room for the red line beside a box that touches the picture's edge.
  const room = Math.ceil(3 * Math.max(region[2], region[3]) / side)
  const left = region[0] - room, top = region[1] - room, w = region[2] + room * 2, h = region[3] + room * 2
  const scale = side / Math.max(w, h), width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale))
  let source = { bytes, type: type as string, x: 0, y: 0, width: size.width, height: size.height }
  if (type === 'image/webp') {
    // The renderer reads no WebP, so the region is cut out of the decoded pixels, averaged down when far larger than the view.
    const image = await webpPixels(bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer as ArrayBuffer : bytes.slice().buffer)
    const step = Math.max(1, Math.floor(Math.max(w, h) / (side * 2)))
    const [from, above] = region, across = Math.ceil(region[2] / step), down = Math.ceil(region[3] / step), data = new Uint8Array(across * down * 3)
    for (let y = 0; y < down; y++) for (let x = 0; x < across; x++) {
      const sum = [0, 0, 0]
      let count = 0
      for (let v = above + y * step; v < Math.min(image.height, above + (y + 1) * step); v++) for (let u = from + x * step; u < Math.min(image.width, from + (x + 1) * step); u++) {
        const at = (v * image.width + u) * 4, alpha = image.data[at + 3]
        for (let channel = 0; channel < 3; channel++) sum[channel] += (image.data[at + channel] * alpha + 255 * (255 - alpha)) / 255
        count++
      }
      for (let channel = 0; channel < 3; channel++) data[(y * across + x) * 3 + channel] = count ? sum[channel] / count : 255
    }
    source = { bytes: encodePng({ width: across, height: down, data, channels: 3 }), type: 'image/png', x: from, y: above, width: across * step, height: down * step }
  }
  await renderer()
  const line = 2 / scale, [x, y, wide, tall] = box
  const href = `data:${source.type};base64,${Buffer.from(source.bytes.buffer, source.bytes.byteOffset, source.bytes.byteLength).toString('base64')}`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${left} ${top} ${w} ${h}" preserveAspectRatio="none"><rect x="${left}" y="${top}" width="${w}" height="${h}" fill="#fff"/><image href="${href}" x="${source.x}" y="${source.y}" width="${source.width}" height="${source.height}" preserveAspectRatio="none"/><rect x="${x - line / 2}" y="${y - line / 2}" width="${wide + line}" height="${tall + line}" fill="none" stroke="#e00020" stroke-width="${line}"/></svg>`
  const drawing = new Resvg(svg, { font: { loadSystemFonts: false } })
  try {
    const drawn = drawing.render()
    try {
      // Thirty-two steps of each colour show a stroke as well, in a fraction of the bytes.
      const pixels = drawn.pixels, data = new Uint8Array(width * height * 3)
      for (let at = 0; at < width * height; at++) for (let channel = 0; channel < 3; channel++) data[at * 3 + channel] = Math.round(Math.round(pixels[at * 4 + channel] * 31 / 255) * 255 / 31)
      return encodePng({ width, height, data, channels: 3 })
    } finally { drawn.free() }
  } finally { drawing.free() }
}
