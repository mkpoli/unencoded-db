import { idsLevels, isDescription } from 'ids-input'
import type { Claim } from '$lib/claims'
import { IDS_LENGTH_MAX } from '$lib/ids'

// What the words of a record say against each other, read without its pictures. These are signs of a slip in
// copying, and a right record can show each of them, so they are told and never refused.

const ARITY = (character: string) => /[⿲⿳]/.test(character) ? 3 : /[⿾⿿]/.test(character) ? 1 : /[⿰-⿽㇯]/.test(character) ? 2 : 0

/** The description sequences written in a passage, each as long as its operators ask. */
export function descriptionsIn(passage: string): string[] {
  const characters = passage.match(/&[^;\s]{1,40};|\{\d+\}|.[\u{FE00}-\u{FE0F}\u{E0100}-\u{E01EF}]?/gsu) ?? []
  const found: string[] = []
  for (let start = 0; start < characters.length; start++) {
    if (!ARITY(characters[start])) continue
    let wanted = 1, end = start
    while (wanted && end < characters.length && end - start < IDS_LENGTH_MAX && !/^[\s\p{P}]$/u.test(characters[end])) wanted += ARITY(characters[end++]) - 1
    const sequence = characters.slice(start, end).join('')
    if (wanted || !isDescription(sequence)) continue
    found.push(sequence)
    start = end - 1
  }
  return [...new Set(found)]
}

const levels = (sequence: string) => { const { detailed, plain, structure } = idsLevels(sequence); return [detailed, plain, structure] }

/** The descriptions a sighting quotes when the record's own is not among them and nothing else in the
 * quotation can stand for it; empty when there is nothing to say. */
export function quotesAnother(claims: readonly Pick<Claim, 'kind' | 'value' | 'data'>[], passages: readonly string[]): string[] {
  const own = claims.filter(claim => claim.kind === 'ids').map(claim => claim.value)
  if (!own.length) return []
  const quoted = passages.flatMap(descriptionsIn)
  if (!quoted.length) return []
  const held = new Set(own.flatMap(levels))
  if (quoted.some(sequence => levels(sequence).some(level => held.has(level)))) return []
  const words = passages.join('\n')
  if (/[〓□■▢◻〇]/.test(words)) return []
  // The source may print the character as Unicode encodes it, or as the relative it is a form of.
  const encoded = claims.filter(claim => claim.kind === 'encoding').map(claim => /^U\+([0-9A-F]{4,6})$/i.exec(claim.value)?.[1]).map(code => parseInt(code ?? '', 16)).filter(code => code <= 0x10FFFF).map(code => String.fromCodePoint(code))
  const relatives = claims.filter(claim => claim.kind === 'relation').map(claim => claim.value)
  if ([...encoded, ...relatives, ...own.filter(sequence => [...sequence].length === 1)].some(character => character && words.includes(character))) return []
  return quoted
}

/** The letters of a spelling, its marks apart: "ngaì" is n, g, a, i and the grave. Digits and punctuation are left out. */
export const lettersOf = (spelling: string) => new Set([...spelling.normalize('NFD').replace(/ɑ/g, 'a').toLowerCase()].filter(character => /[\p{L}\p{M}]/u.test(character) && !/[\p{Script=Han}]/u.test(character)))

/** The fewest other readings a source needs before a letter missing from them says anything. */
export const READINGS_MIN = 40

/** The letters of a reading that none of its source's other readings use. */
export function strangeLetters(reading: string, others: readonly string[]): string[] {
  if (others.length < READINGS_MIN) return []
  const known = new Set(others.flatMap(other => [...lettersOf(other)]))
  return [...lettersOf(reading)].filter(letter => !known.has(letter))
}
