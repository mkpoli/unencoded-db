// Shared metadata, normalization, and query parsing for shape-code input methods.
// Import this module alone when only metadata and input normalization are needed.

export const SHAPE_METHODS = ['cj5', 'wb86', '4c', 'ashide', 'stroke', 'zm', 'array30', 'dayi4'] as const
export type ShapeMethod = (typeof SHAPE_METHODS)[number]

export type DerivedShapeCode = { method: ShapeMethod; code: string }

export type ShapeMethodInfo = {
  id: ShapeMethod
  prefixes: readonly string[]
  keys: string
  maxLen: number
  usesDigits: boolean
}

export const SHAPE_METHOD_INFO: Record<ShapeMethod, ShapeMethodInfo> = {
  zm: { id: 'zm', prefixes: ['zm', 'zhengma', '鄭碼', '郑码'], keys: 'a–z', maxLen: 4, usesDigits: false },
  array30: { id: 'array30', prefixes: ['ar', 'array', 'array30', '行列', '行列三〇'], keys: 'a–z ; , . /', maxLen: 4, usesDigits: false },
  dayi4: { id: 'dayi4', prefixes: ['dy', 'dayi', 'dayi4', '大易', '大易四碼'], keys: 'a–z 0–9 ; , . /', maxLen: 4, usesDigits: false },
  cj5: { id: 'cj5', prefixes: ['cj', 'cj5', 'cangjie', 'cangjie5', '倉頡', '仓颉'], keys: 'a–z', maxLen: 5, usesDigits: false },
  wb86: { id: 'wb86', prefixes: ['wb', 'wb86', 'wubi', 'wubi86', '五筆', '五笔'], keys: 'a–y', maxLen: 4, usesDigits: false },
  '4c': { id: '4c', prefixes: ['4c', '4corner', 'fc', '四角', '四角號碼', '四角号码'], keys: '0–9', maxLen: 4, usesDigits: true },
  ashide: { id: 'ashide', prefixes: ['as', 'ashide', '葦手', '苇手'], keys: 'ア–ン', maxLen: 5, usesDigits: false },
  stroke: { id: 'stroke', prefixes: ['st', 'stroke', '五筆畫', '五笔画', '筆畫', '笔画'], keys: '1–5 / hspnz', maxLen: 32, usesDigits: true },
}

export const STROKE_PAD = [
  { digit: '1', letter: 'h', glyph: '一' },
  { digit: '2', letter: 's', glyph: '丨' },
  { digit: '3', letter: 'p', glyph: '丿' },
  { digit: '4', letter: 'n', glyph: '丶' },
  { digit: '5', letter: 'z', glyph: '乙' },
] as const

export const isShapeMethod = (value: string | null | undefined): value is ShapeMethod =>
  value !== null && value !== undefined && (SHAPE_METHODS as readonly string[]).includes(value)

const PREFIX_TO_METHOD = new Map<string, ShapeMethod>()
for (const info of Object.values(SHAPE_METHOD_INFO)) {
  for (const prefix of info.prefixes) PREFIX_TO_METHOD.set(prefix.toLowerCase(), info.id)
}

/** Normalize user input for a specific shape-code method (returns '' if invalid characters remain). */
export function normalizeShapeInput(method: ShapeMethod, raw: string): string {
  const trimmed = raw.normalize('NFKC').trim()
  if (!trimmed) return ''
  switch (method) {
    case 'cj5': {
      const lower = trimmed.toLowerCase()
      return /^[a-z]{1,5}$/.test(lower) ? lower : ''
    }
    case 'wb86': {
      const lower = trimmed.toLowerCase()
      return /^[a-y]{1,4}$/.test(lower) ? lower : ''
    }
    case 'zm': {
      const lower = trimmed.toLowerCase()
      return /^[a-z]{1,4}$/.test(lower) ? lower : ''
    }
    case 'array30': {
      const lower = trimmed.toLowerCase()
      return /^[a-z;,./]{1,4}$/.test(lower) ? lower : ''
    }
    case 'dayi4': {
      const lower = trimmed.toLowerCase()
      return /^[a-z0-9;,./]{1,4}$/.test(lower) ? lower : ''
    }
    case '4c':
      return /^[0-9]{1,4}$/.test(trimmed) ? trimmed : ''
    case 'ashide': {
      const kata = trimmed.replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60))
      return /^[ァ-ヶー]{1,5}$/.test(kata) ? kata : ''
    }
    case 'stroke': {
      const mapped = trimmed.toLowerCase().replace(/[hspnz一丨丿丶乙]/g, c => ({ h: '1', '一': '1', s: '2', '丨': '2', p: '3', '丿': '3', n: '4', '丶': '4', z: '5', '乙': '5' }[c] ?? c))
      return /^[1-5]{1,32}$/.test(mapped) ? mapped : ''
    }
  }
}

/** Parse a prefixed shape-code query such as `cj:ejd`, `wb:igeg`, `4c:3412`, `ashide:シア`, `stroke:44112`. */
export function parseShapeQuery(raw: string): { method: ShapeMethod; code: string } | null {
  const trimmed = raw.trim()
  const match = /^([^:\s：]+)[:：](.+)$/u.exec(trimmed)
  if (!match) return null
  const method = PREFIX_TO_METHOD.get(match[1].toLowerCase())
  if (!method) return null
  const code = normalizeShapeInput(method, match[2])
  return code ? { method, code } : null
}

/** Upper-bound exclusive string for SQLite prefix range `code >= prefix AND code < nextPrefix(prefix)`. */
export function nextPrefix(prefix: string): string {
  const chars = [...prefix]
  const last = chars.pop()
  if (!last) return '\uFFFF'
  return chars.join('') + String.fromCodePoint(last.codePointAt(0)! + 1)
}
