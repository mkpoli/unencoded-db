import { radicalEquivalent } from './radicals'

// Combining variation selectors are stripped so FTS tokens match base characters.
const VARIATION_SELECTORS = /[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu
// IDS operators are structural markers, not prose words.
const IDS_OPERATORS = /[⿰-⿿㇯〾](?:\[[^\]]*\])?/gu
// Latin/Cyrillic/Hangul/digit runs stay whole words; every other non-punctuation/symbol character
// (CJK ideographs, kana, PUA, CJK strokes U+31C0–U+31E5) becomes its own space-separated token so
// SQLite FTS5 unicode61 can match both single CJK characters and exact multi-character phrases.
const WORD_OR_CHAR = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Hangul}\p{N}\p{M}]+|[^\s\p{P}\p{S}\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Hangul}\p{N}\p{M}]|[\u31C0-\u31E5]/gu
// A Latin/Cyrillic/Hangul word of 2+ characters containing at least one letter gets prefix matching (`*`).
const PREFIXABLE = /^(?=.*[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Hangul}])[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Hangul}\p{N}\p{M}]{2,}$/u
// A contiguous non-punctuation/non-symbol piece (keeping CJK strokes U+31C0–U+31E5 intact).
const PIECE = /(?:[^\s\p{P}\p{S}]|[\u31C0-\u31E5])+/gu

export const FTS_CLAUSES_MAX = 20

function normalizeForFts(value: string): string {
  const cleaned = value.normalize('NFKC').toLowerCase().replace(VARIATION_SELECTORS, '').replace(IDS_OPERATORS, ' ')
  return [...cleaned].map(radicalEquivalent).join('')
}

/** Tokenize a string into FTS5-ready tokens (whole Latin/Cyrillic/Hangul/number words, single CJK/kana/stroke chars). */
export function ftsTokens(value: string): string[] {
  return (normalizeForFts(value).match(WORD_OR_CHAR) ?? []).map(token => token.replace(/"/g, '')).filter(Boolean)
}

/** Format one or more text values for storage in an `entry_fts` column. */
export function ftsIndexText(...values: readonly unknown[]): string {
  const out: string[] = []
  for (const value of values) {
    if (typeof value !== 'string' || !value) continue
    const tokens = ftsTokens(value)
    if (tokens.length) out.push(tokens.join(' '))
  }
  return out.join(' ')
}

function segmentToClauses(segment: string): string[] {
  // Normalize first (so radical code points become ideographs), then split on internal punctuation
  // (e.g. L2/25-056 -> ['l2', '25', '056']) while keeping contiguous CJK runs as adjacent phrases.
  const pieces = normalizeForFts(segment).match(PIECE) ?? []
  const clauses: string[] = []
  for (const piece of pieces) {
    const tokens = (piece.match(WORD_OR_CHAR) ?? []).map(token => token.replace(/"/g, '')).filter(Boolean)
    if (!tokens.length) continue
    if (tokens.length === 1) {
      const token = tokens[0]
      clauses.push(PREFIXABLE.test(token) ? `"${token}"*` : `"${token}"`)
    } else {
      clauses.push(`"${tokens.join(' ')}"`)
    }
  }
  return clauses
}

/**
 * Parse a user's prose search text into a safe SQLite FTS5 `MATCH` expression.
 * - Quoted `"..."` spans become exact adjacent phrases.
 * - Contiguous CJK/kana runs (e.g. `康熙字典`, `明治時代の看板`) become exact adjacent phrases.
 * - Latin/Cyrillic/Hangul words of 2+ chars get prefix matching (`"sign"*` matches `signboard`).
 * - Every token is quoted so FTS5 operators (`AND`, `OR`, `NOT`, `NEAR`, `*`, `:`, etc.) never throw syntax errors.
 */
export function buildFtsQuery(raw: string): { match: string | null; clauses: number } {
  const clauses: string[] = []
  const seen = new Set<string>()
  const push = (clause: string) => {
    if (!seen.has(clause)) { seen.add(clause); clauses.push(clause) }
  }
  // Extract balanced "..." phrases first; any stray unmatched quote is treated as whitespace.
  const pattern = /"([^"]+)"|(\S+)/gu
  for (const match of raw.matchAll(pattern)) {
    if (match[1] !== undefined) {
      const tokens = ftsTokens(match[1])
      if (tokens.length) push(`"${tokens.join(' ')}"`)
    } else if (match[2] !== undefined) {
      for (const clause of segmentToClauses(match[2].replace(/"/g, ''))) push(clause)
    }
  }
  return { match: clauses.length ? clauses.join(' ') : null, clauses: clauses.length }
}

/** Build an FTS5 `OR` expression over exact single-token terms (e.g. single character + its variants). */
export function ftsOrTerms(values: readonly string[]): string | null {
  const terms: string[] = []
  const seen = new Set<string>()
  for (const value of values) {
    const tokens = ftsTokens(value)
    if (tokens.length !== 1) continue
    const clause = `"${tokens[0]}"`
    if (!seen.has(clause)) { seen.add(clause); terms.push(clause) }
  }
  if (!terms.length) return null
  return terms.length === 1 ? terms[0] : `(${terms.join(' OR ')})`
}
