// Maps Private Use Area (PUA) code points in community character tables and fonts to already-encoded
// Unicode characters by comparing glyph shapes (vector outlines, rasterized bitmaps, or PNG crops)
// and optional IDS descriptions against reference CJK fonts and BabelStone's IDS table.
// Entries with no encoded counterpart stay as unencoded records ready for 珍字集覽.
import type { Font, Path, PathCommand } from 'opentype.js'
import { lookup, type EncodedHit, type Index } from './encoded-index'
import { isIdeograph } from './ideographs'

/** Unicode Private Use Area ranges, excluding noncharacters (U+FFFFE/F, U+10FFFE/F). */
export const PUA_RANGES: readonly (readonly [number, number])[] = [
  [0xe000, 0xf8ff],
  [0xf0000, 0xffffd],
  [0x100000, 0x10fffd],
]

export const GLYPH_GRID = 32
export const GLYPH_MARGIN = 2
export const COARSE_GRID = 8
export const DEFAULT_EXACT_THRESHOLD = 0.85
export const DEFAULT_REVIEW_THRESHOLD = 0.68
export const DEFAULT_MIN_MARGIN = 0.05
export const DEFAULT_PREFILTER = 150
export const DEFAULT_CANDIDATE_LIMIT = 5

export function isPuaCodePoint(cp: number): boolean {
  return Number.isInteger(cp) && PUA_RANGES.some(([start, end]) => cp >= start && cp <= end)
}

export function isPuaChar(char: string): boolean {
  const chars = [...char]
  return chars.length === 1 && isPuaCodePoint(chars[0].codePointAt(0)!)
}

export function formatCodePoint(cp: number): string {
  return 'U+' + cp.toString(16).toUpperCase().padStart(4, '0')
}

/** Parses a single character or a `U+XXXX` / `0xXXXX` (or optional bare hex) code-point token. */
export function parseCodePointToken(token: string, options?: { allowBareHex?: boolean }): number | null {
  const trimmed = token.trim()
  if (!trimmed) return null
  const chars = [...trimmed]
  if (chars.length === 1) return chars[0].codePointAt(0)!
  const prefixed = /^(?:U\+|0x)([0-9A-F]{4,6})$/i.exec(trimmed)
  if (prefixed) {
    const cp = parseInt(prefixed[1], 16)
    return cp >= 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? cp : null
  }
  if (options?.allowBareHex && /^[0-9A-F]{4,6}$/i.test(trimmed)) {
    const cp = parseInt(trimmed, 16)
    return cp >= 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? cp : null
  }
  return null
}

/** Extracts unique PUA code points in order of appearance from literal characters or `U+XXXX` tokens. */
export function extractPuaCodePoints(text: string): number[] {
  const seen = new Set<number>()
  const out: number[] = []
  const add = (cp: number) => {
    if (isPuaCodePoint(cp) && !seen.has(cp)) {
      seen.add(cp)
      out.push(cp)
    }
  }
  for (const ch of text) add(ch.codePointAt(0)!)
  for (const match of text.matchAll(/\b(?:U\+|0x)([0-9A-F]{4,6})\b/gi)) {
    add(parseInt(match[1], 16))
  }
  return out
}

/** Lower priority number is preferred on exact score ties (unified BMP > Ext A > Ext B–J > compat > other). */
export function ideographPriority(cp: number): number {
  if (cp >= 0x4e00 && cp <= 0x9fff) return 0
  if (cp >= 0x3400 && cp <= 0x4dbf) return 1
  if (cp >= 0x20000 && cp <= 0x3ffff && !(cp >= 0x2f800 && cp <= 0x2fa1f)) return 2
  if ((cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0x2f800 && cp <= 0x2fa1f)) return 3
  return 4
}

type Point = readonly [number, number]

function flattenPath(commands: readonly PathCommand[]): Point[][] {
  const contours: Point[][] = []
  let current: Point[] = []
  let cx = 0, cy = 0, sx = 0, sy = 0

  const flush = () => {
    if (current.length >= 3) contours.push(current)
    current = []
  }

  for (const cmd of commands) {
    switch (cmd.type) {
      case 'M':
        flush()
        cx = sx = cmd.x
        cy = sy = cmd.y
        current.push([cx, cy])
        break
      case 'L':
        cx = cmd.x
        cy = cmd.y
        current.push([cx, cy])
        break
      case 'Q': {
        const steps = 8
        const x0 = cx, y0 = cy
        for (let i = 1; i <= steps; i++) {
          const t = i / steps, mt = 1 - t
          const x = mt * mt * x0 + 2 * mt * t * cmd.x1 + t * t * cmd.x
          const y = mt * mt * y0 + 2 * mt * t * cmd.y1 + t * t * cmd.y
          current.push([x, y])
        }
        cx = cmd.x
        cy = cmd.y
        break
      }
      case 'C': {
        const steps = 10
        const x0 = cx, y0 = cy
        for (let i = 1; i <= steps; i++) {
          const t = i / steps, mt = 1 - t
          const mt2 = mt * mt, t2 = t * t
          const x = mt2 * mt * x0 + 3 * mt2 * t * cmd.x1 + 3 * mt * t2 * cmd.x2 + t2 * t * cmd.x
          const y = mt2 * mt * y0 + 3 * mt2 * t * cmd.y1 + 3 * mt * t2 * cmd.y2 + t2 * t * cmd.y
          current.push([x, y])
        }
        cx = cmd.x
        cy = cmd.y
        break
      }
      case 'Z':
        if (current.length && (cx !== sx || cy !== sy)) current.push([sx, sy])
        flush()
        cx = sx
        cy = sy
        break
    }
  }
  flush()
  return contours
}

