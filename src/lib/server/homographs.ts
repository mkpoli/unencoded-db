// Forms shared by unrelated words: records linked by `relation: homograph` claims (to an encoded
// character, to an IDS, or to another record by code), grouped into connected components with their
// language, readings, meanings and evidence.
import { codedRecord } from '$lib/code'
import { cleanIds, codePointCharacters, codePoints, encodedCharacter as unicodeCodeChar } from '$lib/ids'
import { encodedCharacter as isEncodedCharacter } from '$lib/related'

export const HOMOGRAPH_PAGE = 20
export const HOMOGRAPH_GROUP_MAX = 12
export const HOMOGRAPH_SIGHTINGS = 3
// Groups are only complete when every homograph relation is known, so all of them are read; the newest
// ones win if there are ever more than this.
export const HOMOGRAPH_RELATIONS = 5000
// The records read for one character or description a relation names. A common one may stand on thousands.
export const HOMOGRAPH_TARGETS = 60

export type HomographCursor = { entry: number; id: number }
export type HomographReading = { value: string; doculect: string | null }
export type HomographSighting = {
  id: number
  place: string
  original_date: string | null
  page: string | null
  title: string | null
  author: string | null
  report_date: string | null
  url: string | null
  thumb_key: string | null
}
export type HomographRecord = {
  id: number
  ids: string | null
  layout: string | null
  cover_key: string | null
  sightingCount: number
  readings: HomographReading[]
  meanings: string[]
  unicodeCodes: string[]
  doculects: string[]
  sightings: HomographSighting[]
}
export type HomographEncoded = { char: string; codePoint: string; hasRecord: boolean }
export type HomographGroup = {
  key: string
  encoded: HomographEncoded[]
  formIds: string | null
  formLayout: string | null
  formGlyphId: number | null
  formCover: string | null
  records: HomographRecord[]
  /** Members beyond HOMOGRAPH_GROUP_MAX, by id. */
  rest: number[]
}

export function parseHomographCursor(text: string): HomographCursor | null {
  const [, entry, id] = /^([1-9]\d{0,14})\.([1-9]\d{0,14})$/.exec(text) ?? []
  return entry ? { entry: Number(entry), id: Number(id) } : null
}

const isBefore = (a: HomographCursor, b: HomographCursor) => a.entry < b.entry || (a.entry === b.entry && a.id < b.id)

// The limit applies before hidden and merged records are left out, so they cannot lengthen the scan.
export const homographRelationsStatement = (db: D1Database, limit = HOMOGRAPH_RELATIONS) =>
  db.prepare(`SELECT c.id, c.entry_id, c.value
    FROM (
      SELECT id, entry_id, value FROM claims INDEXED BY claims_homograph
      WHERE kind = 'relation' AND json_extract(data, '$.relationship') = 'homograph'
      ORDER BY entry_id DESC, id DESC
      LIMIT ?
    ) c
    CROSS JOIN entries e ON e.id = c.entry_id
    WHERE e.merged_into IS NULL AND e.hidden_at IS NULL`)
    .bind(limit)

export const liveRecordsStatement = (db: D1Database, ids: readonly number[]) =>
  db.prepare(`WITH RECURSIVE named(origin, id) AS (
      SELECT value, value FROM json_each(?)
      UNION
      SELECT n.origin, e.merged_into FROM named n JOIN entries e ON e.id = n.id WHERE e.merged_into IS NOT NULL
    )
    SELECT n.origin, n.id AS entry_id FROM named n JOIN entries e ON e.id = n.id WHERE e.merged_into IS NULL AND e.hidden_at IS NULL`)
    .bind(JSON.stringify(ids))

export const encodedEntriesStatement = (db: D1Database, codes: readonly string[]) =>
  db.prepare(`SELECT c.entry_id, c.value
    FROM json_each(?) j
    CROSS JOIN claims c ON c.id IN (SELECT id FROM claims INDEXED BY claims_by_value WHERE kind = 'encoding' AND value = j.value LIMIT ${HOMOGRAPH_TARGETS})
    CROSS JOIN entries e ON e.id = c.entry_id
    WHERE json_extract(c.data, '$.charset') = 'unicode'
      AND e.merged_into IS NULL AND e.hidden_at IS NULL`)
    .bind(JSON.stringify(codes))

