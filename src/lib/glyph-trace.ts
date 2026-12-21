import { contours } from 'd3-contour'
import { Path } from 'opentype.js'

export type ImageBox = { left: number; top: number; width: number; height: number }

/** Traces a square RGBA canvas (composited on white) into an OpenType glyph outline. */
export function traceRgba(data: Uint8Array | Uint8ClampedArray, size: number, evidence?: ImageBox): Path {
  const ink = Array.from({ length: size * size }, (_, i) =>
    255 - (data[4 * i] * 0.299 + data[4 * i + 1] * 0.587 + data[4 * i + 2] * 0.114))
  if (evidence) {
    const left = Math.max(0, Math.min(size - 1, Math.floor(evidence.left)))
    const right = Math.max(0, Math.min(size - 1, size - 1 - left))
    const top = Math.max(0, Math.min(size - 1, Math.floor(evidence.top)))
    const bottom = Math.max(0, Math.min(size - 1, size - 1 - top))
    const corners = [ink[top * size + left], ink[top * size + right], ink[bottom * size + left], ink[bottom * size + right]]
    if (corners.filter(value => value > 128).length >= 3) {
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const i = y * size + x
          ink[i] = x >= left && x <= right && y >= top && y <= bottom ? 255 - ink[i] : 0
        }
      }
    }
  }
  const shape = contours().size([size, size]).contour(ink, 128)
  const path = new Path()
  for (const polygon of shape.coordinates) {
    for (const ring of polygon) {
      ring.slice(0, -1).forEach(([x, y], i) => {
        const px = x * 1000 / size, py = 880 - y * 1000 / size
        if (i === 0) path.moveTo(px, py)
        else path.lineTo(px, py)
      })
      path.close()
    }
  }
  return path
}

/** Scales an RGBA source image into a white-backed square buffer and traces its contours. */
export function traceSourceRgba(source: Uint8Array | Uint8ClampedArray, width: number, height: number, size: number, evidence = false): Path {
  if (width < 1 || height < 1) return new Path()
  const scale = size / Math.max(width, height)
  const w = width * scale, h = height * scale
  const left = (size - w) / 2, top = (size - h) / 2
  const canvas = new Uint8Array(size * size * 4)
  canvas.fill(255)
  const x0 = Math.max(0, Math.floor(left)), x1 = Math.min(size, Math.ceil(left + w))
  const y0 = Math.max(0, Math.floor(top)), y1 = Math.min(size, Math.ceil(top + h))
  for (let y = y0; y < y1; y++) {
    const sy = Math.min(height - 1, Math.max(0, Math.floor((y + 0.5 - top) / scale)))
    for (let x = x0; x < x1; x++) {
      const sx = Math.min(width - 1, Math.max(0, Math.floor((x + 0.5 - left) / scale)))
      const from = (sy * width + sx) * 4
      const to = (y * size + x) * 4
      const alpha = source[from + 3] / 255
      const bg = 255 * (1 - alpha)
      canvas[to] = Math.round(source[from] * alpha + bg)
      canvas[to + 1] = Math.round(source[from + 1] * alpha + bg)
      canvas[to + 2] = Math.round(source[from + 2] * alpha + bg)
      canvas[to + 3] = 255
    }
  }
  return traceRgba(canvas, size, evidence ? { left, top, width: w, height: h } : undefined)
}
