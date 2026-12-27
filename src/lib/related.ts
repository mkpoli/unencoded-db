// `unifiable` says the character should be unified with the other, encoded one; the rest compare the two.
export const RELATION_KINDS = ['unifiable', 'variant', 'simplified', 'analogical', 'erroneous', 'not_variant', 'homograph', 'similar', 'sound', 'meaning', 'glyph', 'usage', 'uncertain'] as const
export type RelationKind = (typeof RELATION_KINDS)[number]
export const isRelationKind = (value: unknown): value is RelationKind => RELATION_KINDS.includes(value as RelationKind)

// Duplicate resolution always writes from the newer record to the older one.
// For simplification the editor must choose which record is the simplified form.
export const isApartKind = (value: unknown): value is RelationKind =>
  isRelationKind(value) && value !== 'simplified' && value !== 'analogical'

// A simplified form is a variant of its source. Its model for a component substitution
// is a separate record (矿 simplifies 礦 by analogy with 广).
export const VARIANT_RELATIONS: readonly string[] = ['variant', 'simplified', 'erroneous']

export function incomingRelationship(kind: RelationKind) {
  if (kind === 'simplified') return 'simplifiedTo'
  if (kind === 'analogical') return 'modelFor'
  return kind
}

// A value that is one code point of the Unicode standard's own character set: not private use and not
// an ideographic description character. Whether the runtime has assigned it is not asked, because its
// Unicode data can be older than the code point.
export const encodedCharacter = (value: string) => {
  const points = [...value.normalize('NFC')]
  if (points.length !== 1) return false
  const code = points[0].codePointAt(0)!
  return !/\p{Co}/u.test(points[0]) && !(code >= 0x2ff0 && code <= 0x2fff) && code !== 0x31ef
}