export const idsEntriesStatement = (db: D1Database, idsValues: readonly string[]) =>
  db.prepare(`SELECT c.entry_id, c.value
    FROM json_each(?) j
    CROSS JOIN claims c ON c.id IN (SELECT id FROM claims INDEXED BY claims_by_value WHERE kind = 'ids' AND value = j.value LIMIT ${HOMOGRAPH_TARGETS})
    CROSS JOIN entries e ON e.id = c.entry_id
    WHERE e.merged_into IS NULL AND e.hidden_at IS NULL`)
    .bind(JSON.stringify(idsValues))

export const homographEntriesStatement = (db: D1Database, entryIds: readonly number[]) =>
  db.prepare(`SELECT e.id, e.ids, e.layout, e.cover_key, e.sightings
    FROM json_each(?) j
    CROSS JOIN entries e ON e.id = j.value
    WHERE e.merged_into IS NULL AND e.hidden_at IS NULL`)
    .bind(JSON.stringify(entryIds))

export const homographClaimsStatement = (db: D1Database, entryIds: readonly number[]) =>
  db.prepare(`SELECT c.entry_id, c.position, c.kind, c.value, c.data
    FROM json_each(?) j
    CROSS JOIN claims c INDEXED BY claims_by_entry ON c.entry_id = j.value
    WHERE +c.kind IN ('meaning', 'reading', 'encoding', 'ids')`)
    .bind(JSON.stringify(entryIds))

export const homographSightingsStatement = (db: D1Database, entryIds: readonly number[]) =>
  db.prepare(`SELECT s.entry_id, s.id, s.place, s.original_date, s.page,
      c.title, c.author, c.report_date, c.url, x.thumb_key
    FROM json_each(?) j
    CROSS JOIN sightings s ON s.id IN (
      SELECT id FROM sightings INDEXED BY sightings_visible_export
      WHERE entry_id = j.value AND hidden_at IS NULL
      ORDER BY id LIMIT ${HOMOGRAPH_SIGHTINGS}
    )
    LEFT JOIN sources c ON c.id = s.source_id
    LEFT JOIN sighting_media x ON x.sighting_id = s.id AND x.position = 0`)
    .bind(JSON.stringify(entryIds))

type RelationRow = { id: number; entry_id: number; value: string }
type Target =
  | { kind: 'code'; id: number }
  | { kind: 'char'; char: string }
  | { kind: 'ids'; ids: string }

function classifyTarget(raw: string): Target | null {
  const record = codedRecord(raw)
  if (record !== null) return { kind: 'code', id: record }
  const fromCode = codePointCharacters(raw)
  const candidate = fromCode || raw.normalize('NFC').trim()
  if (isEncodedCharacter(candidate)) return { kind: 'char', char: candidate }
  const ids = cleanIds(fromCode || raw)
  return ids ? { kind: 'ids', ids } : null
}

const codeSpellings = (char: string) => { const upper = codePoints(char); return [...new Set([upper, upper.toLowerCase(), upper.replace(/[0-9A-F]+(?= |$)/g, hex => hex.toLowerCase())])] }

class UnionFind {
  private parent = new Map<string, string>()
  find(x: string): string {
    let root = this.parent.get(x)
    if (root === undefined) { this.parent.set(x, x); return x }
    while (root !== this.parent.get(root)) root = this.parent.get(root)!
    let cur = x
    while (cur !== root) { const next = this.parent.get(cur)!; this.parent.set(cur, root); cur = next }
    return root
  }
  union(a: string, b: string) {
    const ra = this.find(a), rb = this.find(b)
    if (ra !== rb) this.parent.set(rb, ra)
  }
}

type PendingGroup = { leader: HomographCursor; entryIds: number[]; encoded: HomographEncoded[]; targetIds: string | null }
type Component = {
  leader: HomographCursor
  entries: Set<number>
  claimants: Map<string, Set<number>> // char -> records that say they are a homograph of it
  idsTargets: Set<string>
}

const addTo = <K>(map: Map<K, Set<number>>, key: K, id: number) => { map.set(key, (map.get(key) ?? new Set<number>()).add(id)) }

