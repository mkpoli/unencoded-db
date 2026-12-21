import type { Claim } from './claims'
import { codePointCharacters } from './ids'

export const FOLD_AFTER = 5

// Decode only for grouping. RelationCharacter needs the original spelling to render it once.
export function relationsByTarget(claims: readonly Claim[]) {
  const targets = new Map<string, Claim[]>()
  for (const claim of claims) {
    if (claim.kind !== 'relation') continue
    const key = codePointCharacters(claim.value) || claim.value
    const group = targets.get(key)
    if (group) group.push(claim)
    else targets.set(key, [claim])
  }
  return [...targets.values()]
}

/** Keep the page's evidence order within each target. A shared sighting has one
 * full card and a reference in every subsequent group, so its anchor is unique. */
export function evidenceGroups<T extends { id: number }>(claims: readonly Claim[], sightings: readonly T[]) {
  const visible = new Set(sightings.map(s => s.id))
  // A component model like 广 in 矿 is not the original character 礦.
  const targets = relationsByTarget(claims.filter(claim =>
    claim.data?.relationship !== 'analogical' && claim.sightings.some(id => visible.has(id))))
  if (!targets.length) return []
  const shown = new Set<number>()
  const groups = targets.map(claims => {
    const ids = new Set(claims.flatMap(c => c.sightings))
    return {
      target: claims[0].value, claims,
      items: sightings.filter(s => ids.has(s.id)).map(sighting => {
        const shared = shown.has(sighting.id)
        shown.add(sighting.id)
        return { sighting, shared }
      }),
    }
  })
  const other = sightings.filter(s => !shown.has(s.id))
  if (other.length) groups.push({ target: '', claims: [], items: other.map(sighting => ({ sighting, shared: false })) })
  return groups.length > 1 || sightings.length > FOLD_AFTER ? groups : []
}
