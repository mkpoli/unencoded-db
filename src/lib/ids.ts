import { compatibilitySequences } from 'ids-input'
/** `text` in NFC with each CJK compatibility ideograph written as its standardized sequence first, so the
 *  shape it stands for survives: 艹 U+FA5E, the grass head split as 十十, stays 艹 U+FE01, where NFC alone
 *  would make it the joined 艹 U+8279. */
export const composeKeepingShapes = (text: string) => compatibilitySequences(text).normalize('NFC')

// A description sequence as a person types it: the operators and the parts, with spaces taken out.
export const cleanIds = (text: string) => composeKeepingShapes(text).replace(/\s+/gu, '')

export const IDS_MAX = 20
export const IDS_LENGTH_MAX = 200

/** One character may be described more than one way. A form sends each description as a value of its own;
 * a pasted list separates them with commas, and the stored value keeps the same order separated by spaces.
 * The first description draws the glyph. */
export function splitIds(text: string | null | undefined): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of (text ?? '').split(/[\s,，、]+/u)) {
    const sequence = cleanIds(part)
    if (!sequence || seen.has(sequence)) continue
    seen.add(sequence)
    out.push(sequence)
  }
  return out
}

/** A stored value for these descriptions, or null when there are none. */
export function joinIds(values: Iterable<string>): string | null {
  const sequences = splitIds([...values].join(' '))
  return sequences.length ? sequences.join(' ') : null
}

/** The description whose glyph the record draws. */
export function primaryIds(text: string | null | undefined): string | null {
  return splitIds(text)[0] ?? null
}

/** The IDS Workshop URL for a description, or its empty editor for none. */
export function workshopUrl(ids = '') {
  const base = 'https://ids.mkpo.li/'
  const sequence = cleanIds(ids)
  return /[./]/.test(sequence) ? `${base}?ids=${encodeURIComponent(sequence)}` : base + encodeURIComponent(sequence)
}

/** The code points of a text, written U+XXXX. */
export const codePoints = (text: string) => [...text].map(c => 'U+' + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')).join(' ')

/** The character a Unicode code such as `U+5D20` names, or '' when the text does not start with one. */
export function encodedCharacter(code: string) {
  const point = /^U\+([0-9A-F]{4,6})(?![0-9A-F])/i.exec(code.trim())
  const value = point ? parseInt(point[1], 16) : -1
  return value >= 0x20 && value <= 0x10FFFF && !(value >= 0xD800 && value <= 0xDFFF) ? String.fromCodePoint(value) : ''
}

/** The characters a text of Unicode codes such as `U+5D20 U+E0100` names, or '' when the text is not only codes. */
export function codePointCharacters(text: string) {
  const tokens = text.trim().split(/\s+/u)
  if (!tokens[0]) return ''
  const characters: string[] = []
  for (const token of tokens) {
    const point = /^U\+([0-9A-F]{4,6})$/i.exec(token)
    if (!point) return ''
    const value = parseInt(point[1], 16)
    if (value < 0x20 || value > 0x10FFFF || (value >= 0xD800 && value <= 0xDFFF)) return ''
    characters.push(String.fromCodePoint(value))
  }
  return characters.join('')
}