function contoursBounds(contours: readonly Point[][]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const ring of contours) {
    for (const [x, y] of ring) {
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
    }
  }
  if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) return null
  return { minX, minY, maxX, maxY }
}

/**
 * Produces a translation- and uniform-scale-invariant fingerprint of a vector glyph outline,
 * quantized to 4-unit steps in a 1000-unit box. Returns null for empty or degenerate paths.
 */
export function outlineFingerprint(path: Path): string | null {
  if (!path.commands.length) return null
  const contours = flattenPath(path.commands)
  const bounds = contoursBounds(contours)
  if (!bounds) return null
  const width = bounds.maxX - bounds.minX
  const height = bounds.maxY - bounds.minY
  const scale = 1000 / Math.max(width, height)
  const ox = (1000 - width * scale) / 2
  const oy = (1000 - height * scale) / 2
  const q = (v: number) => Math.round(v / 4) * 4
  const nx = (x: number) => q((x - bounds.minX) * scale + ox)
  const ny = (y: number) => q((y - bounds.minY) * scale + oy)
  const parts: string[] = []
  for (const cmd of path.commands) {
    switch (cmd.type) {
      case 'M': parts.push(`M${nx(cmd.x)},${ny(cmd.y)}`); break
      case 'L': parts.push(`L${nx(cmd.x)},${ny(cmd.y)}`); break
      case 'Q': parts.push(`Q${nx(cmd.x1)},${ny(cmd.y1)},${nx(cmd.x)},${ny(cmd.y)}`); break
      case 'C': parts.push(`C${nx(cmd.x1)},${ny(cmd.y1)},${nx(cmd.x2)},${ny(cmd.y2)},${nx(cmd.x)},${ny(cmd.y)}`); break
      case 'Z': parts.push('Z'); break
    }
  }
  return parts.join('')
}

/**
 * Rasterizes an OpenType glyph Path onto a normalized binary `size × size` grid (0 or 1)
 * using 2×2 supersampled nonzero-winding scanline fill, preserving aspect ratio inside a padded box.
 */
export function rasterizePath(path: Path, size = GLYPH_GRID, margin = GLYPH_MARGIN): { bitmap: Uint8Array; aspectRatio: number } | null {
  const contours = flattenPath(path.commands)
  const bounds = contoursBounds(contours)
  if (!bounds) return null
  const width = bounds.maxX - bounds.minX
  const height = bounds.maxY - bounds.minY
  const inner = size - 2 * margin
  if (inner <= 0) return null
  const scale = inner / Math.max(width, height)
  const ox = margin + (inner - width * scale) / 2
  const oy = margin + (inner - height * scale) / 2

  // Build directed edge list in grid coordinates.
  const edges: [number, number, number, number][] = []
  for (const ring of contours) {
    const n = ring.length
    for (let i = 0; i < n; i++) {
      const [x0, y0] = ring[i]
      const [x1, y1] = ring[(i + 1) % n]
      const ax = (x0 - bounds.minX) * scale + ox
      const ay = (y0 - bounds.minY) * scale + oy
      const bx = (x1 - bounds.minX) * scale + ox
      const by = (y1 - bounds.minY) * scale + oy
      if (ay !== by) edges.push([ax, ay, bx, by])
    }
  }
  if (!edges.length) return null

  const bitmap = new Uint8Array(size * size)
  const subOffsets = [0.25, 0.75]
  const crossings: { x: number; dir: number }[] = []

  for (let y = 0; y < size; y++) {
    for (const dy of subOffsets) {
      const sy = y + dy
      crossings.length = 0
      for (const [ax, ay, bx, by] of edges) {
        if (ay <= sy && by > sy) {
          crossings.push({ x: ax + ((sy - ay) * (bx - ax)) / (by - ay), dir: 1 })
        } else if (by <= sy && ay > sy) {
          crossings.push({ x: ax + ((sy - ay) * (bx - ax)) / (by - ay), dir: -1 })
        }
      }
      if (!crossings.length) continue
      crossings.sort((a, b) => a.x - b.x)
      let winding = 0
      let ci = 0
      for (let x = 0; x < size; x++) {
        if (bitmap[y * size + x]) continue
        for (const dx of subOffsets) {
          const sx = x + dx
          while (ci < crossings.length && crossings[ci].x <= sx) {
            winding += crossings[ci].dir
            ci++
          }
          if (winding !== 0) {
            bitmap[y * size + x] = 1
            break
          }
        }
      }
    }
  }

  let ink = 0
  for (let i = 0; i < bitmap.length; i++) ink += bitmap[i]
  if (ink === 0) return null
  return { bitmap, aspectRatio: width / height }
}

