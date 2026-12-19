import { expect, test } from 'bun:test'
import { newClaim } from './claims'
import { evidenceGroups, relationsByTarget } from './evidence-groups'

const cited = (target: string, sightings: number[], relationship = 'variant') =>
  newClaim('relation', target, { relationship }, { sightings })
const cards = (...ids: number[]) => ids.map(id => ({ id }))

test('one target can have several claims, each with its own evidence and certainty', () => {
  const printed = cited('庵', [1], 'simplified')
  const diary = cited('U+5EB5', [2, 3], 'uncertain')
  const groups = evidenceGroups([printed, cited('廣', [4]), diary], cards(3, 4, 2, 1))
  expect(groups.map(g => g.target)).toEqual(['庵', '廣'])
  expect(groups[0].claims).toEqual([printed, diary])
  expect(groups[0].items.map(i => i.sighting.id)).toEqual([3, 2, 1])
})

test('every target gets shared evidence while each full card appears exactly once', () => {
  const groups = evidenceGroups([cited('發', [1, 2]), cited('髮', [1]), cited('發', [2])], cards(2, 1))
  expect(groups.map(g => g.items.map(i => [i.sighting.id, i.shared]))).toEqual([[[2, false], [1, false]], [[1, true]]])
})

test('hidden evidence stays out and unassigned evidence stays available in source order', () => {
  const groups = evidenceGroups([cited('唐', [9]), cited('廉', [1, 9]), newClaim('reading', 'lián', null, { sightings: [2] })], cards(3, 1, 2))
  expect(groups.map(g => [g.target, g.items.map(i => i.sighting.id)])).toEqual([['廉', [1]], ['', [3, 2]]])
})

test('a lone source and its component model need no grouping', () => {
  expect(evidenceGroups([cited('礦', [1], 'simplified'), cited('R+19E8', [1], 'analogical')], cards(1))).toEqual([])
  expect(evidenceGroups([], cards(1, 2))).toEqual([])
  expect(evidenceGroups([cited('礦', [1])], [])).toEqual([])
})

test('a long single-target record can fold while a short one stays flat', () => {
  const claim = cited('摩', [1, 2, 3, 4, 5, 6])
  expect(evidenceGroups([claim], cards(1, 2, 3, 4, 5))).toEqual([])
  expect(evidenceGroups([claim], cards(1, 2, 3, 4, 5, 6))[0].items).toHaveLength(6)
})

test('use the original spelling for display even when the decoded target looks like a code', () => {
  const literalCode = 'U+0055 U+002B U+0034 U+0045 U+0030 U+0030'
  const claims = [cited(literalCode, [1]), cited('U+4E00', [2]), cited('一', [3])]
  expect(relationsByTarget(claims).map(([first]) => first.value)).toEqual([literalCode, 'U+4E00'])
  const groups = evidenceGroups(claims, cards(1, 2, 3))
  expect(groups.map(g => g.target)).toEqual([literalCode, 'U+4E00'])
  expect(groups[1].items).toHaveLength(2)
})