/** Connected components of records and shared homograph targets, newest relation first. */
async function homographComponents(db: D1Database): Promise<PendingGroup[]> {
  const { results } = await homographRelationsStatement(db).all<RelationRow>()
  const relations = results.sort((a, b) => b.entry_id - a.entry_id || b.id - a.id)
  const links = relations.flatMap(relation => {
    const target = classifyTarget(relation.value)
    return target ? [{ relation, target }] : []
  })
  if (!links.length) return []

  const codes = new Set<number>(), chars = new Set<string>(), idsValues = new Set<string>()
  for (const { target } of links) {
    if (target.kind === 'code') codes.add(target.id)
    else if (target.kind === 'char') chars.add(target.char)
    else idsValues.add(target.ids)
  }
  const [liveRes, encodedRes, idsRes] = await db.batch<unknown>([
    liveRecordsStatement(db, [...codes]),
    encodedEntriesStatement(db, [...chars].flatMap(codeSpellings)),
    idsEntriesStatement(db, [...idsValues]),
  ])
  const liveByCode = new Map((liveRes.results as { origin: number; entry_id: number }[]).map(row => [Number(row.origin), row.entry_id]))
  const encodedByChar = new Map<string, Set<number>>()
  for (const row of encodedRes.results as { entry_id: number; value: string }[]) {
    const char = unicodeCodeChar(row.value)
    if (char) addTo(encodedByChar, char, row.entry_id)
  }
  const entriesByIds = new Map<string, Set<number>>()
  for (const row of idsRes.results as { entry_id: number; value: string }[]) addTo(entriesByIds, cleanIds(row.value), row.entry_id)

  const targetEntries = (target: Target): Iterable<number> => {
    if (target.kind === 'char') return encodedByChar.get(target.char) ?? []
    if (target.kind === 'ids') return entriesByIds.get(target.ids) ?? []
    const live = liveByCode.get(target.id)
    return live === undefined ? [] : [live]
  }

  const uf = new UnionFind()
  const entryNode = (id: number) => `e:${id}`
  for (const { relation, target } of links) {
    const from = entryNode(relation.entry_id)
    if (target.kind === 'char') uf.union(from, `c:${target.char}`)
    else if (target.kind === 'ids') uf.union(from, `i:${target.ids}`)
    for (const id of targetEntries(target)) uf.union(from, entryNode(id))
  }

  const components = new Map<string, Component>()
  for (const { relation, target } of links) {
    const root = uf.find(entryNode(relation.entry_id))
    let component = components.get(root)
    if (!component) {
      // Relations come newest first, so the first one seen leads its component.
      component = { leader: { entry: relation.entry_id, id: relation.id }, entries: new Set(), claimants: new Map(), idsTargets: new Set() }
      components.set(root, component)
    }
    component.entries.add(relation.entry_id)
    for (const id of targetEntries(target)) component.entries.add(id)
    if (target.kind === 'char') addTo(component.claimants, target.char, relation.entry_id)
    else if (target.kind === 'ids') component.idsTargets.add(target.ids)
  }

  return [...components.values()].flatMap(({ leader, entries, claimants, idsTargets }) => {
    // A record may carry the code point and still be a homograph of that character: it documents the
    // unrelated use, so only another record stands for the character itself.
    const encoded = [...claimants].map(([char, claiming]) => ({
      char,
      codePoint: codePoints(char),
      hasRecord: [...(encodedByChar.get(char) ?? [])].some(id => !claiming.has(id)),
    }))
    if (entries.size < 2 && !encoded.some(item => !item.hasRecord)) return []
    return [{ leader, entryIds: [...entries].sort((a, b) => a - b), encoded, targetIds: [...idsTargets][0] ?? null }]
  })
}

type EntryMetaRow = { id: number; ids: string | null; layout: string | null; cover_key: string | null; sightings: number }
type ClaimMetaRow = { entry_id: number; position: number; kind: string; value: string; data: string | null }
type SightingMetaRow = HomographSighting & { entry_id: number }