/**
 * Converts an RGBA glyph image (dark ink on light background, or transparent background)
 * into the same normalized binary `size × size` grid used by `rasterizePath`.
 */
export function rasterizeRgba(
  data: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  size = GLYPH_GRID,
  margin = GLYPH_MARGIN,
): { bitmap: Uint8Array; aspectRatio: number } | null {
  if (width < 1 || height < 1 || data.length < width * height * 4) return null
  const ink = new Uint8Array(width * height)
  let minX = width, minY = height, maxX = -1, maxY = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const alpha = data[i + 3] / 255
      const r = data[i] * alpha + 255 * (1 - alpha)
      const g = data[i + 1] * alpha + 255 * (1 - alpha)
      const b = data[i + 2] * alpha + 255 * (1 - alpha)
      const luma = r * 0.299 + g * 0.587 + b * 0.114
      if (luma < 128) {
        ink[y * width + x] = 1
        if (x < minX) minX = x
        if (y < minY) minY = y
        if (x > maxX) maxX = x
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < minX || maxY < minY) return null
  const cropW = maxX - minX + 1
  const cropH = maxY - minY + 1
  const inner = size - 2 * margin
  if (inner <= 0) return null
  const scale = inner / Math.max(cropW, cropH)
  const ox = margin + (inner - cropW * scale) / 2
  const oy = margin + (inner - cropH * scale) / 2

  const bitmap = new Uint8Array(size * size)
  let inkCount = 0
  for (let y = 0; y < size; y++) {
    const sy = Math.floor((y + 0.5 - oy) / scale) + minY
    if (sy < minY || sy > maxY) continue
    for (let x = 0; x < size; x++) {
      const sx = Math.floor((x + 0.5 - ox) / scale) + minX
      if (sx < minX || sx > maxX) continue
      if (ink[sy * width + sx]) {
        bitmap[y * size + x] = 1
        inkCount++
      }
    }
  }
  if (inkCount === 0) return null
  return { bitmap, aspectRatio: cropW / cropH }
}

function dilate1px(bitmap: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size * size)
  for (let y = 0; y < size; y++) {
    const y0 = Math.max(0, y - 1), y1 = Math.min(size - 1, y + 1)
    for (let x = 0; x < size; x++) {
      if (!bitmap[y * size + x]) continue
      const x0 = Math.max(0, x - 1), x1 = Math.min(size - 1, x + 1)
      for (let ny = y0; ny <= y1; ny++) {
        for (let nx = x0; nx <= x1; nx++) out[ny * size + nx] = 1
      }
    }
  }
  return out
}

function coarseVector(bitmap: Uint8Array, size: number, coarseSize = COARSE_GRID): Float32Array {
  const vec = new Float32Array(coarseSize * coarseSize)
  const step = size / coarseSize
  for (let y = 0; y < size; y++) {
    const cy = Math.min(coarseSize - 1, Math.floor(y / step))
    for (let x = 0; x < size; x++) {
      if (!bitmap[y * size + x]) continue
      const cx = Math.min(coarseSize - 1, Math.floor(x / step))
      vec[cy * coarseSize + cx] += 1
    }
  }
  let norm = 0
  for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i]
  if (norm > 0) {
    const inv = 1 / Math.sqrt(norm)
    for (let i = 0; i < vec.length; i++) vec[i] *= inv
  }
  return vec
}

export type GlyphSignature = {
  char: string
  codePoint: number
  fingerprint: string | null
  bitmap: Uint8Array
  dilated: Uint8Array
  coarse: Float32Array
  inkCount: number
  aspectRatio: number
}

export function signatureFromBitmap(
  codePoint: number,
  bitmap: Uint8Array,
  aspectRatio: number,
  fingerprint: string | null = null,
  size = GLYPH_GRID,
): GlyphSignature | null {
  let inkCount = 0
  for (let i = 0; i < bitmap.length; i++) inkCount += bitmap[i]
  if (inkCount === 0) return null
  return {
    char: String.fromCodePoint(codePoint),
    codePoint,
    fingerprint,
    bitmap,
    dilated: dilate1px(bitmap, size),
    coarse: coarseVector(bitmap, size),
    inkCount,
    aspectRatio,
  }
}

export function signatureFromPath(codePoint: number, path: Path, size = GLYPH_GRID): GlyphSignature | null {
  const raster = rasterizePath(path, size)
  if (!raster) return null
  return signatureFromBitmap(codePoint, raster.bitmap, raster.aspectRatio, outlineFingerprint(path), size)
}

