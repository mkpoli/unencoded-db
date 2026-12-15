import type { Claim } from './claims'
import { codePointCharacters } from './ids'

export const FOLD_AFTER = 5

/** Keep the page's evidence order within each target. A shared sighting has one
 * full card and a reference in every subsequent group, so its anchor is unique. */
export function evidenceGroups<T extends { id: number }>(claims: readonly Claim[], sightings: readonly T[]) {
  const visible = new Set(sightings.map(s => s.id))
  const targets = new Map<string, { claims: Claim[]; ids: Set<number> }>()
  for (const claim of claims) {
    // A component model like 广 in 矿 is not the original character 礦.
    if (claim.kind !== 'relation' || claim.data?.relationship === 'analogical') continue
    const ids = claim.sightings.filter(id => visible.has(id))
    if (!ids.length) continue
    const target = codePointCharacters(claim.value) || claim.value
    const group = targets.get(target) ?? { claims: [], ids: new Set<number>() }
    group.claims.push(claim)
    for (const id of ids) group.ids.add(id)
    targets.set(target, group)
  }
  if (!targets.size) return []
  const shown = new Set<number>()
  const groups = Array.from(targets, ([target, { claims, ids }]) => ({
    target, claims,
    items: sightings.filter(s => ids.has(s.id)).map(sighting => {
      const shared = shown.has(sighting.id)
      shown.add(sighting.id)
      return { sighting, shared }
    }),
  }))
  const other = sightings.filter(s => !shown.has(s.id))
  if (other.length) groups.push({ target: '', claims: [], items: other.map(sighting => ({ sighting, shared: false })) })
  return groups.length > 1 || sightings.length > FOLD_AFTER ? groups : []
}
