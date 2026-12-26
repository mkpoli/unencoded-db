import decodeWebp, { init as initWebp } from '@jsquash/webp/decode.js'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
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

/** The part of a picture inside `region`, its longer side at most `side` pixels, with clear pixels on white. */
export async function grayRegion(bytes: Uint8Array, type: ImageType, size: { width: number; height: number }, region: Box, side: number, clear = false): Promise<Gray> {
  const [left, top, w, h] = region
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
        sum += (luma(image.data[at], image.data[at + 1], image.data[at + 2]) * alpha + 255 * (255 - alpha)) / 255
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
        data[at] = Math.min(255, luma(pixels[at * 4], pixels[at * 4 + 1], pixels[at * 4 + 2]) + 255 - alpha)
      }
      // A clear part of a picture is paper when the picture draws anything at all.
      if (!opaque && !clear) {
        const whole = await grayRegion(bytes, type, size, [0, 0, size.width, size.height], 64, true)
        if (whole.data.every(value => value === 255)) throw new Error('The picture could not be decoded.')
      }
    } finally { drawn.free() }
  } finally { drawing.free() }
  return { width, height, scale, data }
}