export function signatureFromRgba(
  codePoint: number,
  data: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  size = GLYPH_GRID,
): GlyphSignature | null {
  const raster = rasterizeRgba(data, width, height, size)
  if (!raster) return null
  return signatureFromBitmap(codePoint, raster.bitmap, raster.aspectRatio, null, size)
}

function coarseCosine(a: Float32Array, b: Float32Array): number {
  let dot = 0
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i]
  return dot
}

/**
 * Fine-grained shape similarity in `[0, 1]` combining exact bitmap IoU (0.45) and
 * worst-case bidirectional 1px-dilated coverage (0.55), modulated by aspect-ratio consistency.
 * Tolerates minor stroke-weight/style differences while penalizing missing strokes (e.g. 一 vs 十).
 */
export function shapeSimilarity(a: GlyphSignature, b: GlyphSignature): number {
  const n = a.bitmap.length
  let inter = 0, union = 0, covA = 0, covB = 0
  for (let i = 0; i < n; i++) {
    const ba = a.bitmap[i], bb = b.bitmap[i]
    if (ba & bb) inter++
    if (ba | bb) union++
    if (ba & b.dilated[i]) covA++
    if (bb & a.dilated[i]) covB++
  }
  if (union === 0 || a.inkCount === 0 || b.inkCount === 0) return 0
  const iou = inter / union
  const minCov = Math.min(covA / a.inkCount, covB / b.inkCount)
  const arRatio = Math.min(a.aspectRatio, b.aspectRatio) / Math.max(a.aspectRatio, b.aspectRatio)
  return (0.45 * iou + 0.55 * minCov) * Math.pow(arRatio, 0.25)
}

export type ReferenceIndex = {
  entries: GlyphSignature[]
  byFingerprint: Map<string, GlyphSignature[]>
  byCodePoint: Map<number, GlyphSignature>
}

export function createReferenceIndex(): ReferenceIndex {
  return { entries: [], byFingerprint: new Map(), byCodePoint: new Map() }
}

/** Adds one encoded glyph signature to a reference index (skipping PUA code points and duplicates). */
export function addReferenceSignature(index: ReferenceIndex, sig: GlyphSignature): void {
  if (isPuaCodePoint(sig.codePoint) || index.byCodePoint.has(sig.codePoint)) return
  index.byCodePoint.set(sig.codePoint, sig)
  index.entries.push(sig)
  if (sig.fingerprint) {
    const list = index.byFingerprint.get(sig.fingerprint)
    if (list) list.push(sig)
    else index.byFingerprint.set(sig.fingerprint, [sig])
  }
}

/**
 * Indexes encoded (non-PUA) glyphs from an OpenType font into a `ReferenceIndex`.
 * By default restricts to CJK ideographs (`isIdeograph`), keeping index size focused and fast.
 */
export function indexFontEncodedGlyphs(
  font: Font,
  index: ReferenceIndex = createReferenceIndex(),
  options?: { filter?: (cp: number) => boolean; size?: number },
): ReferenceIndex {
  const filter = options?.filter ?? ((cp: number) => isIdeograph(String.fromCodePoint(cp)))
  const size = options?.size ?? GLYPH_GRID
  const units = font.unitsPerEm || 1000
  const count = font.glyphs.length
  for (let i = 1; i < count; i++) {
    const glyph = font.glyphs.get(i)
    const cps = glyph.unicodes?.length ? glyph.unicodes : (glyph.unicode !== undefined ? [glyph.unicode] : [])
    const matchedCps = cps.filter(cp => !isPuaCodePoint(cp) && !index.byCodePoint.has(cp) && filter(cp))
    if (!matchedCps.length) continue
    const path = glyph.getPath(0, 0, units)
    const baseSig = signatureFromPath(matchedCps[0], path, size)
    if (!baseSig) continue
    addReferenceSignature(index, baseSig)
    for (let k = 1; k < matchedCps.length; k++) {
      addReferenceSignature(index, { ...baseSig, codePoint: matchedCps[k], char: String.fromCodePoint(matchedCps[k]) })
    }
  }
  return index
}

/** Extracts all PUA glyph outlines from an OpenType font as a map from PUA code point to `Path`. */
export function extractFontPuaPaths(font: Font): Map<number, Path> {
  const out = new Map<number, Path>()
  const units = font.unitsPerEm || 1000
  const count = font.glyphs.length
  for (let i = 1; i < count; i++) {
    const glyph = font.glyphs.get(i)
    const cps = glyph.unicodes?.length ? glyph.unicodes : (glyph.unicode !== undefined ? [glyph.unicode] : [])
    const puaCps = cps.filter(isPuaCodePoint)
    if (!puaCps.length) continue
    const path = glyph.getPath(0, 0, units)
    if (!path.commands.length) continue
    for (const cp of puaCps) {
      if (!out.has(cp)) out.set(cp, path)
    }
  }
  return out
}

