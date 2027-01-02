import type { Claim } from './claims'
import { codePointCharacters, codePoints, encodedCharacter } from './ids'
import { encodedCharacter as isSingleEncoded } from './related'

// A record that only looks like an encoded character, or may be that character, holds no code of its own.
// These relations say so, and a search for the code finds the record by them.
export const CODE_LINKS: readonly unknown[] = ['homograph', 'uncertain']

/** The index row a record linked to this character is found by. */
export const linkedCodeRow = (char: string) => `p:u:${codePoints(char).slice(2)}`

/** The rows of a record for the encoded characters its claims link it to. */
export const linkedCodeRows = (claims: readonly Pick<Claim, 'kind' | 'value' | 'data'>[]) => [...new Set(claims.flatMap(claim => {
  if (claim.kind !== 'relation' || !CODE_LINKS.includes(claim.data?.relationship)) return []
  const char = codePointCharacters(claim.value) || claim.value.trim()
  return [...char].length === 1 && isSingleEncoded(char) ? [linkedCodeRow(char)] : []
}))]

/** The character a searched word such as `U+54E6` names, or '' for a word that is no code. */
export const searchedCode = (word: string) => /^U\+[0-9A-F]{4,6}$/i.test(word) ? encodedCharacter(word) : ''
