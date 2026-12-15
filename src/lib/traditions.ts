// Compare the labels actually supplied on records. The search taxonomy can merge
// Bouyei labels into Sawndip and infer other labels through implication.
export const traditionTags = {
  zhuang: ['古壯字', 'sawndip'],
  bouyei: ['布依字', '布依方塊字', 'bouyei'],
  nom: ['nom'],
  maonan: ['毛南土俗字', '古毛南字'],
  miao: ['miao'],
  yao: ['yao'],
}
export type Tradition = keyof typeof traditionTags
export type Group = Tradition | 'sawndip'
export const traditions = Object.keys(traditionTags) as Tradition[]

export function groupsFor(tags: string[], combined = false): Group[] {
  const direct = traditions.filter(key => traditionTags[key].some(tag => tags.includes(tag)))
  if (!combined || !direct.some(key => key === 'zhuang' || key === 'bouyei')) return direct
  return ['sawndip', ...direct.filter(key => key !== 'zhuang' && key !== 'bouyei')]
}

export type SharedRecord = { id: number; ids: string | null; layout: string | null; tags: string[] }
export type Pair = { key: string; a: Group; b: Group; records: SharedRecord[] }

export function overlaps(records: SharedRecord[], combined: boolean) {
  const pairs = new Map<string, Pair>()
  const shared: SharedRecord[] = []
  for (const record of records) {
    const groups = groupsFor(record.tags, combined)
    if (groups.length < 2) continue
    shared.push(record)
    for (const [i, a] of groups.entries()) {
      for (const b of groups.slice(i + 1)) {
        const key = a + '-' + b
        const pair = pairs.get(key) ?? { key, a, b, records: [] as SharedRecord[] }
        pair.records.push(record)
        pairs.set(key, pair)
      }
    }
  }
  return { shared, pairs: [...pairs.values()].sort((a, b) => b.records.length - a.records.length || a.key.localeCompare(b.key)) }
}