export type ShapeCandidate = {
  char: string
  codePoint: number
  code: string
  score: number
  method: 'outline-exact' | 'shape'
}

export function matchGlyphShape(
  query: GlyphSignature,
  index: ReferenceIndex,
  options?: { limit?: number; prefilter?: number; minScore?: number },
): ShapeCandidate[] {
  const limit = options?.limit ?? DEFAULT_CANDIDATE_LIMIT
  const prefilter = options?.prefilter ?? DEFAULT_PREFILTER
  const minScore = options?.minScore ?? 0

  const best = new Map<number, ShapeCandidate>()

  if (query.fingerprint) {
    const exact = index.byFingerprint.get(query.fingerprint)
    if (exact) {
      for (const ref of exact) {
        best.set(ref.codePoint, {
          char: ref.char,
          codePoint: ref.codePoint,
          code: formatCodePoint(ref.codePoint),
          score: 1,
          method: 'outline-exact',
        })
      }
    }
  }

  if (index.entries.length) {
    const coarseScored = index.entries
      .map(ref => ({ ref, c: coarseCosine(query.coarse, ref.coarse) }))
      .sort((a, b) => b.c - a.c)
      .slice(0, prefilter)

    for (const { ref } of coarseScored) {
      if (best.has(ref.codePoint)) continue
      const score = shapeSimilarity(query, ref)
      if (score < minScore) continue
      best.set(ref.codePoint, {
        char: ref.char,
        codePoint: ref.codePoint,
        code: formatCodePoint(ref.codePoint),
        score: Math.round(score * 10000) / 10000,
        method: 'shape',
      })
    }
  }

  return [...best.values()]
    .sort((a, b) =>
      Math.abs(b.score - a.score) > 1e-6
        ? b.score - a.score
        : ideographPriority(a.codePoint) - ideographPriority(b.codePoint) || a.codePoint - b.codePoint,
    )
    .slice(0, limit)
}

export type PuaInputEntry = {
  codePoint: number
  ids?: string | null
  path?: Path | null
  image?: { data: Uint8Array | Uint8ClampedArray; width: number; height: number } | null
  metadata?: Record<string, string>
}

export type MatchCandidate = {
  char: string
  codePoint: number
  code: string
  score: number
  method: 'outline-exact' | 'shape' | 'ids-exact' | 'ids-probable' | 'ids-similar' | 'ids+shape'
  ids?: string
}

export type PuaMappingStatus = 'encoded' | 'review' | 'unencoded' | 'missing-glyph'

export type PuaMappingResult = {
  puaCodePoint: number
  puaChar: string
  puaCode: string
  status: PuaMappingStatus
  mappedChar: string | null
  mappedCode: string | null
  confidence: number
  method: MatchCandidate['method'] | null
  ids: string | null
  candidates: MatchCandidate[]
  metadata?: Record<string, string>
}

export type MapPuaOptions = {
  referenceIndex?: ReferenceIndex
  idsIndex?: Index
  exactThreshold?: number
  reviewThreshold?: number
  minMargin?: number
  limit?: number
  prefilter?: number
}

function idsCandidateScore(hit: EncodedHit): { score: number; method: MatchCandidate['method'] } {
  if (hit.tier === 'same') return { score: 1, method: 'ids-exact' }
  if (hit.tier === 'probable') return { score: Math.min(0.84, 0.72 + hit.score * 0.12), method: 'ids-probable' }
  return { score: Math.min(0.65, hit.score * 0.65), method: 'ids-similar' }
}

/**
 * Resolves a list of PUA entries against optional glyph-shape and IDS reference indices.
 * Deduplicates by PUA code point while preserving input order.
 */
