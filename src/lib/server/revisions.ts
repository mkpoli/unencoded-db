import { quotations } from '../quotations'
import { readDates, sightingDates } from './date-readings'
import { CITES_MAX, isCiteKind, STYLES, VIAS_MAX, closenessOf, isStoredContexts, isStoredSightingTypes, publicationKind, sourceKind } from '$lib/scripts'
import { historyFeed, type FeedCursor, type FeedScope } from './entries'
import { CITATION_FIELDS, entryFieldsOf, SIGHTING_FIELDS, VIA_INPUTS, VIA_IMAGE_FIELDS, tidyCites, tidyVias, type Cite, type EntryFields, type SightingFields, type Via, type ViaPicture } from './entries'

// Only entry fields are public; a snapshot can also hold sighting or internal data.
export const entrySnapshot = (raw: string): EntryFields | null => entryFieldsOf(raw)

// The chain of a snapshot: at most VIAS_MAX objects of the citation fields and an optional quote, each
// link a web address or null. A snapshot written before quotes, containers, kinds, closeness or reactions were kept reads as one without them.
// What a version says a link's pictures were, which only places the pictures a sighting still holds.
const isPicture = (raw: unknown): raw is ViaPicture => Boolean(raw) && typeof raw === 'object' && VIA_IMAGE_FIELDS.every(field => ['string', 'number'].includes(typeof (raw as Record<string, unknown>)[field]))
function parseVias(raw: unknown): Via[] | null {
  if (!Array.isArray(raw) || raw.length > VIAS_MAX) return null
  const vias: Via[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null
    if (item.container === undefined) item.container = null
    if (item.source_kind === undefined) item.source_kind = null
    if (item.publication_kind === undefined) item.publication_kind = null
    if (item.volume === undefined) item.volume = null
    if (item.number === undefined) item.number = null
    if (item.source_kind !== sourceKind(item.source_kind)) return null
    if (item.publication_kind !== publicationKind(item.publication_kind)) return null
    for (const field of CITATION_FIELDS) if (typeof item[field] !== 'string' && item[field] !== null) return null
    if (typeof item.quote !== 'string' && item.quote !== null && item.quote !== undefined) return null
    if (item.url !== null && !/^https?:\/\//i.test(item.url)) return null
    if (item.pictures !== undefined && !(Array.isArray(item.pictures) && item.pictures.every(isPicture))) return null
    vias.push({ ...Object.fromEntries(CITATION_FIELDS.map(field => [field, item[field]])), quote: typeof item.quote === 'string' ? item.quote : null, ...(item.pictures?.length ? { pictures: item.pictures } : {}) } as Via)
  }
  return tidyVias(vias)
}

function parseCites(raw: unknown): Cite[] | null {
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > CITES_MAX) return null
  const cites: Cite[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null
    if (!isCiteKind(item.kind)) return null
    if (item.sighting !== null && item.sighting !== undefined && (!Number.isSafeInteger(item.sighting) || item.sighting < 1)) return null
    if (item.container === undefined) item.container = null
    if (item.source_kind === undefined) item.source_kind = null
    if (item.publication_kind === undefined) item.publication_kind = null
    if (item.volume === undefined) item.volume = null
    if (item.number === undefined) item.number = null
    if (item.source_kind !== sourceKind(item.source_kind)) return null
    if (item.publication_kind !== publicationKind(item.publication_kind)) return null
    for (const field of CITATION_FIELDS) if (typeof item[field] !== 'string' && item[field] !== null) return null
    if (typeof item.quote !== 'string' && item.quote !== null && item.quote !== undefined) return null
    if (typeof item.note !== 'string' && item.note !== null && item.note !== undefined) return null
    if (item.url !== null && !/^https?:\/\//i.test(item.url)) return null
    cites.push({
      kind: item.kind,
      sighting: typeof item.sighting === 'number' ? item.sighting : null,
      ...Object.fromEntries(CITATION_FIELDS.map(field => [field, item[field]])),
      quote: typeof item.quote === 'string' ? item.quote : null,
      note: typeof item.note === 'string' ? item.note : null,
    } as Cite)
  }
  return tidyCites(cites)
}

// The text of a past version. A restore brings back the text and leaves the pictures as they are, those of the
// sighting and those of its chain.
export function sightingSnapshot(raw: string): SightingFields | null {
  try {
    const value = JSON.parse(raw)
    if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.place !== 'string') return null
    if (!('quotes' in value)) value.quotes = null
    if (!('container' in value)) value.container = null
    if (!('source_kind' in value)) value.source_kind = null
    if (!('publication_kind' in value)) value.publication_kind = null
    if (!('volume' in value)) value.volume = null
    if (!('number' in value)) value.number = null
    if (!('closeness' in value)) value.closeness = null
    if (!('location' in value)) value.location = null
    if (!('lat' in value)) value.lat = null
    if (!('lng' in value)) value.lng = null
    if (!('reaction_by' in value)) value.reaction_by = null
    if (!('reaction_where' in value)) value.reaction_where = null
    for (const field of SIGHTING_FIELDS) {
      if (field === 'lat' || field === 'lng') {
        if (value[field] !== null && (typeof value[field] !== 'number' || !Number.isFinite(value[field]))) return null
      } else if (typeof value[field] !== 'string' && value[field] !== null) return null
    }
    if ((value.lat === null) !== (value.lng === null)) return null
    if (value.lat !== null && (value.lat < -90 || value.lat > 90 || value.lng < -180 || value.lng > 180)) return null
    if (value.source_kind !== sourceKind(value.source_kind)) return null
    if (value.publication_kind !== publicationKind(value.publication_kind)) return null
    if (value.closeness !== closenessOf(value.closeness)) return null
    quotations(value.quotes)
    if (!isStoredContexts(value.contexts)) return null
    if (value.style !== null && !(STYLES as readonly string[]).includes(value.style)) return null
    if (!isStoredSightingTypes(value.types)) return null
    if (value.url !== null && !/^https?:\/\//i.test(value.url)) return null
    if (VIA_INPUTS.some(field => field in value)) return null
    const vias = parseVias(value.vias)
    if (!vias) return null
    const cites = parseCites(value.cites)
    if (!cites) return null
    return { ...Object.fromEntries(SIGHTING_FIELDS.map(field => [field, value[field]])), vias, ...(cites.length ? { cites } : {}) } as SightingFields
  } catch { return null }
}

// A merge and its undoing leave the record that stayed with new fields, and name the other record.
const ENTRY_KINDS = ['create', 'edit', 'revert', 'merge', 'unmerge']
const MERGE_KINDS = ['merge', 'unmerge']
const SIGHTING_KINDS = ['sighting', 'sighting_edit']

export type SnapshotRow = { sighting_id: number | null; kind: string; snapshot: string; redacted_at?: string | null }

// Whether a hide or an unhide is a reader's: evidence taken off its record or put back on it.
const removal = ({ kind, snapshot }: SnapshotRow) => (kind === 'hide' || kind === 'unhide') && snapshot.startsWith('{"removed":true')

// A past version as the history shows it: the text, and none of the pictures it held.
function shownSnapshot(raw: string) {
  const fields = sightingSnapshot(raw)
  return fields && { ...fields, vias: fields.vias.map(({ pictures: _, ...via }) => via) }
}

// The old version a revision holds, or null for a change that changed no readable text.
export function revisionFields(row: SnapshotRow) {
  const moved = row.kind === 'edit' || row.kind === 'create' ? moveSnapshot(row.snapshot) : null
  const kind = removal(row)
    ? row.sighting_id == null
      ? (row.kind === 'hide' ? 'remove_record' : 'put_back_record')
      : (row.kind === 'hide' ? 'remove' : 'put_back')
    : moved && row.kind === 'edit' ? 'move' : row.kind
  return {
    kind,
    moved,
    fields: !row.redacted_at && !row.sighting_id && ENTRY_KINDS.includes(row.kind) ? entrySnapshot(row.snapshot) : null,
    sightingFields: !row.redacted_at && row.sighting_id && SIGHTING_KINDS.includes(row.kind) ? shownSnapshot(row.snapshot) : null,
    merge: MERGE_KINDS.includes(row.kind) ? mergeSnapshot(row.snapshot) : null,
  }
}

// Which evidence an edit moved, or a record was made for, and the record it went to or came from.
function moveSnapshot(raw: string): { sighting: number; to?: number; from?: number } | null {
  try {
    const { sighting, to, from } = JSON.parse(raw)?.moved ?? {}
    const id = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0
    return !id(sighting) ? null : id(to) ? { sighting, to } : id(from) ? { sighting, from } : null
  } catch { return null }
}

// The other record of a merge: the duplicate a record took in (`from`), or the record a duplicate joined (`into`).
function mergeSnapshot(raw: string): { from: number } | { into: number } | null {
  try {
    const value = JSON.parse(raw)
    if (Number.isSafeInteger(value?.from) && value.from > 0) return { from: value.from }
    if (Number.isSafeInteger(value?.into) && value.into > 0) return { into: value.into }
    return null
  } catch { return null }
}

export const revisionDates = (db: D1Database, rows: { sightingFields: SightingFields | null; prevSightingFields?: SightingFields | null }[]) =>
  readDates(db, sightingDates(rows.flatMap(row => [row.sightingFields, row.prevSightingFields].filter((s): s is SightingFields => Boolean(s)))))

type DiffableRow = {
  id: number
  entry_id: number
  sighting_id: number | null
  kind: string
  redacted?: boolean
  redacted_at?: string | null
  fields: EntryFields | null
  sightingFields: SightingFields | null
}

const isEntrySnapshotKind = (kind: string) => ENTRY_KINDS.includes(kind) || kind === 'move'
const isSightingSnapshotKind = (kind: string) => SIGHTING_KINDS.includes(kind)

/** Attach each edited revision's immediately preceding snapshot so the history UI can render a diff. */
export async function attachPreviousSnapshots<T extends DiffableRow>(
  db: D1Database,
  rows: T[],
  options: { contiguous?: boolean; hasOlder?: boolean } = {},
): Promise<(T & { prevFields: EntryFields | null; prevSightingFields: SightingFields | null; prevRevisionId: number | null })[]> {
  const { contiguous = false, hasOlder = true } = options
  const prevByRow = new Map<number, { prevFields: EntryFields | null; prevSightingFields: SightingFields | null; prevRevisionId: number | null }>()
  const missing: { id: number; entry_id: number; sighting_id: number | null }[] = []

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    const needsEntry = row.fields !== null && row.kind !== 'create'
    const needsSighting = row.sightingFields !== null && row.kind !== 'sighting'
    if (!needsEntry && !needsSighting) continue

    if (contiguous) {
      let found = false
      for (let j = i + 1; j < rows.length; j++) {
        const cand = rows[j]
        if (needsEntry && cand.sighting_id === null && isEntrySnapshotKind(cand.kind)) {
          const redacted = Boolean(cand.redacted || cand.redacted_at)
          prevByRow.set(row.id, { prevFields: redacted ? null : cand.fields, prevSightingFields: null, prevRevisionId: redacted ? null : cand.id })
          found = true
          break
        }
        if (needsSighting && cand.sighting_id === row.sighting_id && isSightingSnapshotKind(cand.kind)) {
          const redacted = Boolean(cand.redacted || cand.redacted_at)
          prevByRow.set(row.id, { prevFields: null, prevSightingFields: redacted ? null : cand.sightingFields, prevRevisionId: redacted ? null : cand.id })
          found = true
          break
        }
      }
      if (found || !hasOlder) continue
    }
    missing.push({ id: row.id, entry_id: row.entry_id, sighting_id: needsSighting ? row.sighting_id : null })
  }

  if (missing.length) {
    const missingEntries = missing.filter(item => item.sighting_id === null)
    const missingSightings = missing.filter(item => item.sighting_id !== null)
    type PrevRow = { for_id: number; id: number; sighting_id: number | null; kind: string; snapshot: string; redacted_at: string | null }
    const batches: Promise<{ results: PrevRow[] }>[] = []

    if (missingEntries.length) {
      batches.push(
        db
          .prepare(`
            SELECT CAST(json_extract(q.value, '$.id') AS INTEGER) AS for_id,
                   p.id, p.sighting_id, p.kind, p.snapshot, p.redacted_at
            FROM json_each(?) q
            JOIN revisions p ON p.id = (
              SELECT r.id FROM revisions r
              WHERE r.entry_id = CAST(json_extract(q.value, '$.entry_id') AS INTEGER)
                AND r.id < CAST(json_extract(q.value, '$.id') AS INTEGER)
                AND r.sighting_id IS NULL
                AND r.kind IN ('create','edit','revert','merge','unmerge')
              ORDER BY r.id DESC LIMIT 1
            )
          `)
          .bind(JSON.stringify(missingEntries))
          .all<PrevRow>(),
      )
    }

    if (missingSightings.length) {
      batches.push(
        db
          .prepare(`
            SELECT CAST(json_extract(q.value, '$.id') AS INTEGER) AS for_id,
                   p.id, p.sighting_id, p.kind, p.snapshot, p.redacted_at
            FROM json_each(?) q
            JOIN revisions p ON p.id = (
              SELECT r.id FROM revisions r
              WHERE r.entry_id = CAST(json_extract(q.value, '$.entry_id') AS INTEGER)
                AND r.sighting_id = CAST(json_extract(q.value, '$.sighting_id') AS INTEGER)
                AND r.id < CAST(json_extract(q.value, '$.id') AS INTEGER)
                AND r.sighting_id IS NOT NULL
                AND r.kind IN ('sighting','sighting_edit')
              ORDER BY r.id DESC LIMIT 1
            )
          `)
          .bind(JSON.stringify(missingSightings))
          .all<PrevRow>(),
      )
    }

    for (const { results } of await Promise.all(batches)) {
      for (const prev of results) {
        const parsed = revisionFields(prev)
        prevByRow.set(prev.for_id, {
          prevFields: parsed.fields,
          prevSightingFields: parsed.sightingFields,
          prevRevisionId: prev.redacted_at ? null : prev.id,
        })
      }
    }
  }

  return rows.map(row => ({
    ...row,
    prevFields: prevByRow.get(row.id)?.prevFields ?? null,
    prevSightingFields: prevByRow.get(row.id)?.prevSightingFields ?? null,
    prevRevisionId: prevByRow.get(row.id)?.prevRevisionId ?? null,
  }))
}

