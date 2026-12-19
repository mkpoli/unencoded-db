// Hand-drawn glyph paths for forms an IDS cannot describe. Stored as a strictly validated SVG path
// string in the same 0..1000 viewBox as han-compose drawings, built only from M, L, and Q commands
// with coordinates clamped to [0, 1000].

export const HAND_GLYPH_MAX = 16000
export const HAND_GLYPH_STROKE_WIDTH = 48

export type Point = readonly [number, number]
export type Stroke = readonly Point[]

const clamp = (n: number) => Math.max(0, Math.min(1000, Math.round(n)))

/** Encodes pointer strokes (in 0..1000 viewBox space) as a compact, smoothed SVG path string. */
export function strokesToPath(strokes: readonly Stroke[]): string {
  const parts: string[] = []
  for (const stroke of strokes) {
    if (!stroke.length) continue
    const pts = stroke.map(([x, y]) => [clamp(x), clamp(y)] as const)
    if (pts.length === 1) {
      const [x, y] = pts[0]
      parts.push(`M${x} ${y}L${Math.min(1000, x + 1)} ${y}`)
      continue
    }
    let seg = `M${pts[0][0]} ${pts[0][1]}`
    if (pts.length === 2) {
      seg += `L${pts[1][0]} ${pts[1][1]}`
    } else {
      for (let i = 1; i < pts.length - 1; i++) {
        const [cx, cy] = pts[i]
        const mx = Math.round((cx + pts[i + 1][0]) / 2)
        const my = Math.round((cy + pts[i + 1][1]) / 2)
        seg += `Q${cx} ${cy} ${mx} ${my}`
      }
      const last = pts[pts.length - 1]
      seg += `L${last[0]} ${last[1]}`
    }
    parts.push(seg)
  }
  const path = parts.join('')
  return path.length <= HAND_GLYPH_MAX ? path : ''
}

const TOKEN = /([MLQ])([^MLQ]*)/g
const NUM = /^\d{1,4}(?:\.\d)?$/

/** Validates and canonicalizes a hand-drawn SVG path string, returning null for empty or unsafe input. */
export function cleanHandGlyph(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const text = raw.trim()
  if (!text || text.length > HAND_GLYPH_MAX) return null
  if (!text.startsWith('M')) return null
  let segments = 0
  let matched = 0
  const out: string[] = []
  for (const match of text.matchAll(TOKEN)) {
    if (match.index !== matched) return null
    matched += match[0].length
    const cmd = match[1]
    const nums = match[2].trim().split(/\s+/).filter(Boolean)
    const expected = cmd === 'Q' ? 4 : 2
    if (nums.length !== expected) return null
    const parsed: number[] = []
    for (const token of nums) {
      if (!NUM.test(token)) return null
      const val = Number(token)
      if (!Number.isFinite(val) || val < 0 || val > 1000) return null
      parsed.push(val)
    }
    if (cmd === 'L' || cmd === 'Q') segments++
    out.push(`${cmd}${parsed.join(' ')}`)
  }
  if (matched !== text.length || segments === 0) return null
  const result = out.join('')
  return result.length <= HAND_GLYPH_MAX ? result : null
}

/** Splits a validated hand-drawn path into individual stroke subpaths (each starting with M) for undo. */
export function splitHandStrokes(path: string | null | undefined): string[] {
  const cleaned = cleanHandGlyph(path)
  if (!cleaned) return []
  return cleaned.split(/(?=M)/).filter(Boolean)
}