export function mapPuaEntries(entries: readonly PuaInputEntry[], options: MapPuaOptions = {}): PuaMappingResult[] {
  const exactThreshold = options.exactThreshold ?? DEFAULT_EXACT_THRESHOLD
  const reviewThreshold = options.reviewThreshold ?? DEFAULT_REVIEW_THRESHOLD
  const minMargin = options.minMargin ?? DEFAULT_MIN_MARGIN
  const limit = options.limit ?? DEFAULT_CANDIDATE_LIMIT
  const prefilter = options.prefilter ?? DEFAULT_PREFILTER

  const results: PuaMappingResult[] = []
  const seen = new Set<number>()

  for (const entry of entries) {
    if (!isPuaCodePoint(entry.codePoint) || seen.has(entry.codePoint)) continue
    seen.add(entry.codePoint)

    const puaChar = String.fromCodePoint(entry.codePoint)
    const puaCode = formatCodePoint(entry.codePoint)
    const ids = entry.ids?.trim() || null

    const sig = entry.path
      ? signatureFromPath(entry.codePoint, entry.path)
      : entry.image
        ? signatureFromRgba(entry.codePoint, entry.image.data, entry.image.width, entry.image.height)
        : null

    const shapeHits: ShapeCandidate[] =
      sig && options.referenceIndex && options.referenceIndex.entries.length
        ? matchGlyphShape(sig, options.referenceIndex, { limit, prefilter })
        : []

    const idsHits: EncodedHit[] = ids && options.idsIndex ? lookup(options.idsIndex, ids) : []
    const idsSame = idsHits.filter(h => h.tier === 'same')
    const idsProbable = idsHits.filter(h => h.tier === 'probable')

    // Merge candidates by code point so both signals are visible.
    const merged = new Map<number, MatchCandidate>()
    for (const hit of shapeHits) {
      merged.set(hit.codePoint, {
        char: hit.char,
        codePoint: hit.codePoint,
        code: hit.code,
        score: hit.score,
        method: hit.method,
      })
    }
    for (const hit of idsHits) {
      const cp = hit.char.codePointAt(0)!
      const { score, method } = idsCandidateScore(hit)
      const prev = merged.get(cp)
      if (prev) {
        const combined = hit.tier === 'same' ? Math.max(prev.score, 0.95) : Math.max(prev.score, score)
        merged.set(cp, {
          ...prev,
          score: Math.round(combined * 10000) / 10000,
          method: hit.tier === 'same' && prev.score >= reviewThreshold ? 'ids+shape' : (score > prev.score ? method : prev.method),
          ids: hit.ids,
        })
      } else {
        merged.set(cp, {
          char: hit.char,
          codePoint: cp,
          code: formatCodePoint(cp),
          score: Math.round(score * 10000) / 10000,
          method,
          ids: hit.ids,
        })
      }
    }

    const candidates = [...merged.values()]
      .sort((a, b) =>
        Math.abs(b.score - a.score) > 1e-6
          ? b.score - a.score
          : ideographPriority(a.codePoint) - ideographPriority(b.codePoint) || a.codePoint - b.codePoint,
      )
      .slice(0, limit)

    const hasSignal = Boolean(sig || ids)
    if (!hasSignal) {
      results.push({
        puaCodePoint: entry.codePoint,
        puaChar,
        puaCode,
        status: 'missing-glyph',
        mappedChar: null,
        mappedCode: null,
        confidence: 0,
        method: null,
        ids,
        candidates: [],
        metadata: entry.metadata,
      })
      continue
    }

    // Decision logic:
    // 1. Exact vector outline match (single unified ideograph, or disambiguated by IDS).
    const exactOutlines = shapeHits.filter(h => h.method === 'outline-exact')
    if (exactOutlines.length === 1) {
      const top = exactOutlines[0]
      const idsConfirms = idsSame.some(h => h.char === top.char)
      results.push({
        puaCodePoint: entry.codePoint, puaChar, puaCode,
        status: 'encoded',
        mappedChar: top.char, mappedCode: top.code,
        confidence: 1, method: idsConfirms ? 'ids+shape' : 'outline-exact',
        ids, candidates, metadata: entry.metadata,
      })
      continue
    }
    if (exactOutlines.length > 1) {
      // If all exact outlines are just unified + compatibility variants, prefer the unified one if unique,
      // or disambiguate with IDS; otherwise flag for review.
      const unified = exactOutlines.filter(h => ideographPriority(h.codePoint) <= 2)
      const idsMatch = exactOutlines.find(h => idsSame.some(i => i.char === h.char))
      if (idsMatch) {
        results.push({
          puaCodePoint: entry.codePoint, puaChar, puaCode,
          status: 'encoded',
          mappedChar: idsMatch.char, mappedCode: idsMatch.code,
          confidence: 1, method: 'ids+shape',
          ids, candidates, metadata: entry.metadata,
        })
        continue
      }
      if (unified.length === 1) {
        const top = unified[0]
        results.push({
          puaCodePoint: entry.codePoint, puaChar, puaCode,
          status: 'encoded',
          mappedChar: top.char, mappedCode: top.code,
          confidence: 1, method: 'outline-exact',
          ids, candidates, metadata: entry.metadata,
        })
        continue
      }
      results.push({
        puaCodePoint: entry.codePoint, puaChar, puaCode,
        status: 'review',
        mappedChar: null, mappedCode: null,
        confidence: 1, method: 'outline-exact',
        ids, candidates, metadata: entry.metadata,
      })
      continue
    }

    // 2. IDS exact match (`same` tier).
    if (idsSame.length === 1) {
      const hit = idsSame[0]
      const cp = hit.char.codePointAt(0)!
      const shapeMatch = shapeHits.find(h => h.char === hit.char)
      const topShape = shapeHits[0]
      // If shape strongly points to a different character, flag for review instead of auto-mapping.
      if (topShape && topShape.char !== hit.char && topShape.score >= exactThreshold && (!shapeMatch || topShape.score - shapeMatch.score >= minMargin)) {
        results.push({
          puaCodePoint: entry.codePoint, puaChar, puaCode,
          status: 'review',
          mappedChar: null, mappedCode: null,
          confidence: topShape.score, method: 'shape',
          ids, candidates, metadata: entry.metadata,
        })
        continue
      }
      results.push({
        puaCodePoint: entry.codePoint, puaChar, puaCode,
        status: 'encoded',
        mappedChar: hit.char, mappedCode: formatCodePoint(cp),
        confidence: shapeMatch ? Math.max(0.95, shapeMatch.score) : 1,
        method: shapeMatch && shapeMatch.score >= reviewThreshold ? 'ids+shape' : 'ids-exact',
        ids, candidates, metadata: entry.metadata,
      })
      continue
    }
    if (idsSame.length > 1) {
      // Disambiguate multiple IDS-same candidates using glyph shape when available.
      const shapeScored = idsSame
        .map(h => ({ hit: h, shape: shapeHits.find(s => s.char === h.char) }))
        .filter((x): x is { hit: EncodedHit; shape: ShapeCandidate } => Boolean(x.shape))
        .sort((a, b) => b.shape.score - a.shape.score)
      if (shapeScored.length && shapeScored[0].shape.score >= reviewThreshold &&
          (shapeScored.length === 1 || shapeScored[0].shape.score - shapeScored[1].shape.score >= minMargin)) {
        const bestHit = shapeScored[0]
        const cp = bestHit.hit.char.codePointAt(0)!
        results.push({
          puaCodePoint: entry.codePoint, puaChar, puaCode,
          status: 'encoded',
          mappedChar: bestHit.hit.char, mappedCode: formatCodePoint(cp),
          confidence: bestHit.shape.score, method: 'ids+shape',
          ids, candidates, metadata: entry.metadata,
        })
        continue
      }
      results.push({
        puaCodePoint: entry.codePoint, puaChar, puaCode,
        status: 'review',
        mappedChar: null, mappedCode: null,
        confidence: 1, method: 'ids-exact',
        ids, candidates, metadata: entry.metadata,
      })
      continue
    }

    // 3. Strong unambiguous shape match.
    const topShape = shapeHits[0]
    const secondShape = shapeHits[1]
    if (topShape && topShape.score >= exactThreshold) {
      const clearWinner = !secondShape || topShape.score - secondShape.score >= minMargin
      if (clearWinner) {
        results.push({
          puaCodePoint: entry.codePoint, puaChar, puaCode,
          status: 'encoded',
          mappedChar: topShape.char, mappedCode: topShape.code,
          confidence: topShape.score, method: 'shape',
          ids, candidates, metadata: entry.metadata,
        })
        continue
      }
      results.push({
        puaCodePoint: entry.codePoint, puaChar, puaCode,
        status: 'review',
        mappedChar: null, mappedCode: null,
        confidence: topShape.score, method: 'shape',
        ids, candidates, metadata: entry.metadata,
      })
      continue
    }

    // 4. Medium shape match or IDS probable match -> human review.
    if ((topShape && topShape.score >= reviewThreshold) || idsProbable.length > 0) {
      const bestCand = candidates[0]
      results.push({
        puaCodePoint: entry.codePoint, puaChar, puaCode,
        status: 'review',
        mappedChar: null, mappedCode: null,
        confidence: bestCand?.score ?? 0, method: bestCand?.method ?? null,
        ids, candidates, metadata: entry.metadata,
      })
      continue
    }

    // 5. No encoded counterpart -> unencoded character for 珍字集覽.
    results.push({
      puaCodePoint: entry.codePoint, puaChar, puaCode,
      status: 'unencoded',
      mappedChar: null, mappedCode: null,
      confidence: topShape?.score ?? 0, method: null,
      ids, candidates, metadata: entry.metadata,
    })
  }

  return results
}