/** The cursor a history page's address names, or undefined when it names one badly. */
export function feedCursor(url: URL): FeedCursor | undefined {
  const read = (name: string) => {
    const value = url.searchParams.get(name)
    if (value === null) return null
    return /^[1-9]\d{0,15}$/.test(value) ? Number(value) : undefined
  }
  const before = read('before'), after = read('after')
  if (before === undefined || after === undefined || (before !== null && after !== null)) return undefined
  const flat = url.searchParams.get('flat')
  if (flat !== null && flat !== '1') return undefined
  return { before, after, flat: flat === '1' }
}

/** A page of the history as a page shows it: each single change with what it holds, each run as it is. */
export async function feedPage(db: D1Database, scope: FeedScope, cursor: FeedCursor) {
  const feed = await historyFeed(db, scope, cursor)
  const rawItems = feed.items.map(item => {
    if ('run' in item) return item
    const { snapshot, sighting_rev, ...row } = item
    return { ...row, sightingRev: sighting_rev ?? null, ...revisionFields({ sighting_id: row.sighting_id, kind: row.kind, snapshot, redacted_at: row.redacted_at }) }
  })
  const rows = await attachPreviousSnapshots(db, rawItems.flatMap(item => 'run' in item ? [] : [item]))
  const byId = new Map(rows.map(row => [row.id, row]))
  const items = rawItems.map(item => ('run' in item ? item : byId.get(item.id)!))
  return { items, dates: await revisionDates(db, rows), older: feed.older, newer: feed.newer, paged: cursor.before != null || cursor.after != null, flat: Boolean(cursor.flat) }
}
