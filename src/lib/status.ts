import type { Claim } from '$lib/claims'
import { codedRecord } from '$lib/code'
import { VARIANT_RELATIONS, encodedCharacter } from '$lib/related'
import type { Status } from '$lib/scripts'

// What a record is follows from its claims; nobody sets it. The first rule that matches decides, and a
// record that no rule matches has no status. A relation to another record (R+0022) compares two records
// and says nothing of an encoded character. `of` is the related value of the claim that decided: the
// encoded character a variant or homograph is measured against.
export function statusClaim(claims: readonly Claim[]): { status: Status; of: string | null } | null {
  const related = (relationships: readonly unknown[], encoded: boolean) =>
    claims.find(claim => claim.kind === 'relation' && relationships.includes(claim.data?.relationship) && codedRecord(claim.value) === null && (!encoded || encodedCharacter(claim.value)))
  if (claims.some(claim => claim.kind === 'encoding' && claim.data?.charset === 'unicode')) return { status: 'encoded', of: null }
  for (const [status, relationships, encoded] of [['unifiable', ['unifiable'], false], ['homograph', ['homograph'], true], ['variant', VARIANT_RELATIONS, true]] as const) {
    const claim = related(relationships, encoded)
    if (claim) return { status, of: claim.value.normalize('NFC') || null }
  }
  return null
}

export const statusOf = (claims: readonly Claim[]): Status | null => statusClaim(claims)?.status ?? null
