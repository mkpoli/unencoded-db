/** Pure readers for cached shape-code sources; callers own file access and label isolation. */
export type CodeMap = Map<string, string[]>

const singleCharacter = (text: string) => [...text].length === 1

function append(map: CodeMap, character: string, code: string): void {
  const codes = map.get(character) ?? []
  if (!codes.includes(code)) codes.push(code)
  map.set(character, codes)
}

function validator(pattern: RegExp): (code: string) => boolean {
  // A caller's global/sticky RegExp must not make validation depend on prior rows.
  const stable = new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, ''))
  return code => stable.test(code)
}

function* rimeRows(text: string): Generator<string[]> {
  let body = false
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (line.trim() === '...') { body = true; continue }
    if (!body || !line.trim() || line.trimStart().startsWith('#')) continue
    const columns = line.split('\t')
    if (singleCharacter(columns[0])) yield columns
  }
}

/** TSV with one character followed by whitespace-separated alternative codes. */
export function parseU18(text: string, pattern = /^[a-z]{1,5}$/): CodeMap {
  const codes: CodeMap = new Map()
  const valid = validator(pattern)
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!line || line.trimStart().startsWith('#')) continue
    const [character, alternatives] = line.split('\t')
    if (!singleCharacter(character) || !alternatives) continue
    for (const code of alternatives.trim().split(/\s+/)) {
      if (valid(code)) append(codes, character, code)
    }
  }
  return codes
}

/** Single-character Rime entries, preserving accepted alternatives in source order. */
export function parseRime(text: string, pattern: RegExp): CodeMap {
  const codes: CodeMap = new Map()
  const valid = validator(pattern)
  for (const [character, code] of rimeRows(text)) {
    if (code && valid(code)) append(codes, character, code)
  }
  return codes
}

/** Column-four phrase stems are never promoted to standalone accepted labels. */
export function parseZhengma(text: string): { codes: CodeMap; stems: CodeMap } {
  const codes: CodeMap = new Map(), stems: CodeMap = new Map()
  for (const [character, code, , stem] of rimeRows(text)) {
    if (code && /^[a-z]{1,4}$/.test(code)) append(codes, character, code)
    if (stem && /^[a-z]{1,4}$/.test(stem)) append(stems, character, stem)
  }
  return { codes, stems }
}

export type Array30Stats = {
  /** Single-character rows accepted before duplicate elimination. */
  acceptedRows: number
  strippedSelectors: number
  /** BMP codes ending in i that cannot safely be classified as selector-bearing. */
  ambiguousTrailingI: number
  skippedShortOrSpecial: number
}

/**
 * Read full Array30 shape codes. The extra i is removable with certainty from
 * five-key entries and supplementary-plane entries; ambiguous BMP endings stay.
 * Sources: gontera, v2023-1.0 release notes, https://github.com/gontera/array30;
 * Terry Tsang / Jiehong Ma, cached Rime Array30 v2.0 dictionary section markers.
 */
export function parseArray30(text: string): { codes: CodeMap; stats: Array30Stats } {
  const codes: CodeMap = new Map()
  const stats: Array30Stats = {
    acceptedRows: 0, strippedSelectors: 0, ambiguousTrailingI: 0, skippedShortOrSpecial: 0,
  }
  let body = false, shortcutSection = false
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (line.trim() === '...') { body = true; continue }
    if (!body || !line.trim()) continue
    if (line.trimStart().startsWith('#')) {
      if (/^\s*#\s*Begin/i.test(line)) shortcutSection = /Special Code|1-key|2-key/i.test(line)
      if (/^\s*#\s*End/i.test(line)) shortcutSection = false
      continue
    }
    const [character, raw] = line.split('\t')
    if (!singleCharacter(character) || !raw) continue
    if (shortcutSection || /[!@]$/.test(raw)) { stats.skippedShortOrSpecial++; continue }
    if (!/^[a-z;,./]{1,5}$/.test(raw)) continue
    let code = raw
    if (raw.length > 1 && raw.endsWith('i') && (raw.length === 5 || character.codePointAt(0)! >= 0x20000)) {
      code = raw.slice(0, -1)
      stats.strippedSelectors++
    } else if (raw.endsWith('i') && raw.length <= 4 && character.codePointAt(0)! < 0x10000) {
      stats.ambiguousTrailingI++
    }
    if (code.length > 4) continue
    append(codes, character, code)
    stats.acceptedRows++
  }
  return { codes, stats }
}