export type CommunityTable = {
  delimiter: string
  headers: string[] | null
  rows: string[][]
}

function parseDelimitedLine(line: string, delimiter: string): string[] {
  if (delimiter === '\t') return line.split('\t')
  const cells: string[] = []
  let current = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { current += '"'; i++ }
      else if (ch === '"') quoted = false
      else current += ch
    } else if (ch === '"') {
      quoted = true
    } else if (ch === delimiter) {
      cells.push(current)
      current = ''
    } else {
      current += ch
    }
  }
  cells.push(current)
  return cells
}

function formatDelimitedLine(cells: readonly string[], delimiter: string): string {
  if (delimiter === '\t') return cells.map(c => c.replace(/[\r\n\t]/g, ' ')).join('\t')
  return cells
    .map(c => (c.includes(delimiter) || c.includes('"') || c.includes('\n') ? `"${c.replaceAll('"', '""')}"` : c))
    .join(delimiter)
}

/** Parses a TSV or CSV community character table, stripping UTF-8 BOM and blank lines. */
export function parseCommunityTable(
  text: string,
  options?: { delimiter?: string; hasHeader?: boolean },
): CommunityTable {
  const clean = text.replace(/^\uFEFF/, '')
  const rawLines = clean.split(/\r?\n/).filter(line => line.trim().length > 0 && !line.trimStart().startsWith('#'))
  const first = rawLines[0] ?? ''
  const delimiter = options?.delimiter ?? (first.includes('\t') ? '\t' : first.includes(',') ? ',' : '\t')
  const parsed = rawLines.map(line => parseDelimitedLine(line, delimiter))
  if (!parsed.length) return { delimiter, headers: null, rows: [] }

  // Heuristic: treat first row as header if explicitly requested, or if it has no PUA characters and looks like column labels.
  const hasHeader = options?.hasHeader ?? (
    parsed.length > 1 &&
    parsed[0].every(cell => extractPuaCodePoints(cell).length === 0 && !isIdeograph(cell.trim()))
  )
  return hasHeader
    ? { delimiter, headers: parsed[0], rows: parsed.slice(1) }
    : { delimiter, headers: null, rows: parsed }
}

