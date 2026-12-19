import type { Claim } from './claims'
import { codedRecord } from './code'
import { encodedCharacter as unicodeCodeCharacter } from './ids'
import { VARIANT_RELATIONS, encodedCharacter as isEncodedRelation } from './related'
import type { Status } from './scripts'

export type UnicodeBlockId =
  | 'uro'
  | 'ext-a'
  | 'ext-b'
  | 'ext-c'
  | 'ext-d'
  | 'ext-e'
  | 'ext-f'
  | 'ext-g'
  | 'ext-h'
  | 'ext-i'
  | 'ext-j'
  | 'compat'
  | 'compat-supp'
  | 'other'

export type UnicodeBlock = {
  readonly id: Exclude<UnicodeBlockId, 'other'>
  readonly from: number
  readonly to: number
  readonly range: string
}

/** CJK Unified and Compatibility Ideographs blocks in standard display order. */
export const UNICODE_BLOCKS: readonly UnicodeBlock[] = [
  { id: 'uro', from: 0x4E00, to: 0x9FFF, range: 'U+4E00–9FFF' },
  { id: 'ext-a', from: 0x3400, to: 0x4DBF, range: 'U+3400–4DBF' },
  { id: 'ext-b', from: 0x20000, to: 0x2A6DF, range: 'U+20000–2A6DF' },
  { id: 'ext-c', from: 0x2A700, to: 0x2B73F, range: 'U+2A700–2B73F' },
  { id: 'ext-d', from: 0x2B740, to: 0x2B81F, range: 'U+2B740–2B81F' },
  { id: 'ext-e', from: 0x2B820, to: 0x2CEAF, range: 'U+2B820–2CEAF' },
  { id: 'ext-f', from: 0x2CEB0, to: 0x2EBEF, range: 'U+2CEB0–2EBEF' },
  { id: 'ext-g', from: 0x30000, to: 0x3134F, range: 'U+30000–3134F' },
  { id: 'ext-h', from: 0x31350, to: 0x323AF, range: 'U+31350–323AF' },
  { id: 'ext-i', from: 0x2EBF0, to: 0x2EE5F, range: 'U+2EBF0–2EE5F' },
  { id: 'ext-j', from: 0x323B0, to: 0x3347F, range: 'U+323B0–3347F' },
  { id: 'compat', from: 0xF900, to: 0xFAFF, range: 'U+F900–FAFF' },
  { id: 'compat-supp', from: 0x2F800, to: 0x2FA1F, range: 'U+2F800–2FA1F' },
]

export const UNICODE_BLOCK_IDS: readonly UnicodeBlockId[] = [...UNICODE_BLOCKS.map(block => block.id), 'other']

/** Blocks the IRG is preparing, which have no code points yet; records are listed under them as `u:planned:<block>`. */
export type PlannedBlockId = 'ext-k'
export const PLANNED_BLOCKS: readonly PlannedBlockId[] = ['ext-k']
export const PLANNED = 'planned'

export const isPlannedBlock = (value: string | null | undefined): value is PlannedBlockId =>
  (PLANNED_BLOCKS as readonly (string | null | undefined)[]).includes(value)

const BLOCK_ORDER = new Map<UnicodeBlockId, number>(UNICODE_BLOCK_IDS.map((id, index) => [id, index]))

export const isUnicodeBlock = (value: string | null | undefined): value is UnicodeBlockId =>
  typeof value === 'string' && BLOCK_ORDER.has(value as UnicodeBlockId)

export const unicodeBlockOrder = (id: UnicodeBlockId): number => BLOCK_ORDER.get(id) ?? UNICODE_BLOCK_IDS.length

export const unicodeBlockRange = (id: UnicodeBlockId): string | null =>
  UNICODE_BLOCKS.find(block => block.id === id)?.range ?? null

/** The CJK ideograph block containing a Unicode scalar value, or `'other'` for any other code point. */
export function unicodeBlockOfCodePoint(point: number): UnicodeBlockId {
  for (const block of UNICODE_BLOCKS) {
    if (point >= block.from && point <= block.to) return block.id
  }
  return 'other'
}

/** The Unicode block of a single character, or null if the text is not one code point. */
export function unicodeBlockOfChar(char: string): UnicodeBlockId | null {
  const points = [...char]
  if (points.length !== 1) return null
  return unicodeBlockOfCodePoint(points[0].codePointAt(0)!)
}

/**
 * The Unicode block(s) associated with a record's derived status.
 * Matches the same claim rules as `statusOf` so `u:<status>:<block>` is always a subset of `f:<status>`.
 */
export function statusUnicodeBlocks(status: Status | null, claims: readonly Claim[]): UnicodeBlockId[] {
  if (!status) return []
  const found = new Set<UnicodeBlockId>()
  if (status === 'encoded') {
    for (const claim of claims) {
      if (claim.kind !== 'encoding' || claim.data?.charset !== 'unicode') continue
      const char = unicodeCodeCharacter(claim.value)
      if (!char) continue
      const block = unicodeBlockOfChar(char)
      if (block) found.add(block)
    }
  } else {
    const relationships = status === 'variant' ? VARIANT_RELATIONS : [status]
    for (const claim of claims) {
      if (claim.kind !== 'relation') continue
      if (!relationships.includes(String(claim.data?.relationship ?? ''))) continue
      if (codedRecord(claim.value) !== null || !isEncodedRelation(claim.value)) continue
      const block = unicodeBlockOfChar(claim.value.normalize('NFC'))
      if (block) found.add(block)
    }
  }
  return [...found].sort((a, b) => unicodeBlockOrder(a) - unicodeBlockOrder(b))
}

export type UnicodeBlockSlice = { block: UnicodeBlockId; n: number }

/** Sorts block counts by count descending, breaking ties in canonical CJK block order. */
export function sortUnicodeBlockSlices(slices: readonly UnicodeBlockSlice[]): UnicodeBlockSlice[] {
  return [...slices]
    .filter(slice => slice.n > 0)
    .sort((a, b) => b.n - a.n || unicodeBlockOrder(a.block) - unicodeBlockOrder(b.block))
}
