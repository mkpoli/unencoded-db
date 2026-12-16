import type { Claim } from '../src/lib/claims'
import { ftsDocument, type SightingFields, type Via, type Cite } from '../src/lib/server/entries'
import { executeD1, importD1 } from './d1'

// Populate or reconcile `entry_fts` for all live records (and drop rows for hidden/merged records).
const [where] = process.argv.slice(2)
if (where !== '--local' && where !== '--remote') throw new Error('usage: bun scripts/sweep-fts.ts --local|--remote')
const read = <Row>(query: string) => JSON.parse(executeD1(where, '--json', '--command', query))[0].results as Row[]
const literal = (text: string) => `CAST(X'${Buffer.from(text).toString('hex')}' AS TEXT)`

type EntryRow = { id: number; description: string | null }
type ClaimRow = { entry_id: number; key: string; kind: string; value: string; data: string | null; sightings: string | null; under: string | null }
type SightingRow = {
  id: number; entry_id: number; place: string; original_date: string | null; page: string | null
  contexts: string | null; style: string | null; types: string | null; note: string | null; quotes: string | null
  closeness: string | null; location: string | null; lat: number | null; lng: number | null
  url: string | null; title: string | null; author: string | null; publisher: string | null; report_date: string | null
  container: string | null; source_kind: string | null; publication_kind: string | null; volume: string | null; number: string | null
}
type ViaRow = {
  sighting_id: number; quote: string | null
  url: string | null; title: string | null; author: string | null; publisher: string | null; report_date: string | null
  container: string | null; source_kind: string | null; publication_kind: string | null; volume: string | null; number: string | null
}
type CiteRow = {
  sighting_id: number; kind: string; cited_id: number | null; quote: string | null; note: string | null
  url: string | null; title: string | null; author: string | null; publisher: string | null; report_date: string | null
  container: string | null; source_kind: string | null; publication_kind: string | null; volume: string | null; number: string | null
}
type CommentRow = { entry_id: number; body: string }

const entries = read<EntryRow>('SELECT id, description FROM entries WHERE merged_into IS NULL AND hidden_at IS NULL ORDER BY id')
const claimRows = read<ClaimRow>('SELECT c.entry_id, c.key, c.kind, c.value, c.data, c.sightings, c.under FROM claims c JOIN entries e ON e.id = c.entry_id WHERE e.merged_into IS NULL AND e.hidden_at IS NULL ORDER BY c.entry_id, c.position')
const sightingRows = read<SightingRow>(`
  SELECT s.id, s.entry_id, s.place, s.original_date, s.page, s.contexts, s.style, s.types, s.note, s.quotes, s.closeness, s.location, s.lat, s.lng,
    c.url, c.title, c.author, c.publisher, c.report_date, c.container, c.source_kind, c.publication_kind, c.volume, c.number
  FROM sightings s
  JOIN entries e ON e.id = s.entry_id
  LEFT JOIN sources c ON c.id = s.source_id
  WHERE s.hidden_at IS NULL AND e.merged_into IS NULL AND e.hidden_at IS NULL
  ORDER BY s.entry_id, s.id
`)
const viaRows = read<ViaRow>(`
  SELECT v.sighting_id, v.quote, c.url, c.title, c.author, c.publisher, c.report_date, c.container, c.source_kind, c.publication_kind, c.volume, c.number
  FROM sighting_vias v
  JOIN sightings s ON s.id = v.sighting_id
  JOIN entries e ON e.id = s.entry_id
  JOIN sources c ON c.id = v.source_id
  WHERE s.hidden_at IS NULL AND e.merged_into IS NULL AND e.hidden_at IS NULL
  ORDER BY v.sighting_id, v.position
`)
const citeRows = read<CiteRow>(`
  SELECT k.sighting_id, k.kind, k.cited_id, k.quote, k.note, c.url, c.title, c.author, c.publisher, c.report_date, c.container, c.source_kind, c.publication_kind, c.volume, c.number
  FROM sighting_cites k
  JOIN sightings s ON s.id = k.sighting_id
  JOIN entries e ON e.id = s.entry_id
  LEFT JOIN sources c ON c.id = k.source_id
  WHERE s.hidden_at IS NULL AND e.merged_into IS NULL AND e.hidden_at IS NULL
  ORDER BY k.sighting_id, k.position
`)
const commentRows = read<CommentRow>(`
  SELECT cm.entry_id, cm.body
  FROM comments cm
  JOIN entries e ON e.id = cm.entry_id
  WHERE cm.hidden_at IS NULL AND e.merged_into IS NULL AND e.hidden_at IS NULL
  ORDER BY cm.entry_id, cm.id
`)

const claimsByEntry = new Map<number, ClaimRow[]>()
for (const row of claimRows) {
  const list = claimsByEntry.get(row.entry_id) ?? []
  list.push(row)
  claimsByEntry.set(row.entry_id, list)
}
const viasBySighting = new Map<number, Via[]>()
for (const { sighting_id, ...via } of viaRows) {
  const list = viasBySighting.get(sighting_id) ?? []
  list.push(via)
  viasBySighting.set(sighting_id, list)
}
const citesBySighting = new Map<number, Cite[]>()
for (const { sighting_id, cited_id, kind, ...cite } of citeRows) {
  const list = citesBySighting.get(sighting_id) ?? []
  list.push({ ...cite, kind: kind as Cite['kind'], sighting: cited_id })
  citesBySighting.set(sighting_id, list)
}
const sightingsByEntry = new Map<number, SightingFields[]>()
for (const { id, entry_id, ...sighting } of sightingRows) {
  const list = sightingsByEntry.get(entry_id) ?? []
  list.push({ ...sighting, vias: viasBySighting.get(id) ?? [], cites: citesBySighting.get(id) ?? [] })
  sightingsByEntry.set(entry_id, list)
}
const commentsByEntry = new Map<number, string[]>()
for (const row of commentRows) {
  const list = commentsByEntry.get(row.entry_id) ?? []
  list.push(row.body)
  commentsByEntry.set(row.entry_id, list)
}

const parseJson = (raw: string | null): Record<string, unknown> | null => {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null
  } catch { return null }
}

const statements: string[] = [
  'DELETE FROM entry_fts WHERE rowid NOT IN (SELECT id FROM entries WHERE merged_into IS NULL AND hidden_at IS NULL);',
]
for (const entry of entries) {
  const claims: Claim[] = (claimsByEntry.get(entry.id) ?? []).map(row => ({
    key: row.key,
    kind: row.kind as Claim['kind'],
    value: row.value,
    data: parseJson(row.data),
    sightings: [],
    under: [],
  }))
  const doc = ftsDocument(entry, claims, sightingsByEntry.get(entry.id) ?? [], commentsByEntry.get(entry.id) ?? [])
  statements.push(
    `DELETE FROM entry_fts WHERE rowid = ${entry.id};`,
    `INSERT INTO entry_fts(rowid, description, claims, sources, mentions, comments) VALUES(${entry.id}, ${literal(doc.description)}, ${literal(doc.claims)}, ${literal(doc.sources)}, ${literal(doc.mentions)}, ${literal(doc.comments)});`,
  )
}

// Apply in batches so large databases stay well within D1 SQL file size limits.
const BATCH = 200
for (let i = 0; i < statements.length; i += BATCH) {
  importD1(where, statements.slice(i, i + BATCH).join('\n'))
}
console.log(`${entries.length} live records indexed in entry_fts.`)
