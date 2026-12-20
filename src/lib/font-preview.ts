import { isShuishu } from 'han-compose/tree'
import type { Path } from 'opentype.js'
import { openTypeFont, missingOutline, outline } from './pua-font'
import type { GlyphStyle } from './composer'
import { traceRgba } from './glyph-trace'
import { cleanLayout, layoutForStyle, layoutText } from './layout'

export type FontRow = { id: number; ids: string | null; layout: string | null; cover_key: string | null; marked_sighting: number | null }
type Row = FontRow
type Face = { style: GlyphStyle; version: string; adjustedVersion?: string; source: string }
export type FontBundle = { url: string; size: number; uploaded: string }
export const FONT_BUNDLE_KEY = 'fonts/RareCharacterCompendium-PUA.zip'
export const FONT_BUNDLE_FILENAME = 'RareCharacterCompendium-PUA.zip'
export const faceNames: Record<GlyphStyle, string> = {
  sans: 'Sans', serif: 'Serif', woodblock: 'Woodblock', fangsong: 'Fangsong', regular: 'Kai', 'pen-writing': 'Pen'
}
export type FontCatalogue = { records: Row[]; styles: Face[]; bundle?: FontBundle | null }

// Rendering the complete plate first preserves masks, clipping and transforms in adjusted layouts.
async function trace(blob: Blob, size: number, evidence = false) {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, size, size)
    const scale = size / Math.max(image.naturalWidth, image.naturalHeight)
    const w = image.naturalWidth * scale, h = image.naturalHeight * scale
    const left = (size - w) / 2, top = (size - h) / 2
    ctx.drawImage(image, left, top, w, h)
    const { data } = ctx.getImageData(0, 0, size, size)
    return traceRgba(data, size, evidence ? { left, top, width: w, height: h } : undefined)
  } finally { URL.revokeObjectURL(url) }
}

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504])

function wait(ms: number, signal?: AbortSignal) {
  if (ms <= 0) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason); return }
    const onAbort = () => { clearTimeout(timer); reject(signal!.reason) }
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve() }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function fetchGlyph(url: string, signal?: AbortSignal, attempts = 2, backoffMs = 0): Promise<Response> {
  let lastError: unknown
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0 && backoffMs > 0) await wait(backoffMs * 2 ** (attempt - 1), signal)
    try {
      const response = await fetch(url, attempt > 0 ? { cache: 'reload', signal } : { signal })
      if (!RETRYABLE_STATUS.has(response.status) || attempt + 1 >= attempts) return response
    } catch (error) {
      if (signal?.aborted || attempt + 1 >= attempts) throw error
      lastError = error
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Failed to fetch ' + url)
}

export type DrawingOptions = { attempts?: number; backoffMs?: number }

export async function drawing(row: Row, face: Face, covers: Map<string, Promise<Path | null>>, signal?: AbortSignal, options: DrawingOptions = {}) {
  // The upstream chart font has no stated redistribution permission, including for components.
  if (isShuishu(row.ids)) return { path: missingOutline(), source: 'placeholder-shuishu' }
  if (row.ids) {
    const layout = layoutText(layoutForStyle(cleanLayout(row.layout, row.ids), face.style))
    const version = layout ? face.adjustedVersion ?? face.version : face.version
    const query = new URLSearchParams({ ids: row.ids, style: face.style, v: version })
    if (layout) query.set('layout', layout)
    const url = '/api/glyph?' + query
    const response = await fetchGlyph(url, signal, options.attempts ?? 2, options.backoffMs ?? 0)
    if (response.ok) {
      const { d } = await response.json() as { d: string }
      const path = d.startsWith('<')
        ? await trace(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000">', d, '</svg>'], { type: 'image/svg+xml' }), 512)
        : outline(d)
      if (path.commands.length) return { path, source: 'composer' }
    } else if (response.status !== 404) throw new Error('HTTP ' + response.status)
  }
  if (row.cover_key && row.marked_sighting) {
    const key = row.cover_key
    let pending = covers.get(key)
    if (!pending) {
      pending = fetchGlyph('/media/v2/' + key, signal, options.attempts ?? 2, options.backoffMs ?? 0).then(async response => {
        if (response.status === 404) return null
        if (!response.ok) throw new Error('HTTP ' + response.status)
        const blob = await response.blob()
        try { return await trace(blob, 128, true) }
        catch (error) {
          if (error instanceof DOMException && error.name === 'EncodingError') return null
          throw error
        }
      }).catch(error => {
        covers.delete(key)
        throw error
      })
      covers.set(key, pending)
    }
    const path = await pending
    if (path?.commands.length) return { path, source: 'evidence' }
  }
  return { path: missingOutline(), source: 'placeholder' }
}

export async function previewFont(records: Row[], face: Face, signal: AbortSignal, paths = new Map<number, Path>()) {
  const covers = new Map<string, Promise<Path | null>>()
  const failed: number[] = []
  const missing = records.filter(row => !paths.has(row.id))
  for (let i = 0; i < missing.length; i += 4) {
    signal.throwIfAborted()
    const group = missing.slice(i, i + 4)
    await Promise.all(group.map(async row => {
      try {
        const { path } = await drawing(row, face, covers, signal)
        paths.set(row.id, path)
      } catch {
        signal.throwIfAborted()
        failed.push(row.id)
      }
    }))
  }
  signal.throwIfAborted()
  const glyphs = records.map(({ id }) => ({ id, path: paths.get(id) ?? missingOutline() }))
  const buffer = failed.length === records.length ? null : openTypeFont(faceNames[face.style], glyphs, new Date()).otf
  return { buffer, failed }
}
