import { groupsFor, traditions, traditionTags, type SharedRecord } from '$lib/traditions'

// Give each label its own bounded index walk. Read every comparison label
// of a selected record even when its other labels fall outside their windows.
const tags = Object.values(traditionTags).flat()
const parameters = tags.map(() => '?').join(',')
export const TAG_WINDOW = 512
export const traditionStatement = (db: D1Database, tag: string) => db.prepare(`
  SELECT e.id,
    (SELECT json_group_array(t.value) FROM claims t INDEXED BY claims_by_entry
      WHERE t.entry_id = e.id AND t.kind = 'tag' AND t.value IN (${parameters})) AS labels,
    EXISTS (SELECT 1 FROM claims r INDEXED BY claims_by_entry WHERE r.entry_id = e.id AND r.kind = 'reading') AND
    EXISTS (SELECT 1 FROM claims m INDEXED BY claims_by_entry WHERE m.entry_id = e.id AND m.kind = 'meaning') AS both
  FROM (
    SELECT DISTINCT entry_id FROM claims INDEXED BY claims_by_value
    WHERE kind = 'tag' AND value = ?
    ORDER BY entry_id LIMIT ?
  ) c LEFT JOIN entries e ON e.id = c.entry_id AND e.hidden_at IS NULL AND e.merged_into IS NULL
`).bind(...tags, tag, TAG_WINDOW + 1)

type Hit = { id: number | null; labels: string; both: number }

export async function traditionData(db: D1Database) {
  const batches = await db.batch<Hit>(tags.map(tag => traditionStatement(db, tag)))
  const coverage = traditions.map(group => ({ group, count: 0, both: 0 }))
  const sawndip = { group: 'sawndip' as const, count: 0, both: 0 }
  const seen = new Set<number>()
  const shared = new Map<number, string[]>()
  for (const { id, labels, both } of batches.flatMap(batch => batch.results.slice(0, TAG_WINDOW))) {
    if (id === null || seen.has(id)) continue
    seen.add(id)
    const direct = [...new Set<string>(JSON.parse(labels))]
    const groups = groupsFor(direct)
    if (groups.includes('zhuang') || groups.includes('bouyei')) {
      sawndip.count++
      sawndip.both += both
    }
    if (groups.length > 1) shared.set(id, direct)
    for (const row of coverage) {
      if (groups.includes(row.group)) {
        row.count++
        row.both += both
      }
    }
  }

  // Only fetch layouts for shared records. Recheck visibility if a record
  // was withdrawn between the two reads.
  const tiles = shared.size ? (await db.prepare(`
    SELECT id, ids, layout FROM entries
    WHERE id IN (SELECT value FROM json_each(?)) AND hidden_at IS NULL AND merged_into IS NULL
  `).bind(JSON.stringify([...shared.keys()])).all<Omit<SharedRecord, 'tags'>>()).results : []
  return {
    coverage,
    sawndip,
    partial: batches.some(batch => batch.results.length > TAG_WINDOW),
    records: tiles.map(tile => ({ ...tile, tags: shared.get(tile.id)! })).sort((a, b) => a.id - b.id),
  }
}