/** Resolves a column name or 0-based index against table headers. */
export function resolveColumnIndex(table: CommunityTable, spec: string | number | undefined): number | null {
  if (spec === undefined) return null
  if (typeof spec === 'number') return Number.isInteger(spec) && spec >= 0 ? spec : null
  if (/^\d+$/.test(spec)) return Number(spec)
  if (!table.headers) return null
  const idx = table.headers.findIndex(h => h.trim().toLowerCase() === spec.trim().toLowerCase())
  return idx >= 0 ? idx : null
}

/**
 * Rewrites a community table by substituting every confirmed `encoded` PUA code point
 * with its mapped Unicode character (preserving `U+XXXX` format when a cell is a code-point token).
 * Unencoded and review entries remain untouched.
 */
export function rewriteTableWithMappings(
  table: CommunityTable,
  results: readonly PuaMappingResult[],
  options?: { columnIndex?: number | null },
): { table: CommunityTable; replacedCells: number; replacedChars: number } {
  const byChar = new Map<string, string>()
  const byCode = new Map<string, string>()
  for (const r of results) {
    if (r.status === 'encoded' && r.mappedChar && r.mappedCode) {
      byChar.set(r.puaChar, r.mappedChar)
      byCode.set(r.puaCode.toUpperCase(), r.mappedCode)
    }
  }
  let replacedCells = 0
  let replacedChars = 0

  const rewriteCell = (cell: string): string => {
    let changed = false
    // Replace U+XXXX / 0xXXXX PUA tokens.
    let out = cell.replace(/\b(U\+|0x)([0-9A-F]{4,6})\b/gi, (full, prefix: string, hex: string) => {
      const key = 'U+' + hex.toUpperCase().padStart(4, '0')
      const mapped = byCode.get(key)
      if (!mapped) return full
      changed = true
      replacedChars++
      return prefix.toLowerCase() === '0x' ? '0x' + mapped.slice(2) : mapped
    })
    // Replace literal PUA characters.
    let rebuilt = ''
    for (const ch of out) {
      const mapped = byChar.get(ch)
      if (mapped) {
        rebuilt += mapped
        changed = true
        replacedChars++
      } else {
        rebuilt += ch
      }
    }
    if (changed) replacedCells++
    return rebuilt
  }

  const col = options?.columnIndex ?? null
  const rows = table.rows.map(row =>
    row.map((cell, idx) => (col === null || idx === col ? rewriteCell(cell) : cell)),
  )
  return { table: { ...table, rows }, replacedCells, replacedChars }
}

export function serializeCommunityTable(table: CommunityTable): string {
  const lines: string[] = []
  if (table.headers) lines.push(formatDelimitedLine(table.headers, table.delimiter))
  for (const row of table.rows) lines.push(formatDelimitedLine(row, table.delimiter))
  return lines.join('\n') + (lines.length ? '\n' : '')
}

export function formatMappingTsv(results: readonly PuaMappingResult[]): string {
  const header = ['pua_char', 'pua_code', 'status', 'mapped_char', 'mapped_code', 'confidence', 'method', 'ids', 'candidates'].join('\t')
  const lines = results.map(r => {
    const cands = r.candidates.map(c => `${c.char}(${c.code}:${c.score.toFixed(3)}:${c.method})`).join(' ')
    return [
      r.puaChar,
      r.puaCode,
      r.status,
      r.mappedChar ?? '',
      r.mappedCode ?? '',
      r.confidence ? r.confidence.toFixed(4) : '',
      r.method ?? '',
      r.ids ?? '',
      cands,
    ].join('\t')
  })
  return [header, ...lines].join('\n') + '\n'
}

export type MappingSummary = {
  total: number
  encoded: number
  review: number
  unencoded: number
  missingGlyph: number
}

export function summarizeMapping(results: readonly PuaMappingResult[]): MappingSummary {
  const summary: MappingSummary = { total: results.length, encoded: 0, review: 0, unencoded: 0, missingGlyph: 0 }
  for (const r of results) {
    if (r.status === 'encoded') summary.encoded++
    else if (r.status === 'review') summary.review++
    else if (r.status === 'unencoded') summary.unencoded++
    else summary.missingGlyph++
  }
  return summary
}