export async function homographPage(db: D1Database, after: HomographCursor | null = null): Promise<{ groups: HomographGroup[]; next: string | null }> {
  const listed = (await homographComponents(db)).filter(group => !after || isBefore(group.leader, after))
  const chosen = listed.slice(0, HOMOGRAPH_PAGE)
  const last = chosen.at(-1)
  const next = last && listed.length > HOMOGRAPH_PAGE ? `${last.leader.entry}.${last.leader.id}` : null

  if (!chosen.length) return { groups: [], next }

  const entryIds = [...new Set(chosen.flatMap(group => group.entryIds.slice(0, HOMOGRAPH_GROUP_MAX)))]
  const [entriesRes, claimsRes, sightingsRes] = await db.batch<unknown>([
    homographEntriesStatement(db, entryIds),
    homographClaimsStatement(db, entryIds),
    homographSightingsStatement(db, entryIds),
  ])

  const entryMap = new Map<number, EntryMetaRow>()
  for (const row of entriesRes.results as EntryMetaRow[]) entryMap.set(row.id, row)

  const readingsByEntry = new Map<number, HomographReading[]>()
  const meaningsByEntry = new Map<number, string[]>()
  const unicodeByEntry = new Map<number, string[]>()
  const idsByEntry = new Map<number, string[]>()

  const sortedClaims = [...(claimsRes.results as ClaimMetaRow[])].sort((a, b) => a.entry_id - b.entry_id || a.position - b.position)
  for (const row of sortedClaims) {
    const data = row.data ? JSON.parse(row.data) as Record<string, unknown> : null
    if (row.kind === 'reading') {
      const doculect = typeof data?.doculect === 'string' && data.doculect ? data.doculect : null
      const list = readingsByEntry.get(row.entry_id) ?? []
      list.push({ value: row.value, doculect })
      readingsByEntry.set(row.entry_id, list)
    } else if (row.kind === 'meaning') {
      const list = meaningsByEntry.get(row.entry_id) ?? []
      list.push(row.value)
      meaningsByEntry.set(row.entry_id, list)
    } else if (row.kind === 'encoding' && data?.charset === 'unicode') {
      const list = unicodeByEntry.get(row.entry_id) ?? []
      list.push(row.value)
      unicodeByEntry.set(row.entry_id, list)
    } else if (row.kind === 'ids') {
      const list = idsByEntry.get(row.entry_id) ?? []
      list.push(row.value)
      idsByEntry.set(row.entry_id, list)
    }
  }

  const sightingsByEntry = new Map<number, HomographSighting[]>()
  const sortedSightings = [...(sightingsRes.results as SightingMetaRow[])].sort((a, b) => a.entry_id - b.entry_id || a.id - b.id)
  for (const { entry_id, ...sighting } of sortedSightings) {
    const list = sightingsByEntry.get(entry_id) ?? []
    list.push(sighting)
    sightingsByEntry.set(entry_id, list)
  }

  const groups: HomographGroup[] = []
  for (const group of chosen) {
    const records: HomographRecord[] = []
    for (const id of group.entryIds.slice(0, HOMOGRAPH_GROUP_MAX)) {
      const meta = entryMap.get(id)
      if (!meta) continue
      const readings = readingsByEntry.get(id) ?? []
      const doculects = [...new Set(readings.flatMap(reading => reading.doculect ? [reading.doculect] : []))]
      records.push({
        id: meta.id,
        ids: meta.ids ?? idsByEntry.get(id)?.[0] ?? null,
        layout: meta.layout,
        cover_key: meta.cover_key,
        sightingCount: meta.sightings,
        readings,
        meanings: meaningsByEntry.get(id) ?? [],
        unicodeCodes: unicodeByEntry.get(id) ?? [],
        doculects,
        sightings: sightingsByEntry.get(id) ?? [],
      })
    }
    const withIds = records.find(record => record.ids)
    const withCover = records.find(record => record.cover_key)
    const formIds = group.targetIds ?? withIds?.ids ?? null
    const matchingIdsRecord = formIds ? records.find(record => record.ids === formIds) : null
    groups.push({
      key: `${group.leader.entry}.${group.leader.id}`,
      encoded: group.encoded,
      formIds,
      formLayout: matchingIdsRecord?.layout ?? (formIds === withIds?.ids ? withIds?.layout ?? null : null),
      formGlyphId: matchingIdsRecord?.id ?? (formIds === withIds?.ids ? withIds?.id ?? null : null),
      formCover: withCover?.cover_key ?? null,
      records,
      rest: group.entryIds.slice(HOMOGRAPH_GROUP_MAX),
    })
  }

  return { groups, next }
}
