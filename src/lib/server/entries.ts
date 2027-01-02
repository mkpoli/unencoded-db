import { error } from '@sveltejs/kit'
import { parseSightingRef } from '$lib/cites'
import { isCompositionLink, isOwnLink } from '$lib/composition-link'
import { detectBatchCycles } from '$lib/entry-links'
import type { RetireReason } from '$lib/retire'
import { quotations, QUOTATIONS_MAX } from '../quotations'
import { sampledSightings } from './source-sightings'
import { sourceCitationsRefreshStatements } from './source-graph'
import { sourceMatches, sourceMatchParams } from './source-aliases'
import { authorKeys, nameKey, nameLabel, sourceKeys, sourceNameKey } from '../name-key'
// The store of records: an entry is a character, a claim is one thing the record states about it, a
// sighting is one place it was seen, and every state of a record or a sighting is a row in `revisions`.
// Each list reads one range of `entry_tags`, so its cost does not grow with the table, and a record is
// in a list only while it holds that list's tag.
import { CITES_MAX, closenessOf, closenessRank, CONTEXTS, datesOriginal, datingOriginal, isCiteKind, NEEDS, publicationKind, secondhand, sourceKind, parseContexts, parseSightingTypes, SELF_MADE_TAG, SIGHTING_TYPES, STATUSES, storeChosen, STYLES, VIAS_MAX, type CiteKind, type Closeness, type Context, type Need, type SightingType, type Status } from '$lib/scripts'
import { cleanIds, codePoints, encodedCharacter, idsSpellingVariants } from '$lib/ids'
import { idsAtLevel, isDescription } from 'ids-input'
import { isSourceless } from '$lib/warning'
import { gather } from './warning'
import { referenceComplete } from '$lib/readiness'
import { statusClaim, statusOf } from '$lib/status'
import { isPlannedBlock, isUnicodeBlock, PLANNED, sortUnicodeBlockSlices, statusUnicodeBlocks, type UnicodeBlockId, type UnicodeBlockSlice } from '$lib/unicode-blocks'
import { plannedForExtK } from '$lib/ext-k'
import { EXT_K_TAG } from './ext-k-tags'
import { compositionOf, creatorKey, encodingsOf, joinClaims, mapSightings, moveClaims, newClaim, parseClaims, partClaims, primaryIdsOf, primaryLayoutOf, readClaims, relationsTo, restoreClaims, shapeCodeClaimsOf, validCreator, valuesOf, type Brought, type Claim, type ClaimError } from '$lib/claims'
import { partRoleRowsOf, partScriptsOf, type PartRole } from '$lib/composition'
import { layoutText } from '$lib/layout'
import { IVD, LISTABLE, MARKED, registeredIn } from '$lib/registries'
import { FILE_ROWS, filedUnder, tagsMade } from './tags'
import { closedTo, isModerator, isWaiting, RUNNING, runningCheck, unseenBy } from './waiting'
import { WHO, WHO_COLUMNS } from './people'
import type { Tag } from '$lib/tags'
import { BRANCH_MIN, fileRecord, KANGXI, parsePath, pathsOf, radicalEquivalent } from '$lib/radicals'
import { assimilationEquivalents } from 'han-compose/assimilation-forms'
import { groupMates } from '$lib/similar'
import { abstractPart, abstractStructureRows, assimilationStructures, isOperator, partRowsOf, partsOf, structurePattern } from '$lib/structure'
import { codedRecord, recordCode } from '$lib/code'
import { encodedCharacter as isSingleEncoded, type RelationKind } from '$lib/related'
import { PART_RUN_MAX, PART_SPELLINGS_MAX } from '$lib/ids-variants'
import { BOXES_MAX, MEDIA_MAX, STROKES_MAX } from '$lib/limits'
import { cleanSourceUrl } from '$lib/source-url'
import { formsOf } from '$lib/forms'
import { compareDays, dateText, decadeOf, decadeStart, isDecade } from '$lib/dates'
import { buildEntryStemma, removedNodeId, STEMMA_NODES_LIMIT, unseenNodeId, witnessNodeId, yearFor, type StemmaEdge, type StemmaGraph, type StemmaNode } from '$lib/stemma'
import { datedYear, prepareDates, readDates, sightingDates, type DateBook } from './date-readings'
import { hashHex } from './image'
import { ORDER, PAGE, PAGE_SIZES, SEEDS, seedOf, type Order, type SourceSightingSort, type SourceSort } from '$lib/order'
import { charOrderOf, pageOrderOf } from '$lib/book-order'
import { cleanHandGlyph } from '$lib/hand-glyph'
import { cleanCoordinates, cleanLocation } from '$lib/location'
import { nextPrefix, normalizeShapeInput, parseShapeQuery, type DerivedShapeCode, type ShapeMethod } from '$lib/shape-codes'
import { resolveShapeCodeIndex } from './shape-codes'
import { buildFtsQuery, FTS_CLAUSES_MAX, ftsIndexText, ftsOrTerms, ftsTokens } from '$lib/fts'
import { linkedCodeRow, linkedCodeRows, searchedCode } from '$lib/linked-codes'

export type EntryFields = { description: string | null; radical: string | null; strokes: number | null; glyph?: string | null; claims: Claim[] }
// A source as its citation fields. A sighting's `vias` list them from the one nearest the cited work outward.
export type Citation = Record<typeof CITATION_FIELDS[number], string | null>
// A link in a sighting's chain: the source, the words of it this sighting quotes, and pictures of the source
// itself, such as a screenshot of the message, when it has any.
export type Via = Citation & { quote: string | null; pictures?: ViaPicture[] }
// An older work a sighting quotes, re-sets as a later edition, or derives from.
// The citation fields preserve what the text itself named; `sighting` names the identified witness (in any record).
// `draft` (1-based) names a sibling sighting within the same `createEntry` batch and is rewritten on insert.
export type Cite = Citation & { kind: CiteKind; sighting: number | null; draft?: number | null; quote: string | null; note: string | null }
export type CiteTarget = { id: number; entry_id: number; title: string | null; place: string; author: string | null; report_date: string | null; original_date: string | null; thumb_key: string | null; removed?: boolean }
export type ResolvedCite = Cite & { source_id: number | null; target: CiteTarget | null; status: 'witness' | 'unseen' | 'removed' }
export type InboundCite = { position: number; kind: CiteKind; sighting_id: number; entry_id: number; title: string | null; place: string; author: string | null; report_date: string | null; original_date: string | null; thumb_key: string | null; quote: string | null; note: string | null }
export type CiteError = 'citeNote' | 'citeSelf' | 'citeMissing' | 'citeCycle'
export type SightingFields = { place: string; url: string | null; title: string | null; author: string | null; publisher: string | null; report_date: string | null; container: string | null; source_kind: string | null; publication_kind: string | null; volume: string | null; number: string | null; vias: Via[]; cites?: Cite[]; original_date: string | null; page: string | null; contexts: string | null; style: string | null; types: string | null; note: string | null; quotes: string | null; closeness: string | null; location?: string | null; lat?: number | null; lng?: number | null; reaction_by?: string | null; reaction_where?: string | null }
export type StoredImage = { image_key: string; image_type: string; image_w: number; image_h: number; thumb_key: string; box: string | null }  // `box` is a JSON array of [x, y, width, height], or null
export type ViaPicture = Omit<StoredImage, 'box'>
export type YearKind = 'report' | 'original'
export type Entry = Omit<EntryFields, 'claims' | 'glyph'> & { glyph: string | null; status: Status | null; status_of: string | null; id: number; rev: number; ids: string | null; layout: string | null; cover_key: string | null; cover_place: string | null; sightings: number; types: string | null; first_year: string | null; first_year_kind: YearKind | null; marks: string | null; check_id: number | null; import_id: number | null; reviewed_at: string | null; reviewed_by: string | null; review_rev: number; postponed_at: string | null; postponed_by: string | null; postponed_reason: string | null; postponed_note: string | null; merged_into: number | null; hidden_at: string | null; removed_by: string | null; created_by: string; created_at: string; updated_at: string }
export type Sighting = Omit<SightingFields, 'vias' | 'cites'> & { id: number; entry_id: number; first_entry: number; rev: number; source_id: number | null; vias: (Via & { id: number })[]; cites: ResolvedCite[]; cited_by: InboundCite[]; media: StoredImage[]; hidden_at: string | null; removed_by: string | null; created_by: string; created_at: string; updated_at: string; by_id?: string; by_name?: string; by_agent?: string | null; by_model?: string | null }

// What an entry has one of. What it has several of is in `claims`.
export const ENTRY_FIELDS = ['description', 'radical', 'strokes', 'glyph'] as const
// The fields a record may take from a duplicate when it has none of its own.
const FILLED_FIELDS = ['description', 'radical', 'strokes', 'glyph'] as const
// A sighting's citation is its source; the other fields are the sighting's own. Its `vias` are the sources
// it passed through, from the one nearest the cited work to the one the contributor saw: a post that shows
// a page of the cited work, say. `container` is what the source appeared in: the journal of an article, the
// site of a page, the group of a chat message. A message has an author, a date and a container, and no title.
// `source_kind` marks a personal communication, which has no container to look it up in. `publication_kind`
// is the kind of publication and, with a periodical's volume and number, is part of the citation itself.
export const CITATION_FIELDS = ['url', 'title', 'author', 'publisher', 'report_date', 'container', 'source_kind', 'publication_kind', 'volume', 'number'] as const
const CITATION_DETAILS = ['source_kind', 'publication_kind', 'volume', 'number'] as const
const blankCitation = (citation: Citation) => CITATION_FIELDS.every(field => (CITATION_DETAILS as readonly string[]).includes(field) || citation[field] == null)
// The form sends each via as one value of each of these, repeated once per via and aligned by position.
export const VIA_INPUTS = ['via_url', 'via_title', 'via_author', 'via_publisher', 'via_report_date', 'via_container', 'via_source_kind', 'via_quote', 'via_publication_kind', 'via_volume', 'via_number'] as const
// The form sends each cited older work as one value of each of these, aligned by position.
export const CITE_INPUTS = ['cite_kind', 'cite_sighting', 'cite_url', 'cite_title', 'cite_author', 'cite_publisher', 'cite_report_date', 'cite_container', 'cite_source_kind', 'cite_quote', 'cite_note', 'cite_publication_kind', 'cite_volume', 'cite_number'] as const
export const OCCURRENCE_FIELDS = ['place', 'original_date', 'page', 'contexts', 'style', 'types', 'note', 'quotes', 'closeness', 'location', 'lat', 'lng', 'reaction_by', 'reaction_where'] as const
export const SIGHTING_FIELDS = ['place', 'url', 'title', 'author', 'publisher', 'report_date', 'container', 'source_kind', 'publication_kind', 'volume', 'number', 'original_date', 'page', 'contexts', 'style', 'types', 'note', 'quotes', 'closeness', 'location', 'lat', 'lng', 'reaction_by', 'reaction_where'] as const
export const IMAGE_FIELDS = ['image_key', 'image_type', 'image_w', 'image_h', 'thumb_key', 'box'] as const

export const VIA_IMAGE_FIELDS = ['image_key', 'image_type', 'image_w', 'image_h', 'thumb_key'] as const

const clean = (raw: unknown, max: number) => {
  const value = String(raw ?? '').normalize('NFC').trim()
  return value ? value.slice(0, max) : null
}
const cleanLink = (raw: unknown) => {
  const value = clean(raw, 1000)
  return value && /^https?:\/\//i.test(value) ? cleanSourceUrl(value) : null
}
const text = (form: FormData, name: string, max: number) => clean(form.get(name), max)
// A link kept only when it is a web address, with its tracking parameters dropped.
const link = (form: FormData, name: string) => cleanLink(form.get(name))

const citationKey = (citation: Citation) => JSON.stringify(CITATION_FIELDS.map(field => citation[field]))
// The vias of a chain: rows with no field and no picture are dropped, a row that repeats an earlier one is dropped, and
// at most VIAS_MAX are kept. The quote stays with the link that carries it, and two links to one source
// that quote different words are two links: two messages one person sent to a group on one day. The pictures
// of a repeated row join the row it repeats; the form has counted them against the chain's allowance already.
export const tidyVias = (vias: readonly Via[]): Via[] => {
  const kept = new Map<string, Via>()
  for (const [index, via] of vias.entries()) {
    // A row with pictures alone is refused and shown again; `sourceOf` never saves it.
    if (blankCitation(via) && !via.pictures?.length) continue
    const key = blankCitation(via) ? String(index) : viaKey(via), first = kept.get(key)
    const pictures = [...new Map([...first?.pictures ?? [], ...via.pictures ?? []].map(picture => [picture.image_key, picture])).values()]
    const { pictures: _, ...row } = first ?? via
    kept.set(key, pictures.length ? { ...row, pictures } : row)
  }
  return [...kept.values()].slice(0, VIAS_MAX)
}
export const viaKey = (via: Via) => citationKey(via) + '\u0000' + (via.quote ?? '')
// The chain of an edit that names no pictures, a restore or an agent's: the text is the one given, and the pictures
// stay as they are: no picture comes back and none is lost. A
// picture the sighting still holds goes where the version had it, so undoing a change to a link's words brings its
// pictures back to it; a link with the same words keeps its own; any other link with pictures left stays in the chain
// with them, after the links of the version. A link whose words `stated` names (by `viaKey`) gets exactly the
// pictures listed there, and the pictures it held and left out are let go. When `stated` names any link it
// declares the chain's pictures: the links of `vias` keep their own by their words, and the pictures of a link
// that `vias` no longer names go with it.
export function heldPictures(vias: readonly Via[], current: readonly Via[], stated: ReadonlyMap<string, readonly ViaPicture[]> = new Map()): Via[] {
  const live = new Map(current.flatMap(via => via.pictures ?? []).map(picture => [picture.image_key, picture]))
  const placed = new Set<string>([...stated.values()].flatMap(pictures => pictures.map(picture => picture.image_key)))
  for (const via of current) if (stated.has(viaKey(via))) for (const picture of via.pictures ?? []) placed.add(picture.image_key)
  const place = (keys: readonly string[]) => keys.flatMap(key => { const picture = live.get(key); if (!picture || placed.has(key)) return []; placed.add(key); return [picture] })
  const was = vias.map(via => stated.has(viaKey(via)) ? [] : place((via.pictures ?? []).map(picture => picture.image_key)))
  const same = new Map(current.map(via => [viaKey(via), via]))
  const text = vias.map((via, index) => {
    const own = stated.get(viaKey(via))
    const pictures = own ? [...own] : [...was[index], ...place((same.get(viaKey(via))?.pictures ?? []).map(picture => picture.image_key))]
    return { ...via, pictures: pictures.length ? pictures : undefined }
  })
  const kept = stated.size ? [] : current.flatMap(via => {
    const pictures = place((via.pictures ?? []).map(picture => picture.image_key))
    return pictures.length ? [{ ...snapshotOf(via, CITATION_FIELDS), quote: via.quote, pictures } as Via] : []
  })
  // Past the most links a chain holds, a link with pictures stays and the last one without gives way.
  for (let over = text.length + kept.length - VIAS_MAX; over > 0; over--) {
    const at = text.findLastIndex(via => !via.pictures)
    if (at < 0) break
    text.splice(at, 1)
  }
  return [...text, ...kept]
}
// Whether a sighting names a web address, as its source or in its chain, or pictures a source it was found in.
export const citesEvidence = (fields: Pick<SightingFields, 'url' | 'vias'>) => Boolean(fields.url) || fields.vias.some(via => via.url || via.pictures?.length)
/** Whether a sighting cites a page of this site, which is no evidence, that `held`, the one it replaces, did not. */
export const citesThisSite = (fields: Pick<SightingFields, 'url' | 'vias' | 'cites'>, held?: Pick<SightingFields, 'url' | 'vias' | 'cites'>) => {
  const known = held ? [held, ...held.vias, ...(held.cites ?? [])].map(({ url }) => url) : []
  return [fields, ...fields.vias, ...(fields.cites ?? [])].some(({ url }) => url && isOwnLink(url) && !known.includes(url))
}
// A public place someone else can find: a link, a titled or named publication, or a photographed place on the map.
const isPlaceLink = (url: string | null) => Boolean(url && !isCompositionLink(url) && !isOwnLink(url))
const isPublic = (cited: Pick<SightingFields, 'url' | 'title' | 'author' | 'publisher' | 'container' | 'source_kind'>) =>
  cited.source_kind !== 'personal' && (isPlaceLink(cited.url) || Boolean((cited.title || cited.container) && (cited.author || cited.publisher || (cited.title && cited.container))))

// Whether a sighting of a new record says where the character was published: a link, a named publication, or a
// picture of a source it was found in. A private message, a composition tool and a claim without a place are not.
const namesSource = (fields: SightingFields) =>
  [fields, ...fields.vias].some(cited => isPlaceLink(cited.url) || isPublic(cited)) || fields.vias.some(via => via.pictures?.length)

/** Whether a sighting shows a self-made character published in a public place and taken up by somebody else. */
export function provesSelfMade(fields: SightingFields, pictured = false) {
  const where = fields.reaction_where?.trim()
  if (!fields.reaction_by || !where || (/^https?:\/\//i.test(where) && !isPlaceLink(where))) return false
  return [fields, ...fields.vias].some(isPublic) || (pictured && fields.source_kind !== 'personal' && Boolean(fields.location || fields.lat != null))
}
export const isSelfMade = (claims: readonly Claim[]) => claims.some(claim => claim.kind === 'tag' && claim.value === SELF_MADE_TAG)

type EvidenceError = 'compositionLink' | 'ownLink' | 'selfMade'
/** Why the evidence of a new record does not carry it, or null. `pictured` says whether each sighting has a picture,
 * and `own` whether one is its own rather than of a source it was found in.
 * A record tagged as self-made says of one sighting where the character was published and who took it up. */
export function evidenceError(sightings: readonly SightingFields[], pictured: readonly boolean[], claims: readonly Claim[], own = pictured): { error: EvidenceError; sighting: number } | null {
  const here = sightings.findIndex(fields => citesThisSite(fields))
  if (here >= 0) return { error: 'ownLink', sighting: here + 1 }
  if (!sightings.some((fields, index) => pictured[index] || namesSource(fields))) return { error: 'compositionLink', sighting: 1 }
  if (!isSelfMade(claims) || sightings.some((fields, index) => provesSelfMade(fields, own[index]))) return null
  const begun = sightings.findIndex(fields => fields.reaction_by || fields.reaction_where)
  return { error: 'selfMade', sighting: Math.max(begun, 0) + 1 }
}

type Shown = SightingFields & { id: number; hidden_at: string | null; media: readonly unknown[] }
/** Why one sighting of a record in use may not be saved as given, or null. `replaces` is the one being edited, and
 * `made` whether the form says the character is self-made. A self-made record keeps the evidence that shows it. */
export function sightingError(fields: SightingFields, pictured: boolean, record: { claims: readonly Claim[]; sightings: readonly Shown[] }, replaces?: Shown, made = false): 'ownLink' | 'selfMade' | null {
  if (citesThisSite(fields, replaces)) return 'ownLink'
  if (provesSelfMade(fields, pictured)) return null
  if (made && !record.sightings.some(other => other.id !== replaces?.id && !other.hidden_at && provesSelfMade(other, other.media.length > 0))) return 'selfMade'
  if (!replaces || !isSelfMade(record.claims) || !provesSelfMade(replaces, replaces.media.length > 0)) return null
  return record.sightings.some(other => other.id !== replaces.id && !other.hidden_at && provesSelfMade(other, other.media.length > 0)) ? null : 'selfMade'
}
const showsSelfMade = (sightings: readonly Shown[]) => sightings.some(sighting => !sighting.hidden_at && provesSelfMade(sighting, sighting.media.length > 0))
/** Whether a change takes from a self-made record the last evidence that shows it. */
const losesProof = (claims: readonly Claim[], before: readonly Shown[], after: readonly Shown[]) => isSelfMade(claims) && showsSelfMade(before) && !showsSelfMade(after)
/** Whether an edit tags a record as self-made without evidence that shows it. */
export const tagsUnproven = (before: readonly Claim[], after: readonly Claim[], sightings: readonly Shown[]) =>
  isSelfMade(after) && !isSelfMade(before) && !showsSelfMade(sightings)

// The rows of vias a form sends, in the order of the page.
export function viaRows(form: FormData): Via[] {
  const columns = VIA_INPUTS.map(name => form.getAll(name))
  const rows = Math.max(...columns.map(column => column.length))
  return Array.from({ length: rows }, (_, index) => {
    const url = cleanLink(columns[0][index])
    const container = clean(columns[5][index], 300)
    const source_kind = sourceKind(clean(columns[6][index], 20))
    const volume = clean(columns[9][index], 80), number = clean(columns[10][index], 80)
    const publication_kind = publicationKind(clean(columns[8][index], 20))
      ?? (source_kind === 'personal' ? null : volume || number ? 'journal' : url && !container ? 'website' : null)
    return {
      url,
      title: clean(columns[1][index], 300),
      author: clean(columns[2][index], 300),
      publisher: clean(columns[3][index], 300),
      report_date: dateText(columns[4][index]),
      container,
      source_kind,
      publication_kind,
      volume,
      number,
      quote: clean(columns[7][index], 5000),
    }
  })
}
/** Whether each row of vias a form sends names a source. */
export const namedVias = (form: FormData) => viaRows(form).map(via => !blankCitation(via))
const parseDraftRef = (raw: unknown): number | null => {
  const match = /^@([1-9]\d{0,4})$/.exec(String(raw ?? '').trim())
  if (!match) return null
  const place = Number(match[1])
  return Number.isSafeInteger(place) && place > 0 ? place : null
}
export const citeKey = (cite: Cite) => `${cite.kind}\u0000${cite.sighting ?? ''}\u0000${cite.draft ?? ''}\u0000${citationKey(cite)}\u0000${cite.quote ?? ''}\u0000${cite.note ?? ''}`
// Older works a sighting quotes, re-sets, or derives from: blank rows drop, duplicates dedupe, capped at CITES_MAX.
export function tidyCites(cites: readonly Cite[] = []): Cite[] {
  const kept = new Map<string, Cite>()
  for (const raw of cites) {
    const kind: CiteKind = isCiteKind(raw.kind) ? raw.kind : 'quotes'
    const sighting = raw.sighting && Number.isSafeInteger(raw.sighting) && raw.sighting > 0 ? raw.sighting : null
    const draft = raw.draft && Number.isSafeInteger(raw.draft) && raw.draft > 0 ? raw.draft : null
    const blank = blankCitation(raw)
    if (blank && sighting === null && draft === null) continue
    const cleanCite: Cite = {
      kind,
      sighting,
      ...(draft !== null ? { draft } : {}),
      url: blank ? null : raw.url,
      title: blank ? null : raw.title,
      author: blank ? null : raw.author,
      publisher: blank ? null : raw.publisher,
      report_date: blank ? null : raw.report_date,
      container: blank ? null : raw.container,
      source_kind: blank ? null : raw.source_kind,
      publication_kind: blank ? null : (raw.publication_kind ?? null),
      volume: blank ? null : (raw.volume ?? null),
      number: blank ? null : (raw.number ?? null),
      quote: kind === 'edition' ? null : (raw.quote ?? null),
      note: raw.note ?? null,
    }
    const key = citeKey(cleanCite)
    if (!kept.has(key)) kept.set(key, cleanCite)
  }
  return [...kept.values()].slice(0, CITES_MAX)
}
export function citeRows(form: FormData): Cite[] {
  const columns = CITE_INPUTS.map(name => form.getAll(name))
  const rows = Math.max(...columns.map(column => column.length))
  return Array.from({ length: rows }, (_, index) => {
    const rawKind = clean(form.get(`cite_kind_${index}`) ?? columns[0][index], 20)
    const kind: CiteKind = isCiteKind(rawKind) ? rawKind : 'quotes'
    const draft = parseDraftRef(columns[1][index])
    const url = cleanLink(columns[2][index])
    const container = clean(columns[7][index], 300)
    const source_kind = sourceKind(clean(columns[8][index], 20))
    const volume = clean(columns[12][index], 80), number = clean(columns[13][index], 80)
    const publication_kind = publicationKind(clean(columns[11][index], 20))
      ?? (source_kind === 'personal' ? null : volume || number ? 'journal' : url && !container ? 'website' : null)
    const row: Cite = {
      kind,
      sighting: draft === null ? parseSightingRef(columns[1][index]) : null,
      ...(draft !== null ? { draft } : {}),
      url,
      title: clean(columns[3][index], 300),
      author: clean(columns[4][index], 300),
      publisher: clean(columns[5][index], 300),
      report_date: dateText(columns[6][index]),
      container,
      source_kind,
      publication_kind,
      volume,
      number,
      quote: kind === 'edition' ? null : clean(columns[9][index], 5000),
      note: clean(columns[10][index], 5000),
    }
    if (blankCitation(row)) {
      row.source_kind = null
      row.publication_kind = null
      row.volume = null
      row.number = null
    }
    return row
  })
}
/** Pure validation of cites before touching the database. */
export function citeInputError(cites: readonly Cite[] = [], selfId?: number | null): 'citeNote' | 'citeSelf' | null {
  for (const cite of tidyCites(cites)) {
    if (cite.kind === 'derived' && !cite.note?.trim()) return 'citeNote'
    if (selfId != null && cite.sighting === selfId) return 'citeSelf'
  }
  return null
}
/** Validates intra-batch 1-based `draft` sibling cite references and rejects self-links, out-of-range places, and cycles. */
export function validateBatchCites(drafts: readonly { cites?: readonly Cite[] }[]): { error: CiteError; sighting: number } | null {
  const adjacency = new Map<number, number[]>()
  for (const [index, draft] of drafts.entries()) {
    const place = index + 1
    const cleanList = tidyCites(draft.cites ?? [])
    const syncError = citeInputError(cleanList)
    if (syncError) return { error: syncError, sighting: place }
    const targets: number[] = []
    for (const cite of cleanList) {
      if (cite.draft == null) continue
      if (cite.sighting !== null) return { error: 'citeMissing', sighting: place }
      if (!Number.isSafeInteger(cite.draft) || cite.draft < 1 || cite.draft > drafts.length) return { error: 'citeMissing', sighting: place }
      if (cite.draft === place) return { error: 'citeSelf', sighting: place }
      targets.push(cite.draft)
    }
    adjacency.set(place, targets)
  }
  const state = new Map<number, 1 | 2>()
  const hasCycle = (node: number): boolean => {
    state.set(node, 1)
    for (const next of adjacency.get(node) ?? []) {
      const s = state.get(next)
      if (s === 1) return true
      if (s === undefined && hasCycle(next)) return true
    }
    state.set(node, 2)
    return false
  }
  for (const place of adjacency.keys()) {
    if (state.get(place) === undefined && hasCycle(place)) return { error: 'citeCycle', sighting: place }
  }
  return null
}
/** Checks target visibility and cycles (up to 16 hops) for new `cited_id` links. `kept` are ids already held on this sighting. */
export async function validateCiteTargets(db: D1Database, cites: readonly Cite[] = [], selfId?: number | null, kept: ReadonlySet<number> = new Set(), allowDrafts = false): Promise<CiteError | null> {
  const cleanList = tidyCites(cites)
  const syncError = citeInputError(cleanList, selfId)
  if (syncError) return syncError
  if (!allowDrafts && cleanList.some(cite => cite.draft != null)) return 'citeMissing'
  if (cleanList.some(cite => cite.draft != null && cite.sighting !== null)) return 'citeMissing'
  const targetIds = [...new Set(cleanList.map(cite => cite.sighting).filter((id): id is number => id !== null && !kept.has(id)))]
  if (!targetIds.length) return null
  const placeholders = targetIds.map(() => '?').join(', ')
  const { results: visible } = await db.prepare(`SELECT s.id FROM sightings s JOIN entries e ON e.id = s.entry_id WHERE s.id IN (${placeholders}) AND s.hidden_at IS NULL AND e.hidden_at IS NULL AND e.merged_into IS NULL`).bind(...targetIds).all<{ id: number }>()
  if (visible.length !== targetIds.length) return 'citeMissing'
  if (selfId != null) {
    const cycle = await db.prepare(`WITH RECURSIVE reach(id, depth) AS (
      SELECT cited_id, 1 FROM sighting_cites WHERE sighting_id IN (${placeholders}) AND cited_id IS NOT NULL
      UNION
      SELECT sc.cited_id, r.depth + 1 FROM reach r JOIN sighting_cites sc ON sc.sighting_id = r.id WHERE sc.cited_id IS NOT NULL AND r.depth < 16
    ) SELECT 1 FROM reach WHERE id = ? LIMIT 1`).bind(...targetIds, selfId).first()
    if (cycle) return 'citeCycle'
  }
  return null
}
const oneOf = (value: string | null, allowed: readonly string[]) => (value && allowed.includes(value) ? value : null)
const now = () => new Date().toISOString()

export type EntryFieldError = ClaimError | 'strokes'

function parseStrokes(form: FormData, base?: number | null): { value: number | null; error: 'strokes' | null } {
  if (!form.has('strokes')) return { value: base ?? null, error: null }
  const raw = form.get('strokes')
  if (typeof raw !== 'string') return { value: base ?? null, error: 'strokes' }
  const trimmed = raw.trim()
  if (!trimmed) return { value: null, error: null }
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) return { value: base ?? null, error: 'strokes' }
  const parsed = Number(trimmed)
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > STROKES_MAX) return { value: base ?? null, error: 'strokes' }
  return { value: parsed === 0 ? 0 : parsed, error: null }
}

export function readEntryFields(form: FormData, tags: readonly Pick<Tag, 'name' | 'label'>[], base?: Partial<EntryFields>): { fields: EntryFields; error: EntryFieldError | null } {
  const strokes = parseStrokes(form, base?.strokes)
  const field = (name: 'description' | 'radical', max: number) => form.has(name) ? text(form, name, max) : base?.[name] ?? null
  const read = readClaims(form, tags, base?.claims)
  return {
    error: strokes.error ?? read.error,
    fields: {
      description: field('description', 20000),
      radical: field('radical', 20),
      strokes: strokes.value,
      glyph: form.has('glyph') ? cleanHandGlyph(form.get('glyph')) : cleanHandGlyph(base?.glyph),
      claims: read.claims,
    },
  }
}

export function readCitationFields(form: FormData): Citation {
  const safeUrl = link(form, 'url')
  const source_kind = sourceKind(text(form, 'source_kind', 20))
  const volume = text(form, 'volume', 80), number = text(form, 'number', 80)
  const container = text(form, 'container', 300)
  const publication_kind = publicationKind(text(form, 'publication_kind', 20))
    ?? (source_kind === 'personal' ? null : volume || number ? 'journal' : safeUrl && !container ? 'website' : null)
  const citation: Citation = {
    url: safeUrl,
    title: text(form, 'title', 300),
    author: text(form, 'author', 300),
    publisher: text(form, 'publisher', 300),
    report_date: dateText(form.get('report_date')),
    container,
    source_kind,
    publication_kind,
    volume,
    number,
  }
  if (blankCitation(citation)) {
    citation.source_kind = null
    citation.publication_kind = null
    citation.volume = null
    citation.number = null
  }
  return citation
}

export function readSightingFields(form: FormData, viaPictures: readonly ViaPicture[][] = []): SightingFields {
  const safeUrl = link(form, 'url')
  const locators = form.getAll('quote_locator')
  const texts = form.getAll('quote_text')
  if (texts.length > QUOTATIONS_MAX || locators.length > QUOTATIONS_MAX) error(400, 'Too many quotations')
  const quotes = texts.flatMap((value, i) => {
    const text = clean(value, 5000)?.replace(/[\uD800-\uDBFF]$/, '')
    return text ? [{ text, locator: clean(locators[i], 300) }] : []
  })
  const chosen = (name: string) => new Set(form.getAll(name).map(String))
  const source_kind = sourceKind(text(form, 'source_kind', 20))
  const volume = text(form, 'volume', 80), number = text(form, 'number', 80)
  const container = text(form, 'container', 300)
  // A volume or number names a periodical; a link with no container is a web source. A personal
  // communication stays outside the published kinds.
  const publication_kind = publicationKind(text(form, 'publication_kind', 20))
    ?? (source_kind === 'personal' ? null : volume || number ? 'journal' : safeUrl && !container ? 'website' : null)
  const fields: SightingFields = {
    // A link alone answers where it was found.
    place: text(form, 'place', 500) ?? safeUrl ?? '',
    url: safeUrl,
    title: text(form, 'title', 300),
    author: text(form, 'author', 300),
    publisher: text(form, 'publisher', 300),
    report_date: dateText(form.get('report_date')),
    container,
    source_kind,
    publication_kind,
    volume,
    number,
    vias: tidyVias(viaRows(form).map((via, index) => ({ ...via, pictures: viaPictures[index] }))),
    cites: tidyCites(citeRows(form)),
    original_date: dateText(form.get('original_date')),
    page: text(form, 'page', 80),
    contexts: storeChosen(CONTEXTS, chosen('contexts')),
    style: oneOf(text(form, 'style', 20), STYLES),
    types: storeChosen(SIGHTING_TYPES, chosen('types')),
    note: text(form, 'note', 5000),
    quotes: quotes.length ? JSON.stringify(quotes) : null,
    closeness: closenessOf(text(form, 'closeness', 20)),
    location: cleanLocation(form.get('location')),
    ...cleanCoordinates(form.get('lat'), form.get('lng')),
    reaction_by: text(form, 'reaction_by', 300),
    reaction_where: text(form, 'reaction_where', 500),
  }
  if (blankCitation(fields)) {
    fields.source_kind = null
    fields.publication_kind = null
    fields.volume = null
    fields.number = null
  }
  return fields
}

// The marks of one picture as the form sends them, a JSON array of [x, y, width, height]. Each is kept inside the image.
export function readBoxes(raw: unknown, width: number, height: number) {
  try {
    const boxes = JSON.parse(String(raw))
    if (!Array.isArray(boxes) || !boxes.length || boxes.length > BOXES_MAX) return null
    const kept: number[][] = []
    for (const box of boxes) {
      if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite)) return null
      const x = Math.max(0, Math.round(box[0])), y = Math.max(0, Math.round(box[1]))
      const w = Math.min(width - x, Math.round(box[2])), h = Math.min(height - y, Math.round(box[3]))
      if (w < 4 || h < 4) return null
      kept.push([x, y, w, h])
    }
    return JSON.stringify(kept)
  } catch { return null }
}

// ---------- The tags a record holds ----------

const WORD = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Hangul}\p{N}]+|[^\s\p{P}\p{S}\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Hangul}\p{N}]|[⿰-⿿]|[\u31C0-\u31E5]/gu
export const SEARCH_TERMS_MAX = 5
export const SEARCH_LENGTH_MAX = 200

// Letters are words and every other character is a term of its own, which finds a part inside a description
// sequence and needs no word breaking for CJK text. A stroke (㇇) is a symbol to Unicode and a part here.
export function terms(value: string) {
  // A radical code point is a symbol to Unicode and a part here: it is read as the ideograph it stands for.
  return ([...value.normalize('NFKC').toLowerCase()].map(radicalEquivalent).join('').match(WORD) ?? []).filter(term => !/^[⿰-⿿]$/.test(term))
}

/** The marked works a record is in, in the order of the list. */
const marksHeld = (claims: readonly Claim[]) => { const held = registeredIn(encodingsOf(claims)); return MARKED.map(registry => registry.id).filter(id => held.has(id)) }
/** The marked works a stored summary names. */
export function parseMarks(raw: string | null | undefined): string[] {
  try {
    const value: unknown = JSON.parse(raw || '[]')
    return Array.isArray(value) ? MARKED.map(registry => registry.id).filter(id => value.includes(id)) : []
  } catch { return [] }
}

// A record's tag rows (`t:`) are written by `tagRows` from the tags and implications as its batch finds
// them, and are left out here.
export function facetTags(entry: Pick<Entry, 'status' | 'ids' | 'cover_key' | 'radical' | 'first_year'> & Partial<Pick<Entry, 'import_id' | 'reviewed_at'>>, hasSource: boolean, claims: readonly Claim[] = [], provenance: { hasUnseenCite?: boolean; allDerived?: boolean } = {}) {
  const filters = entry.status ? [`f:${entry.status}`] : []
  if (!entry.cover_key) filters.push('n:image')
  if (!entry.ids) filters.push('n:ids')
  if (!hasSource) filters.push('n:source')
  if (entry.import_id != null && !entry.reviewed_at) filters.push('n:review')
  if (provenance.hasUnseenCite) filters.push('n:unseen')
  if (provenance.allDerived) filters.push('n:derived')
  const own = new Set<string>()
  for (const claim of claims) {
    if (claim.kind === 'collection') own.add(`c:${claim.value}`)
    if (claim.kind === 'creator') own.add(`m:${creatorKey(claim.value)}`)
    if (claim.kind === 'ivd') own.add(`${claim.value === 'none' ? 'x' : 'r'}:${IVD}`)
  }
  // A record is counted in or out of every marked work, so a list of either is one range.
  const held = marksHeld(claims)
  const marks = MARKED.map(registry => `${held.includes(registry.id) ? 'r' : 'x'}:${registry.id}`)
  // A record is listed under its radical's path and under every path above it, so a radical lists its
  // branches too. The path its stated radical names is kept apart (`b!`), since stating a radical makes it stand.
  const filing = fileRecord(entry.ids, entry.radical)
  const filed = [...pathsOf(filing?.path ?? []).map(path => `b:${path}`), ...(filing?.stated ? [`b!${filing.stated}`] : [])]
  // A record with a year is listed under its decade.
  const decade = entry.first_year === null ? [] : [`y:${decadeOf(Number(entry.first_year))}`]
  // Status records with encoded Unicode targets are listed under their Unicode block(s) for distribution charts and filtering.
  const blocks = statusUnicodeBlocks(entry.status, claims).map(block => `u:${entry.status}:${block}`)
  // A record with no status that is an active WS2024 candidate is listed under the planned Extension K.
  if (plannedForExtK(entry.status, claims)) blocks.push(EXT_K_TAG)
  // Component sub-scripts are indexed under `cs:<script>` apart from the record's own `t:<script>` tag.
  const partScripts = partScriptsOf(entry.ids, compositionOf(claims)).map(script => `cs:${script}`)
  return ['all', ...filters, ...own, ...marks, ...filed, ...decade, ...blocks, ...partScripts]
}

export type FtsDocument = {
  description: string
  claims: string
  sources: string
  mentions: string
  comments: string
}

const FTS_CLAIM_KINDS = ['ids', 'reading', 'meaning', 'encoding', 'document', 'relation', 'ivd', 'collection', 'tag', 'creator'] as const
const FTS_SOURCE_FIELDS = ['title', 'author', 'publisher', 'container', 'url', 'report_date', 'volume', 'number'] as const

/** Build the five full-text columns of a record from its description, claims, visible sightings and visible comments. */
export function ftsDocument(
  entry: Pick<Entry, 'description'>,
  claims: readonly Claim[],
  sightings: readonly SightingFields[],
  comments: readonly string[] = [],
): FtsDocument {
  const claimParts: unknown[] = []
  for (const claim of claims) {
    if (!(FTS_CLAIM_KINDS as readonly string[]).includes(claim.kind)) continue
    claimParts.push(claim.value)
    if (claim.kind === 'document') {
      claimParts.push(claim.value.replace(/\s+/g, ''), claim.data?.page, claim.data?.url)
    } else if (claim.kind === 'encoding') {
      claimParts.push(claim.data?.charset)
      if (claim.data?.charset === 'unicode') claimParts.push(encodedCharacter(claim.value))
    } else if (claim.kind === 'reading') {
      claimParts.push(claim.data?.doculect)
    } else if (claim.kind === 'relation') {
      claimParts.push(claim.data?.difference, claim.data?.evidence)
    }
  }
  const sourceParts: unknown[] = []
  const mentionParts: unknown[] = []
  for (const sighting of sightings) {
    for (const field of FTS_SOURCE_FIELDS) sourceParts.push(sighting[field])
    sourceParts.push(sighting.original_date, sighting.page)
    mentionParts.push(sighting.place, sighting.location, sighting.note)
    for (const quote of quotations(sighting.quotes)) mentionParts.push(quote.text, quote.locator)
    for (const via of sighting.vias) {
      for (const field of FTS_SOURCE_FIELDS) sourceParts.push(via[field])
      mentionParts.push(via.quote)
    }
    for (const cite of sighting.cites ?? []) {
      for (const field of FTS_SOURCE_FIELDS) sourceParts.push(cite[field])
      mentionParts.push(cite.quote, cite.note)
    }
  }
  return {
    description: ftsIndexText(entry.description),
    claims: ftsIndexText(...claimParts),
    sources: ftsIndexText(...sourceParts),
    mentions: ftsIndexText(...mentionParts),
    comments: ftsIndexText(...comments),
  }
}

function sameFts(a: FtsDocument | null | undefined, b: FtsDocument | null) {
  if (!a && !b) return true
  if (!a || !b) return false
  return a.description === b.description && a.claims === b.claims && a.sources === b.sources && a.mentions === b.mentions && a.comments === b.comments
}

function ftsRows(db: D1Database, id: number, doc: FtsDocument | null, existing?: FtsDocument | null) {
  if (existing !== undefined && sameFts(existing, doc)) return []
  const remove = db.prepare('DELETE FROM entry_fts WHERE rowid = ?').bind(id)
  if (!doc) return [remove]
  const insert = db.prepare('INSERT INTO entry_fts(rowid, description, claims, sources, mentions, comments) VALUES(?, ?, ?, ?, ?, ?)').bind(id, doc.description, doc.claims, doc.sources, doc.mentions, doc.comments)
  return existing === null ? [insert] : [remove, insert]
}

export { partsOf }
// A record is found by the parts, the structures, and the abstract structure (`p:s:`) of each description it states (`p:`), read by key like a word and kept the same way,
// and by the code of each encoded character it is linked to as a homograph or an uncertain match (`p:u:`).
function partTags(claims: readonly Claim[]) {
  return [...new Set([...claims.filter(claim => claim.kind === 'ids').flatMap(claim => [...partRowsOf(claim.value), ...abstractStructureRows(claim.value)]), ...linkedCodeRows(claims)])]
}

// The year a list is read by: a record's first year as a number, which keeps no leading zero.
const yearOf = (text: string | null) => text === null ? null : Number(text)

type Year = NonNullable<ReturnType<typeof datedYear>>
// Dates order by year, then by the last day each can mean: 5 April, 11 April, April, the year alone.
// scripts/reindex-dates.sql ranks by the same order.
const before = (a: Year, b: Year) => a.n < b.n || (a.n === b.n && compareDays(a.end, b.end) < 0)

type Dated = Pick<SightingFields, 'report_date' | 'original_date'> & { closeness?: string | null }
// A sighting's year: the work's own date unless the report's year is the earlier. A work is no later
// than its report, so the nearer last day of the two bounds it. A compilation or a memory is dated by
// its report alone, whatever older work it names.
function sightingYear(sighting: Dated, dates: DateBook) {
  const report = datedYear(sighting.report_date, dates), original = datesOriginal(sighting.closeness) ? datedYear(sighting.original_date, dates) : null
  const year = original && (!report || original.n <= report.n) ? { ...original, kind: 'original' as const } : report && { ...report, kind: 'report' as const }
  return year && original && report ? { ...year, end: compareDays(original.end, report.end) < 0 ? original.end : report.end } : year
}

// The earliest attestation among visible sightings, and the sighting that holds it: of those that share
// its date, the closest to the original, then the first added.
export function earliestSighting<T extends Dated & { id?: number; hidden_at?: string | null }>(sightings: T[], dates: DateBook = new Map()) {
  let found: (Year & { kind: YearKind; sighting: T }) | null = null
  for (const sighting of sightings) {
    if (sighting.hidden_at) continue
    const year = sightingYear(sighting, dates)
    if (year && (!found || before(year, found) || (!before(found, year) && closenessRank(sighting.closeness) < closenessRank(found.sighting.closeness)))) found = { ...year, sighting }
  }
  return found
}

/** A record's evidence in the order its page reads: closest to the original first, then by date with the
 * undated last, then as added. Rows keep their ids, so claims and exports that name them by id are unchanged. */
export function evidenceOrder<T extends Dated & { id: number }>(sightings: readonly T[], dates: DateBook) {
  const dated = sightings.map(sighting => ({ sighting, rank: closenessRank(sighting.closeness), year: sightingYear(sighting, dates) }))
  return dated.sort((a, b) => a.rank - b.rank || (a.year && b.year ? (before(a.year, b.year) ? -1 : before(b.year, a.year) ? 1 : 0) : a.year ? -1 : b.year ? 1 : 0) || a.sighting.id - b.sighting.id).map(item => item.sighting)
}

type SightingState = SightingFields & { media?: StoredImage[]; hidden_at?: string | null }

// What a tile shows of a record, read from its visible sightings: the cover, where it was seen, which
// source types it has and the earliest year among them. An older work reproduced in a recent post
// dates the sighting, not the post.
function summarize(sightings: SightingState[], dates: DateBook) {
  const visible = sightings.filter(sighting => !sighting.hidden_at)
  // The cover is from the closest sighting with a picture, the first added of equals.
  const closest = [...visible].sort((a, b) => closenessRank(a.closeness) - closenessRank(b.closeness))
  const cover = closest.find(sighting => sighting.media?.length)
  const types = new Set<SightingType>()
  for (const sighting of visible) for (const type of parseSightingTypes(sighting.types)) types.add(type)
  const year = earliestSighting(visible, dates)
  const added = visible.filter(sighting => !(sighting as { id?: number }).id)
  const held = (year?.sighting as { id?: number } | undefined)?.id
  // The sighting that holds the year: a stored one by its id, or one this write inserts, by how many of
  // the inserted ones follow it, counted back from the sightings sequence.
  const first: { id: number } | { after: number } | null = !year ? null : held ? { id: held } : { after: added.length - 1 - added.indexOf(year.sighting) }
  const chosen = SIGHTING_TYPES.filter(type => types.has(type))
  const visibleCites = visible.map(sighting => tidyCites(sighting.cites ?? []))
  return {
    visible,
    cover_key: cover?.media?.[0].thumb_key ?? null,
    cover_place: (cover ?? closest[0])?.place ?? null,
    types: chosen.length ? JSON.stringify(chosen) : null,
    first_year: year?.text ?? null,
    first_year_kind: year?.kind ?? null,
    first,
    hasSource: visible.some(referenceComplete),
    hasUnseenCite: visibleCites.some(cites => cites.some(cite => cite.sighting === null && cite.draft == null && !blankCitation(cite))),
    allDerived: visible.length > 0 && visibleCites.every(cites => cites.length > 0),
  }
}

const tagsOf = (entry: Entry, claims: readonly Claim[], summary: ReturnType<typeof summarize>) =>
  [...facetTags({ ...entry, status: statusOf(claims), ids: primaryIdsOf(claims), cover_key: summary.cover_key, first_year: summary.first_year }, summary.hasSource, claims, { hasUnseenCite: summary.hasUnseenCite, allDerived: summary.allDerived }), ...partTags(claims)]
const TAG_ROWS = "tag >= 't:' AND tag < 't;'"
/**
 * A record's tag rows, written again from its claims, from whether it is live and from the tag
 * implications, all as the batch that runs these statements finds them, so neither an implication moved
 * nor a claim written meanwhile leaves them behind. They go after the record's claims and summary in
 * the batch. `owner` is as for `owned`.
 */
function tagRows(db: D1Database, owner: number | string) {
  if (typeof owner === 'string') {
    const { sql, values } = owned(owner)
    return [
      db.prepare(`WITH RECURSIVE ${filedUnder(`= ${sql}`)} ${FILE_ROWS} WHERE e.merged_into IS NULL AND e.hidden_at IS NULL`).bind(...values, ...values),
      db.prepare(`INSERT INTO tag_counts(tag, n) SELECT tag, 1 FROM entry_tags WHERE entry_id = ${sql} AND ${TAG_ROWS} ON CONFLICT(tag) DO UPDATE SET n = n + 1`).bind(...values),
    ]
  }
  const wanted = `WITH RECURSIVE ${filedUnder('= ?1')}, wanted(tag) AS (SELECT 't:' || up.name FROM up CROSS JOIN entries e ON e.id = up.entry_id WHERE e.merged_into IS NULL AND e.hidden_at IS NULL)`
  return [
    db.prepare(`${wanted} UPDATE tag_counts SET n = n - 1 WHERE tag IN (SELECT tag FROM entry_tags WHERE entry_id = ?1 AND ${TAG_ROWS} AND tag NOT IN (SELECT tag FROM wanted))`).bind(owner),
    db.prepare(`${wanted} DELETE FROM entry_tags WHERE entry_id = ?1 AND ${TAG_ROWS} AND tag NOT IN (SELECT tag FROM wanted)`).bind(owner),
    db.prepare(`${wanted} INSERT INTO tag_counts(tag, n) SELECT tag, 1 FROM wanted WHERE NOT EXISTS (SELECT 1 FROM entry_tags cur WHERE cur.entry_id = ?1 AND cur.tag = wanted.tag) ON CONFLICT(tag) DO UPDATE SET n = n + 1`).bind(owner),
    db.prepare(`WITH RECURSIVE ${filedUnder('= ?1')} ${FILE_ROWS} WHERE e.merged_into IS NULL AND e.hidden_at IS NULL AND NOT EXISTS (SELECT 1 FROM entry_tags cur WHERE cur.entry_id = up.entry_id AND cur.tag = 't:' || up.name)`).bind(owner),
  ]
}
// Part rows are looked up by key and are no list of their own: they keep no count, year or tag count. Word rows (`w:`),
// which `entry_fts` replaces, are no longer written, and go when their record is next saved.
const facet = (tag: string) => !/^[wp]:/.test(tag)
/** The forms of a record, brought to `forms`; triggers keep the count of each. `owner` is as for `owned`. */
function formRows(db: D1Database, owner: number | string, forms: readonly string[]) {
  const { sql, values } = owned(owner)
  return [
    db.prepare(`DELETE FROM forms WHERE entry_id = ${sql} AND form NOT IN (SELECT value FROM json_each(?))`).bind(...values, JSON.stringify(forms)),
    db.prepare(`INSERT INTO forms(form, entry_id) SELECT value, ${sql} FROM json_each(?) WHERE NOT EXISTS (SELECT 1 FROM forms WHERE form = value AND entry_id = ${sql})`).bind(...values, JSON.stringify(forms), ...values),
  ]
}
const shapeCodesOf = (claims: readonly Claim[]) => resolveShapeCodeIndex(
  claims.filter(claim => claim.kind === 'ids').map(claim => claim.value),
  shapeCodeClaimsOf(claims),
)
function shapeCodeRows(db: D1Database, owner: number | string, rows: readonly DerivedShapeCode[]) {
  const { sql, values } = owned(owner)
  const payload = JSON.stringify(rows)
  return [
    db.prepare(`DELETE FROM entry_shape_codes WHERE entry_id = ${sql} AND NOT EXISTS (
      SELECT 1 FROM json_each(?) j
      WHERE json_extract(j.value, '$.method') = entry_shape_codes.method
        AND json_extract(j.value, '$.code') = entry_shape_codes.code
    )`).bind(...values, payload),
    ...(rows.length ? [db.prepare(`INSERT OR IGNORE INTO entry_shape_codes(entry_id, method, code)
      SELECT ${sql}, json_extract(value, '$.method'), json_extract(value, '$.code') FROM json_each(?)`).bind(...values, payload)] : []),
  ]
}
/** The composition part-role rows of a record, brought to `entry_part_roles`; triggers keep `part_function_counts` and `part_counts` in sync. */
function partRoleRows(db: D1Database, owner: number | string, rows: readonly PartRole[]) {
  const { sql, values } = owned(owner)
  const payload = JSON.stringify(rows)
  return [
    db.prepare(`DELETE FROM entry_part_roles WHERE entry_id = ${sql} AND NOT EXISTS (
      SELECT 1 FROM json_each(?) j
      WHERE json_extract(j.value, '$.part') = entry_part_roles.part
        AND json_extract(j.value, '$.role') = entry_part_roles.role
        AND json_extract(j.value, '$.func') = entry_part_roles.func
        AND COALESCE(json_extract(j.value, '$.script'), '') = entry_part_roles.script
    )`).bind(...values, payload),
    db.prepare(`INSERT OR IGNORE INTO entry_part_roles(part, entry_id, role, func, script)
      SELECT json_extract(j.value, '$.part'), ${sql}, json_extract(j.value, '$.role'), json_extract(j.value, '$.func'), COALESCE(json_extract(j.value, '$.script'), '')
      FROM json_each(?) j`).bind(...values, payload),
  ]
}
const SIGHTING_SEQ = "(SELECT seq FROM sqlite_sequence WHERE name = 'sightings')"
// A summary names the sighting that holds the record's year by its id (1), or, for one the same write
// inserts, by how many inserted sightings follow it (2).
const SUMMARY_SET = `ids = ?, layout = ?, cover_key = ?, cover_place = ?, sightings = ?, types = ?, first_year = ?, first_year_kind = ?, marks = ?, status = ?, status_of = ?, first_sighting = CASE ? WHEN 1 THEN ? WHEN 2 THEN ${SIGHTING_SEQ} - ? END`
const statusValues = (claims: readonly Claim[]) => { const decided = statusClaim(claims); return [decided?.status ?? null, decided?.of ?? null] }
const summaryValues = (claims: readonly Claim[], summary: ReturnType<typeof summarize>) => [primaryIdsOf(claims), layoutText(primaryLayoutOf(claims)) || null, summary.cover_key, summary.cover_place, summary.visible.length, summary.types, summary.first_year, summary.first_year_kind, marksHeld(claims).length ? JSON.stringify(marksHeld(claims)) : null, ...statusValues(claims), ...(!summary.first ? [0, 0, 0] : 'id' in summary.first ? [1, summary.first.id, 0] : [2, 0, summary.first.after])]

// Brings a record's tags, counts, full-text row and summary up to date. It answers the statements, to run with the
// write they belong to.
export async function reindex(db: D1Database, id: number, entry: Entry, claims: readonly Claim[], sightings: SightingState[], prepared?: DateBook, comments?: readonly string[]) {
  const dates = await readDates(db, sightingDates(sightings))
  for (const [text, reading] of prepared ?? []) dates.set(text, reading)
  const summary = summarize(sightings, dates)
  const live = !entry.merged_into && !entry.hidden_at
  const next = live ? tagsOf(entry, claims, summary) : []
  const [{ results }, commentRows, existingFts] = await Promise.all([
    db.prepare(`SELECT tag FROM entry_tags WHERE entry_id = ? AND NOT (${TAG_ROWS})`).bind(id).all<{ tag: string }>(),
    live && comments === undefined
      ? db.prepare('SELECT body FROM comments WHERE entry_id = ? AND hidden_at IS NULL ORDER BY id').bind(id).all<{ body: string }>()
      : Promise.resolve({ results: [] as { body: string }[] }),
    db.prepare('SELECT description, claims, sources, mentions, comments FROM entry_fts WHERE rowid = ?').bind(id).first<FtsDocument>(),
  ])
  const commentBodies = comments ?? commentRows.results.map(row => row.body)
  const fts = live ? ftsDocument(entry, claims, summary.visible, commentBodies) : null
  const current = new Set(results.map(row => row.tag)), wanted = new Set(next)
  const gone = [...current].filter(tag => !wanted.has(tag)), added = [...wanted].filter(tag => !current.has(tag))
  const goneFacets = gone.filter(facet), addedFacets = added.filter(facet)
  const sightingsCount = summary.visible.length, firstYear = yearOf(summary.first_year)
  return [
    db.prepare(`UPDATE entries SET ${SUMMARY_SET} WHERE id = ?`).bind(...summaryValues(claims, summary), id),
    ...(gone.length ? [db.prepare('DELETE FROM entry_tags WHERE entry_id = ? AND tag IN (SELECT value FROM json_each(?))').bind(id, JSON.stringify(gone))] : []),
    ...(added.length ? [db.prepare("INSERT OR IGNORE INTO entry_tags(tag, entry_id, sightings, year) SELECT value, ?, CASE WHEN value GLOB '[wp]:*' THEN 0 ELSE ? END, CASE WHEN value GLOB '[wp]:*' THEN NULL ELSE ? END FROM json_each(?)").bind(id, sightingsCount, firstYear, JSON.stringify(added))] : []),
    // Part rows are only looked up by key, never read in order, so they keep no count.
    db.prepare("UPDATE entry_tags SET sightings = ?1, year = ?2 WHERE entry_id = ?3 AND (sightings != ?1 OR year IS NOT ?2) AND tag NOT GLOB '[wp]:*'").bind(sightingsCount, firstYear, id),
    ...(goneFacets.length ? [db.prepare('UPDATE tag_counts SET n = n - 1 WHERE tag IN (SELECT value FROM json_each(?))').bind(JSON.stringify(goneFacets))] : []),
    ...(addedFacets.length ? [db.prepare('INSERT INTO tag_counts(tag, n) SELECT value, 1 FROM json_each(?) WHERE true ON CONFLICT(tag) DO UPDATE SET n = n + 1').bind(JSON.stringify(addedFacets))] : []),
    ...ftsRows(db, id, fts, existingFts),
    ...partRoleRows(db, id, live ? partRoleRowsOf(primaryIdsOf(claims), compositionOf(claims)) : []),
    ...tagRows(db, id),
    ...formRows(db, id, live ? formsOf(claims) : []),
    ...shapeCodeRows(db, id, live ? shapeCodesOf(claims) : []),
  ]
}

// ---------- Claims, sources and pictures as statements ----------

const ENTRY_SEQ = "(SELECT seq FROM sqlite_sequence WHERE name = 'entries')"

// `owner` is an id to bind or one of the sequence reads above, for a row made in the same batch.
const owned = (owner: number | string) => ({ sql: typeof owner === 'number' ? '?' : owner, values: typeof owner === 'number' ? [owner] : [] })

const CLAIM_COLUMNS = ['key', 'kind', 'value', 'data', 'sightings', 'under'] as const

function insertClaims(db: D1Database, entry: number | string, claims: readonly Claim[]) {
  const { sql, values } = owned(entry)
  return db.prepare(`INSERT INTO claims(entry_id, position, ${CLAIM_COLUMNS.join(', ')}) SELECT ${sql}, key, ${CLAIM_COLUMNS.map(column => `json_extract(value, '$.${column}')`).join(', ')} FROM json_each(?)`).bind(...values, JSON.stringify(claims))
}

function insertMedia(db: D1Database, sighting: number | string, media: readonly StoredImage[]) {
  const { sql, values } = owned(sighting)
  return db.prepare(`INSERT INTO sighting_media(sighting_id, position, ${IMAGE_FIELDS.join(', ')}) SELECT ${sql}, key, ${IMAGE_FIELDS.map(field => `json_extract(value, '$.${field}')`).join(', ')} FROM json_each(?)`).bind(...values, JSON.stringify(media.slice(0, MEDIA_MAX)))
}

// A claim may rest only on sightings of its own record. A hidden one is still the record's, so a claim
// keeps naming it and the page leaves it out until it is shown again.
function ownClaims(claims: readonly Claim[], sightings: { id: number }[]) {
  const own = new Set(sightings.map(sighting => sighting.id))
  return mapSightings(claims, id => own.has(id) ? id : null)
}

// A record that is being made names the sightings behind a claim by their place among its own, from 1.
// Once they are rows, the claims take their ids, and the version the journal opened with takes them too.
const CITED_BY_PLACE = `UPDATE claims SET sightings = (SELECT json_group_array((SELECT s.id FROM (SELECT id, row_number() OVER (ORDER BY id) AS place FROM sightings WHERE entry_id = claims.entry_id) s WHERE s.place = named.value)) FROM json_each(claims.sightings) named) WHERE entry_id = ${ENTRY_SEQ} AND sightings != '[]'`
const CITED_IN_SNAPSHOT = `UPDATE revisions SET snapshot = json_set(snapshot, '$.claims', json((SELECT json_group_array(json(json_set(claim.value, '$.sightings', json((SELECT k.sightings FROM claims k WHERE k.entry_id = revisions.entry_id AND k.key = json_extract(claim.value, '$.key')))))) FROM json_each(revisions.snapshot, '$.claims') claim))) WHERE entry_id = ${ENTRY_SEQ} AND kind = 'create'`

// The citation is the source's identity: the same fields are the same row, whether a sighting cites
// it as its work or as where it was found. The fields after the fifth
// count only up to the last one given, so a source is keyed the same before and after a field is added. A kind
// alone names no source.
const CITATION_KEY_MIN = 5
/** The hash that names a citation's source row, or null for a blank citation. */
export async function citationHash(citation: Citation) {
  if (blankCitation(citation)) return null
  const values = CITATION_FIELDS.map(field => citation[field])
  const keyed = Math.max(CITATION_KEY_MIN, values.findLastIndex(value => value !== null) + 1)
  return hashHex(JSON.stringify(values.slice(0, keyed)))
}
async function citationOf(db: D1Database, citation: Citation, dates: DateBook) {
  const hash = await citationHash(citation)
  if (hash === null) return { hash: null, statements: [] }
  const values = CITATION_FIELDS.map(field => citation[field] ?? null)
  const year = datedYear(values[CITATION_FIELDS.indexOf('report_date')], dates)?.n ?? null
  const publisher = values[CITATION_FIELDS.indexOf('publisher')]
  const key = publisher && nameKey(publisher)
  const statements = []
  if (publisher && key && nameLabel(publisher) !== publisher) {
    statements.push(db.prepare(`INSERT INTO publishers(name, lookup) SELECT ?1, ?2
      WHERE NOT EXISTS (SELECT 1 FROM publisher_aliases WHERE lookup = ?2) ON CONFLICT(lookup) DO NOTHING`)
      .bind(nameLabel(publisher), key))
  }
  const [url, title, author, imprint, date, container] = values
  const sourceName = sourceNameKey(title || url || author || imprint || date || container || '')
  statements.push(db.prepare(`INSERT INTO sources(hash, ${CITATION_FIELDS.join(', ')}, year, publisher_lookup, name_lookup, container_lookup) VALUES(${Array(CITATION_FIELDS.length + 5).fill('?').join(', ')}) ON CONFLICT(hash) DO NOTHING`).bind(hash, ...values, year, key || null, sourceName, container && nameKey(container) || null))
  const keys = sourceKeys(citation)
  if (keys.length) statements.push(db.prepare(`INSERT INTO source_keys(lookup, source_id, author)
    SELECT k.value, s.id, CASE WHEN k.value NOT IN (SELECT value FROM json_each(?3)) THEN 0 WHEN s.records > 0 THEN 1 ELSE 2 END
    FROM sources s CROSS JOIN json_each(?2) k WHERE s.hash = ?1
    ON CONFLICT DO UPDATE SET author = excluded.author WHERE (source_keys.author = 0) <> (excluded.author = 0)`).bind(hash, JSON.stringify(keys), JSON.stringify(authorKeys(citation.author))))
  return { hash, statements }
}
// The hash of the cited work, the links of the via chain, and the older works the sighting cites.
async function sourceOf(db: D1Database, fields: SightingFields, dates: DateBook) {
  const chain = tidyVias(fields.vias)
  const cited = tidyCites(fields.cites ?? [])
  const [work, vias, cites] = await Promise.all([
    citationOf(db, fields, dates),
    Promise.all(chain.map(via => citationOf(db, via, dates))),
    Promise.all(cited.map(cite => citationOf(db, cite, dates))),
  ])
  return {
    hash: work.hash,
    vias: vias.flatMap((via, index) => via.hash === null ? [] : [{ hash: via.hash, quote: chain[index].quote, pictures: chain[index].pictures ?? [] }]),
    cites: cited.flatMap((cite, index) => cites[index].hash === null && cite.sighting === null && cite.draft == null ? [] : [{ kind: cite.kind, hash: cites[index].hash, sighting: cite.sighting, draft: cite.draft ?? null, quote: cite.quote, note: cite.note }]),
    statements: [...work.statements, ...vias.flatMap(via => via.statements), ...cites.flatMap(cite => cite.statements)],
  }
}
const SOURCE_ID = '(SELECT id FROM sources WHERE hash = ?)'
// The chain of a sighting as rows, and the pictures of each: position 0 is the via nearest the cited work.
function insertVias(db: D1Database, sighting: number | string, vias: readonly { hash: string; quote: string | null; pictures: readonly ViaPicture[] }[]) {
  const { sql, values } = owned(sighting)
  const rows = JSON.stringify(vias)
  return [
    db.prepare(`INSERT INTO sighting_vias(sighting_id, position, source_id, quote) SELECT ${sql}, CAST(j.key AS INTEGER), (SELECT id FROM sources WHERE hash = json_extract(j.value, '$.hash')), json_extract(j.value, '$.quote') FROM json_each(?) j`).bind(...values, rows),
    ...(vias.some(via => via.pictures.length) ? [db.prepare(`INSERT INTO sighting_via_media(sighting_id, via_position, position, ${VIA_IMAGE_FIELDS.join(', ')}) SELECT ${sql}, CAST(j.key AS INTEGER), CAST(p.key AS INTEGER), ${VIA_IMAGE_FIELDS.map(field => `json_extract(p.value, '$.${field}')`).join(', ')} FROM json_each(?) j CROSS JOIN json_each(j.value, '$.pictures') p`).bind(...values, rows)] : []),
  ]
}
function insertCites(db: D1Database, sighting: number | string, cites: readonly { kind: CiteKind; hash: string | null; sighting: number | null; quote: string | null; note: string | null }[]) {
  if (!cites.length) return []
  const { sql, values } = owned(sighting)
  return [
    db.prepare(`INSERT INTO sighting_cites(sighting_id, position, kind, source_id, cited_id, quote, note)
      SELECT ${sql}, CAST(j.key AS INTEGER), json_extract(j.value, '$.kind'),
        CASE WHEN json_extract(j.value, '$.hash') IS NULL THEN NULL ELSE (SELECT id FROM sources WHERE hash = json_extract(j.value, '$.hash')) END,
        json_extract(j.value, '$.sighting'), json_extract(j.value, '$.quote'), json_extract(j.value, '$.note')
      FROM json_each(?) j`).bind(...values, JSON.stringify(cites)),
  ]
}

function insertBatchCites(db: D1Database, place: number, cites: readonly { kind: CiteKind; hash: string | null; sighting: number | null; draft?: number | null; quote: string | null; note: string | null }[]) {
  if (!cites.length) return []
  const byPlace = `(SELECT id FROM (SELECT id, row_number() OVER (ORDER BY id) AS place FROM sightings WHERE entry_id = ${ENTRY_SEQ}) WHERE place = ?1)`
  const targetByPlace = `(SELECT id FROM (SELECT id, row_number() OVER (ORDER BY id) AS place FROM sightings WHERE entry_id = ${ENTRY_SEQ}) WHERE place = json_extract(j.value, '$.draft'))`
  return [
    db.prepare(`INSERT INTO sighting_cites(sighting_id, position, kind, source_id, cited_id, quote, note)
      SELECT ${byPlace}, CAST(j.key AS INTEGER), json_extract(j.value, '$.kind'),
        CASE WHEN json_extract(j.value, '$.hash') IS NULL THEN NULL ELSE (SELECT id FROM sources WHERE hash = json_extract(j.value, '$.hash')) END,
        CASE WHEN json_extract(j.value, '$.draft') IS NOT NULL THEN ${targetByPlace} ELSE json_extract(j.value, '$.sighting') END,
        json_extract(j.value, '$.quote'), json_extract(j.value, '$.note')
      FROM json_each(?2) j`).bind(place, JSON.stringify(cites)),
  ]
}
const CITES_IN_SNAPSHOT = `UPDATE revisions
  SET snapshot = json_set(
    snapshot,
    '$.cites',
    json((
      SELECT json_group_array(
        json(json_set(c.value, '$.sighting', (
          SELECT sc.cited_id FROM sighting_cites sc
          WHERE sc.sighting_id = revisions.sighting_id AND sc.position = CAST(c.key AS INTEGER)
        )))
        ORDER BY CAST(c.key AS INTEGER)
      )
      FROM json_each(revisions.snapshot, '$.cites') c
    ))
  )
  WHERE entry_id = ${ENTRY_SEQ}
    AND kind = 'sighting'
    AND EXISTS (SELECT 1 FROM sighting_cites sc WHERE sc.sighting_id = revisions.sighting_id)`

const snapshotOf = <T extends object>(row: T, fields: readonly (keyof T)[]) => Object.fromEntries(fields.map(field => [field, row[field] ?? null]))
const entrySnapshot = (fields: EntryFields) => JSON.stringify({ ...snapshotOf(fields, ENTRY_FIELDS), claims: fields.claims })
const sightingSnapshot = (row: SightingFields, media: readonly StoredImage[]) => JSON.stringify({
  ...snapshotOf(row, SIGHTING_FIELDS),
  vias: tidyVias(row.vias).map(via => ({ ...snapshotOf(via, CITATION_FIELDS), quote: via.quote ?? null, ...(via.pictures?.length ? { pictures: via.pictures.map(picture => snapshotOf(picture, VIA_IMAGE_FIELDS)) } : {}) })),
  cites: tidyCites(row.cites ?? []).map(cite => ({ kind: cite.kind, sighting: cite.sighting, ...snapshotOf(cite, CITATION_FIELDS), quote: cite.quote ?? null, note: cite.note ?? null })),
  media,
})

export type Who = { actor: string; ip: string | null }
const ACTOR_IS_AGENT = 'COALESCE((SELECT agent FROM people WHERE id = ?), 0)'
function revision(db: D1Database, who: Who, row: { entry: number; sighting?: number | null; kind: string; rev: number; snapshot: string; summary?: string | null }) {
  return db.prepare(`INSERT INTO revisions(entry_id, sighting_id, kind, rev, snapshot, summary, actor, agent, at, ip_hash) VALUES(?,?,?,?,?,?,?,${ACTOR_IS_AGENT},?,?)`)
    .bind(row.entry, row.sighting ?? null, row.kind, row.rev, row.snapshot, row.summary ?? null, who.actor, who.actor, now(), who.ip)
}

// ---------- Writes ----------

const OCCURRENCE_COLUMNS = OCCURRENCE_FIELDS.join(', ')
const OCCURRENCE_MARKS = OCCURRENCE_FIELDS.map(() => '?').join(', ')

export type SightingDraft = { fields: SightingFields; media: StoredImage[] }

// Counts again the visible records that cite each source a record's sightings cite, and the sources in
// `also`, which a sighting cited before this write. A source whose count stands is not written, since the
// count is in most of the table's indexes. Runs after the write in the same batch.
const LIVE = 'e.hidden_at IS NULL AND e.merged_into IS NULL'
const CITING = `SELECT s.entry_id FROM sightings s INDEXED BY sightings_by_source CROSS JOIN entries e ON e.id = s.entry_id WHERE s.source_id = sources.id AND s.hidden_at IS NULL AND ${LIVE}`
const CITING_AS_VIA = `SELECT s.entry_id FROM sighting_vias v INDEXED BY sighting_vias_by_source CROSS JOIN sightings s ON s.id = v.sighting_id CROSS JOIN entries e ON e.id = s.entry_id WHERE v.source_id = sources.id AND s.hidden_at IS NULL AND ${LIVE}`
const NAMED_UNSEEN = `SELECT s.entry_id FROM sighting_cites sc INDEXED BY sighting_cites_by_source CROSS JOIN sightings s ON s.id = sc.sighting_id CROSS JOIN entries e ON e.id = s.entry_id LEFT JOIN sightings cs ON cs.id = sc.cited_id LEFT JOIN entries ce ON ce.id = cs.entry_id WHERE sc.source_id = sources.id AND s.hidden_at IS NULL AND ${LIVE} AND (sc.cited_id IS NULL OR cs.id IS NULL OR cs.hidden_at IS NOT NULL OR ce.hidden_at IS NOT NULL OR ce.merged_into IS NOT NULL)`
export function recountStatement(db: D1Database, entry: number | string, also: (number | null)[] = []) {
  const { sql, values } = owned(entry)
  return db.prepare(`WITH counted(id, n) AS MATERIALIZED (
      SELECT sources.id, (SELECT count(*) FROM (${CITING} UNION ${CITING_AS_VIA})) FROM sources WHERE sources.id IN (
        SELECT source_id FROM sightings WHERE entry_id = ${sql}
        UNION SELECT v.source_id FROM sightings s CROSS JOIN sighting_vias v ON v.sighting_id = s.id WHERE s.entry_id = ${sql}
        UNION SELECT value FROM json_each(?)
      )
    )
    UPDATE sources SET records = counted.n FROM counted WHERE sources.id = counted.id AND sources.records <> counted.n`)
    .bind(...values, ...values, JSON.stringify(also.filter(id => id !== null)))
}
const recount = recountStatement

// Moves one bulk import's counts of live, pending, and postponed records inside the write that changes them.
export function adjustImportCounts(db: D1Database, importId: number, totalDelta: number, pendingDelta: number, postponedDelta = 0) {
  return db.prepare('UPDATE imports SET total = MAX(0, total + ?), pending = MAX(0, pending + ?), postponed = MAX(0, postponed + ?) WHERE id = ?')
    .bind(totalDelta, pendingDelta, postponedDelta, importId)
}

// Counts one bulk import's records again from its partial indexes, for maintenance.
export function recountImport(db: D1Database, importId: number) {
  return db.prepare(`UPDATE imports SET
    total = (SELECT count(*) FROM entries INDEXED BY entries_by_import WHERE import_id = ?1 AND import_id IS NOT NULL AND merged_into IS NULL AND hidden_at IS NULL),
    pending = (SELECT count(*) FROM entries INDEXED BY entries_import_pending WHERE import_id = ?1 AND import_id IS NOT NULL AND reviewed_at IS NULL AND merged_into IS NULL AND hidden_at IS NULL),
    postponed = (SELECT count(*) FROM entries INDEXED BY entries_import_postponed WHERE import_id = ?1 AND import_id IS NOT NULL AND postponed_at IS NOT NULL AND reviewed_at IS NULL AND merged_into IS NULL AND hidden_at IS NULL)
    WHERE id = ?1`).bind(importId)
}

// `more` are further sightings the record starts with. They go in the same batch as the record and its
// first sighting, so all of them are saved or none is. The sightings have no ids before this write, so a
// claim of `fields` names the ones that support it by their place among them: 1 is `sighting`, 2 the
// first of `more`.
export async function createEntry(db: D1Database, fields: EntryFields, sighting: SightingFields, media: StoredImage[], who: Who, more: SightingDraft[] = [], importId: number | null = null, fresh: readonly D1PreparedStatement[] = []) {
  for (let attempt = 0; ; attempt++) {
    const check = await runningCheck(db, who.actor)
    try { return await insertEntry(db, fields, sighting, media, who, more, importId, check, fresh) }
    catch (error) {
      // A check that began or ended meanwhile stopped the write.
      if (attempt >= 4 || await runningCheck(db, who.actor) === check) throw error
    }
  }
}

// `checkId` is the check the record waits for: it is saved hidden, and nothing leads to it. `fresh` makes a tag it brings.
function insertEntry(db: D1Database, fields: EntryFields, sighting: SightingFields, media: StoredImage[], who: Who, more: SightingDraft[], importId: number | null, checkId: number | null, fresh: readonly D1PreparedStatement[]) {
  return withDateIndex(db, async guard => {
    const at = now()
    const drafts = [{ fields: sighting, media }, ...more]
    const badBatch = validateBatchCites(drafts.map(draft => draft.fields))
    if (badBatch) throw new CiteValidationError(badBatch.error)
    for (const draft of drafts) {
      const badCite = await validateCiteTargets(db, draft.fields.cites ?? [], null, new Set(), true)
      if (badCite) throw new CiteValidationError(badCite)
    }
    const claims = mapSightings(fields.claims, place => Number.isInteger(place) && place >= 1 && place <= drafts.length ? place : null)
    const dates = await prepareDates(db, sightingDates(drafts.map(draft => draft.fields)))
    const sources = await Promise.all(drafts.map(draft => sourceOf(db, draft.fields, dates.book)))
    const summary = summarize(drafts.map(draft => ({ ...draft.fields, media: draft.media })), dates.book)
    const waits = checkId !== null
    const tags = waits ? [] : [...new Set(tagsOf({ ...fields, import_id: importId, reviewed_at: null, merged_into: null, hidden_at: null } as unknown as Entry, claims, summary))]
    const fts = ftsDocument(fields, claims, summary.visible)
    const hasDraftCites = sources.some(source => source.cites.some(cite => cite.draft != null))
    const hasAnyCites = sources.some(source => source.cites.length > 0)
    // AUTOINCREMENT sequences are read inside the same transaction as the inserts.
    const results = await db.batch<{ id: number }>([
      db.prepare(`INSERT INTO entries(${ENTRY_FIELDS.join(', ')}, import_id, check_id, hidden_at, created_by, created_at, updated_at) VALUES(${ENTRY_FIELDS.map(() => '?').join(', ')}, ?, ?, ?, ?, ?, ?) RETURNING id`)
        .bind(...ENTRY_FIELDS.map(field => fields[field] ?? null), importId, checkId, waits ? at : null, who.actor, at, at),
      guard,
      underCheck(db, who, checkId),
      ...(waits ? [] : [...fresh, ...tagsMade(db, tagsNamed(claims), who)]),
      ...(waits ? [db.prepare('UPDATE checks SET waiting = waiting + 1 WHERE id = ?').bind(checkId)] : []),
      ...dates.save,
      insertClaims(db, ENTRY_SEQ, claims),
      db.prepare(`INSERT INTO revisions(entry_id, kind, rev, snapshot, actor, agent, at, ip_hash) VALUES(${ENTRY_SEQ}, 'create', 1, ?, ?, ${ACTOR_IS_AGENT}, ?, ?)`)
        .bind(entrySnapshot({ ...fields, claims }), who.actor, who.actor, at, who.ip),
      ...drafts.flatMap((draft, index) => [
        ...sources[index].statements,
        db.prepare(`INSERT INTO sightings(entry_id, first_entry, source_id, ${OCCURRENCE_COLUMNS}, page_order, char_order, created_by, created_at, updated_at) VALUES(${ENTRY_SEQ}, ${ENTRY_SEQ}, ${SOURCE_ID}, ${OCCURRENCE_MARKS}, ?, ?, ?, ?, ?)`)
          .bind(sources[index].hash, ...OCCURRENCE_FIELDS.map(field => draft.fields[field] ?? null), pageOrderOf(draft.fields.page), charOrderOf(draft.media), who.actor, at, at),
        ...insertVias(db, SIGHTING_SEQ, sources[index].vias),
        insertMedia(db, SIGHTING_SEQ, draft.media),
        db.prepare(`INSERT INTO revisions(entry_id, sighting_id, kind, rev, snapshot, actor, agent, at, ip_hash) VALUES(${ENTRY_SEQ}, ${SIGHTING_SEQ}, 'sighting', 1, ?, ?, ${ACTOR_IS_AGENT}, ?, ?)`)
          .bind(sightingSnapshot(draft.fields, draft.media), who.actor, who.actor, at, who.ip),
      ]),
      ...sources.flatMap((source, index) => insertBatchCites(db, index + 1, source.cites)),
      ...(hasDraftCites ? [db.prepare(CITES_IN_SNAPSHOT)] : []),
      ...(claims.some(claim => claim.sightings.length) ? [db.prepare(CITED_BY_PLACE), db.prepare(CITED_IN_SNAPSHOT)] : []),
      db.prepare(`UPDATE entries SET ${SUMMARY_SET} WHERE id = ${ENTRY_SEQ}`).bind(...summaryValues(claims, summary)),
      db.prepare(`INSERT INTO entry_tags(tag, entry_id, sightings, year) SELECT value, ${ENTRY_SEQ}, CASE WHEN value GLOB '[wp]:*' THEN 0 ELSE ? END, CASE WHEN value GLOB '[wp]:*' THEN NULL ELSE ? END FROM json_each(?)`).bind(summary.visible.length, yearOf(summary.first_year), JSON.stringify(tags)),
      db.prepare('INSERT INTO tag_counts(tag, n) SELECT value, 1 FROM json_each(?) WHERE true ON CONFLICT(tag) DO UPDATE SET n = n + 1').bind(JSON.stringify(tags.filter(facet))),
      ...(waits ? [] : [db.prepare(`INSERT INTO entry_fts(rowid, description, claims, sources, mentions, comments) VALUES(${ENTRY_SEQ}, ?, ?, ?, ?, ?)`).bind(fts.description, fts.claims, fts.sources, fts.mentions, fts.comments)]),
      ...partRoleRows(db, ENTRY_SEQ, waits ? [] : partRoleRowsOf(primaryIdsOf(claims), compositionOf(claims))),
      ...tagRows(db, ENTRY_SEQ),
      ...formRows(db, ENTRY_SEQ, waits ? [] : formsOf(claims)),
      ...shapeCodeRows(db, ENTRY_SEQ, waits ? [] : shapeCodesOf(claims)),
      recount(db, ENTRY_SEQ),
      ...(importId !== null && !waits ? [adjustImportCounts(db, importId, 1, 1)] : []),
      ...(hasAnyCites ? sourceCitationsRefreshStatements(db, ENTRY_SEQ) : []),
      ...dates.reindex,
    ])
    return results[0].results[0].id
  })
}

export type EditResult = { ok: true; rev: number } | { ok: false; code: 'missing' | 'conflict' | 'merged' | 'selfMade' }
export type SightingEditResult = EditResult | { ok: false; code: CiteError | 'ownLink' }

const generation = '(SELECT generation FROM date_index_state)'
const markSql = `SELECT COALESCE((SELECT MAX(id) FROM revisions WHERE entry_id = p.id), 0) + ${generation} + COALESCE((SELECT review_rev FROM entries WHERE id = p.id), 0) AS mark FROM (SELECT ? AS id) p`
export const revisionMark = async (db: D1Database, id: number) => (await db.prepare(markSql).bind(id).first<{ mark: number }>())!.mark
// Create and refresh have no edited revision to guard. Compare the date index inside their write batch.
async function withDateIndex<T>(db: D1Database, write: (guard: D1PreparedStatement) => Promise<T>): Promise<T> {
  const current = () => db.prepare('SELECT generation FROM date_index_state').first<{ generation: number }>()
  for (let attempt = 0; ; attempt++) {
    const version = (await current())!.generation
    const guard = db.prepare('UPDATE date_index_state SET generation = -1 WHERE generation != ?').bind(version)
    try { return await write(guard) }
    catch (error) {
      if (attempt >= 4 || (await current())!.generation === version) throw error
    }
  }
}
// A row of an unknown kind breaks the journal's CHECK, which undoes the whole batch.
const abort = "'conflict', 0, '{}'"
export const checkMark = (db: D1Database, id: number, mark: number, who: Who) => db.prepare(`INSERT INTO revisions(entry_id, kind, rev, snapshot, actor, at) SELECT ?, ${abort}, ?, ? WHERE (${markSql}) != ?`).bind(id, who.actor, now(), id, mark)
export const checkChanged = (db: D1Database, id: number, who: Who) => db.prepare(`INSERT INTO revisions(entry_id, kind, rev, snapshot, actor, at) SELECT ?, ${abort}, ?, ? WHERE changes() = 0`).bind(id, who.actor, now())

// Stops the batch when the check a person stands under is no longer the one read before it.
const underCheck = (db: D1Database, who: Who, check: number | null) => db.prepare(`INSERT INTO revisions(entry_id, kind, rev, snapshot, actor, at) SELECT 0, ${abort}, ?1, ?2 WHERE ${RUNNING('c.id')} IS NOT ?3`).bind(who.actor, now(), check)
const tagsNamed = (claims: readonly Claim[]) => [...valuesOf(claims, 'tag'), ...partScriptsOf(primaryIdsOf(claims), compositionOf(claims))]

// A redaction writes to the journal, so one made after the mark is read stops the batch; this catches
// one made before it. `from` is the revision a restore copies.
const redacted = async (db: D1Database, from: number | null) => from !== null && Boolean(await db.prepare('SELECT 1 FROM revisions WHERE id = ? AND redacted_at IS NOT NULL').bind(from).first())

export async function editEntry(db: D1Database, id: number, baseRev: number, fields: EntryFields, who: Who, summary: string | null, kind: 'edit' | 'revert' = 'edit', from: number | null = null, fresh: readonly D1PreparedStatement[] = []): Promise<EditResult> {
  for (let attempt = 0; ; attempt++) {
    const mark = await revisionMark(db, id)
    if (await redacted(db, from)) return { ok: false, code: 'missing' }
    const entry = await getEntryRow(db, id)
    if (!entry || await closedTo(db, entry, who.actor)) return { ok: false, code: 'missing' }
    if (entry.merged_into) return { ok: false, code: 'merged' }
    if (entry.rev !== baseRev) return { ok: false, code: 'conflict' }
    const rev = entry.rev + 1
    const sightings = await sightingRows(db, id)
    const claims = ownClaims(fields.claims, sightings)
    const current = await claimRows(db, id)
    if (tagsUnproven(current, claims, sightings)) return { ok: false, code: 'selfMade' }
    const next = { ...fields, claims }
    const index = await reindex(db, id, { ...entry, ...snapshotOf(fields, ENTRY_FIELDS), rev } as Entry, claims, sightings)
    try {
      await db.batch([
        checkMark(db, id, mark, who),
        // The tags of a record that waits are made when it is passed.
        ...(entry.hidden_at ? [] : [...fresh, ...tagsMade(db, tagsNamed(fields.claims), who)]),
        db.prepare(`UPDATE entries SET ${ENTRY_FIELDS.map(field => `${field} = ?`).join(', ')}, rev = ?, updated_at = ? WHERE id = ? AND rev = ? AND merged_into IS NULL`)
          .bind(...ENTRY_FIELDS.map(field => fields[field] ?? null), rev, now(), id, baseRev),
        // Abort the entire batch when a concurrent writer won the revision.
        checkChanged(db, id, who),
        ...(JSON.stringify(current) === JSON.stringify(claims) ? [] : [db.prepare('DELETE FROM claims WHERE entry_id = ?').bind(id), insertClaims(db, id, claims)]),
        revision(db, who, { entry: id, kind, rev, snapshot: entrySnapshot(next), summary }),
        ...index,
      ])
      return { ok: true, rev }
    } catch (error) {
      const latest = await getEntryRow(db, id)
      if (!latest) return { ok: false, code: 'missing' }
      if (latest.merged_into) return { ok: false, code: 'merged' }
      if (latest.rev !== baseRev) return { ok: false, code: 'conflict' }
      if (await revisionMark(db, id) !== mark && attempt < 4) continue
      throw error
    }
  }
}

export type RelateResult = { ok: true } | { ok: false; code: 'self' | 'missing' | 'merged' | 'conflict' | 'relatedCharacters' | 'selfMade' }

/** States on one record how it relates to another, which keeps the two apart. Stated already, it is not stated again. */
export async function relateEntry(db: D1Database, id: number, to: number, data: { relationship: RelationKind; difference?: string }, who: Who, summary: string | null): Promise<RelateResult> {
  if (id === to) return { ok: false, code: 'self' }
  for (let attempt = 0; ; attempt++) {
    const entry = await getEntryRow(db, id), other = await getEntryRow(db, to)
    if (!entry || !other || entry.hidden_at || other.hidden_at) return { ok: false, code: 'missing' }
    if (entry.merged_into || other.merged_into) return { ok: false, code: 'merged' }
    const current = await claimRows(db, id)
    if (current.some(claim => claim.kind === 'relation' && !claim.under.length && codedRecord(claim.value) === to && claim.data?.relationship === data.relationship && (claim.data.difference ?? '') === (data.difference ?? ''))) return { ok: true }
    const claims = parseClaims([...current, newClaim('relation', recordCode(to), data)])
    if (!claims) return { ok: false, code: 'relatedCharacters' }
    const result = await editEntry(db, id, entry.rev, { ...snapshotOf(entry, ENTRY_FIELDS), claims } as EntryFields, who, summary)
    if (result.ok) return { ok: true }
    if (result.code !== 'conflict' || attempt >= 4) return result
  }
}

export class SightingLimitError extends Error {
  constructor() {
    super('This entry has reached the 200-sighting limit.')
    this.name = 'SightingLimitError'
  }
}

export class CiteValidationError extends Error {
  code: CiteError
  constructor(code: CiteError) {
    super(`Invalid cite: ${code}`)
    this.name = 'CiteValidationError'
    this.code = code
  }
}

export type FulfillCiter = {
  sighting_id: number
  title: string | null
  place: string
  kind: CiteKind
  quote: string | null
  note: string | null
}

export type FulfillTarget = {
  sourceId: number
  source: Citation
  citers: FulfillCiter[]
}

export async function loadFulfillTarget(db: D1Database, entryId: number, sourceId: number): Promise<FulfillTarget | null> {
  if (!Number.isSafeInteger(sourceId) || sourceId <= 0) return null
  type Row = Citation & { sighting_id: number; position: number; kind: CiteKind; quote: string | null; note: string | null; place: string; citer_title: string | null }
  const { results } = await db.prepare(
    `SELECT s.id AS sighting_id, sc.position, sc.kind, sc.quote, sc.note,
      s.place, ss.title AS citer_title,
      ${CITATION_FIELDS.map(field => `c.${field}`).join(', ')}
      FROM sightings s INDEXED BY sightings_by_entry
      CROSS JOIN sighting_cites sc ON sc.sighting_id = s.id
      CROSS JOIN sources c ON c.id = sc.source_id
      LEFT JOIN sources ss ON ss.id = s.source_id
      LEFT JOIN sightings cs ON cs.id = sc.cited_id
      LEFT JOIN entries ce ON ce.id = cs.entry_id
      WHERE s.entry_id = ?1
        AND s.hidden_at IS NULL
        AND sc.source_id = ?2
        AND (sc.cited_id IS NULL OR cs.id IS NULL OR cs.hidden_at IS NOT NULL OR ce.hidden_at IS NOT NULL OR ce.merged_into IS NOT NULL)
      ORDER BY s.id, sc.position
      LIMIT ${SIGHTINGS_MAX}`,
  ).bind(entryId, sourceId).all<Row>()
  if (!results.length) return null
  const source = snapshotOf(results[0], CITATION_FIELDS) as Citation
  const seen = new Set<number>()
  const citers: FulfillCiter[] = []
  for (const row of results) {
    if (seen.has(row.sighting_id)) continue
    seen.add(row.sighting_id)
    citers.push({ sighting_id: row.sighting_id, title: row.citer_title, place: row.place, kind: row.kind, quote: row.quote, note: row.note })
  }
  return { sourceId, source, citers }
}

type RawFulfillCiteRow = Citation & {
  position: number
  kind: CiteKind
  sighting: number | null
  source_id: number | null
  quote: string | null
  note: string | null
  t_id: number | null
  t_hidden_at: string | null
  te_hidden_at: string | null
  te_merged_into: number | null
}

export async function addSighting(db: D1Database, id: number, fields: SightingFields, media: StoredImage[], who: Who, options?: { fulfillSourceId?: number | null; toRetired?: boolean }) {
  const fulfillSourceId = options?.fulfillSourceId && Number.isSafeInteger(options.fulfillSourceId) && options.fulfillSourceId > 0
    ? options.fulfillSourceId
    : null
  for (let attempt = 0; ; attempt++) {
    const mark = await revisionMark(db, id)
    const entry = await getEntryRow(db, id)
    if (!entry || (options?.toRetired && entry.removed_by ? await unseenBy(db, entry, who.actor) : await closedTo(db, entry, who.actor)) || entry.merged_into) return null
    const sightings = await sightingRows(db, id)
    if (sightings.length >= SIGHTINGS_MAX) throw new SightingLimitError()
    const badCite = await validateCiteTargets(db, fields.cites ?? [])
    if (badCite) throw new CiteValidationError(badCite)
    const dates = await prepareDates(db, sightingDates([fields]))
    const source = await sourceOf(db, fields, dates.book)
    const at = now()
    const fulfillStatements: D1PreparedStatement[] = []
    let fulfilledAny = false
    if (fulfillSourceId !== null) {
      const matchingCiters = sightings.filter(sighting =>
        !sighting.hidden_at && sighting.cites.some(cite => cite.status === 'unseen' && cite.source_id === fulfillSourceId),
      )
      if (matchingCiters.length) {
        const citerIds = matchingCiters.map(citer => citer.id)
        const citerPlaceholders = citerIds.map(() => '?').join(', ')
        const newCitedIds = [...new Set((fields.cites ?? []).map(cite => cite.sighting).filter((target): target is number => target !== null))]
        if (newCitedIds.length) {
          if (citerIds.some(citerId => newCitedIds.includes(citerId))) throw new CiteValidationError('citeCycle')
          const startPlaceholders = newCitedIds.map(() => '?').join(', ')
          const cycle = await db.prepare(
            `WITH RECURSIVE reach(id, depth) AS (
               SELECT cited_id, 1 FROM sighting_cites WHERE sighting_id IN (${startPlaceholders}) AND cited_id IS NOT NULL
               UNION
               SELECT sc.cited_id, r.depth + 1 FROM reach r JOIN sighting_cites sc ON sc.sighting_id = r.id WHERE sc.cited_id IS NOT NULL AND r.depth < 16
             ) SELECT 1 FROM reach WHERE id IN (${citerPlaceholders}) LIMIT 1`,
          ).bind(...newCitedIds, ...citerIds).first()
          if (cycle) throw new CiteValidationError('citeCycle')
        }
        const { results: allRawRows } = await db.prepare(
          `SELECT sc.sighting_id, sc.position, sc.kind, sc.cited_id AS sighting, sc.source_id, sc.quote, sc.note,
                  ${CITATION_FIELDS.map(field => `c.${field}`).join(', ')},
                  cs.id AS t_id, cs.hidden_at AS t_hidden_at,
                  ce.hidden_at AS te_hidden_at, ce.merged_into AS te_merged_into
           FROM sighting_cites sc
           LEFT JOIN sources c ON c.id = sc.source_id
           LEFT JOIN sightings cs ON cs.id = sc.cited_id
           LEFT JOIN entries ce ON ce.id = cs.entry_id
           WHERE sc.sighting_id IN (${citerPlaceholders})
           ORDER BY sc.sighting_id, sc.position`,
        ).bind(...citerIds).all<RawFulfillCiteRow & { sighting_id: number }>()
        const rawByCiter = new Map<number, RawFulfillCiteRow[]>()
        for (const row of allRawRows) {
          const list = rawByCiter.get(row.sighting_id) ?? []
          list.push(row)
          rawByCiter.set(row.sighting_id, list)
        }
        for (const citer of matchingCiters) {
          const rawRows = rawByCiter.get(citer.id) ?? []
          const matched: { index: number; position: number }[] = []
          const snapshotCites: Cite[] = []
          for (const [citeIndex, row] of rawRows.entries()) {
            snapshotCites.push({
              kind: row.kind,
              sighting: row.sighting,
              ...snapshotOf(row, CITATION_FIELDS),
              quote: row.kind === 'edition' ? null : (row.quote ?? null),
              note: row.note ?? null,
            } as Cite)
            const targetLiveVisible = row.sighting !== null && row.t_id !== null && row.t_hidden_at === null && row.te_hidden_at === null && row.te_merged_into === null
            if (row.source_id === fulfillSourceId && !targetLiveVisible) {
              matched.push({ index: citeIndex, position: row.position })
            }
          }
          if (!matched.length) continue
          fulfilledAny = true
          const baseSnapshot = JSON.stringify({
            ...snapshotOf(citer, SIGHTING_FIELDS),
            vias: tidyVias(citer.vias).map(via => ({
              ...snapshotOf(via, CITATION_FIELDS),
              quote: via.quote ?? null,
              ...(via.pictures?.length ? { pictures: via.pictures.map(picture => snapshotOf(picture, VIA_IMAGE_FIELDS)) } : {}),
            })),
            cites: snapshotCites,
            media: citer.media,
          })
          for (const { position } of matched) {
            fulfillStatements.push(
              db.prepare(`UPDATE sighting_cites SET cited_id = ${SIGHTING_SEQ} WHERE sighting_id = ? AND position = ?`).bind(citer.id, position),
            )
          }
          const setPairs = matched.map(({ index: citeIndex }) => `'$.cites[${citeIndex}].sighting', ${SIGHTING_SEQ}`).join(', ')
          fulfillStatements.push(
            db.prepare('UPDATE sightings SET rev = ?, updated_at = ? WHERE id = ? AND rev = ? AND hidden_at IS NULL').bind(citer.rev + 1, at, citer.id, citer.rev),
            checkChanged(db, id, who),
            db.prepare(`INSERT INTO revisions(entry_id, sighting_id, kind, rev, snapshot, summary, actor, agent, at, ip_hash) VALUES(?, ?, 'sighting_edit', ?, json_set(?, ${setPairs}), NULL, ?, ${ACTOR_IS_AGENT}, ?, ?)`)
              .bind(id, citer.id, citer.rev + 1, baseSnapshot, who.actor, who.actor, at, who.ip),
          )
        }
      }
    }
    const indexedSightings: SightingState[] = fulfilledAny && fulfillSourceId !== null
      ? sightings.map(sighting => sighting.hidden_at ? sighting : {
          ...sighting,
          cites: sighting.cites.map(cite => cite.status === 'unseen' && cite.source_id === fulfillSourceId ? { ...cite, sighting: 1 } : cite),
        })
      : sightings
    const index = await reindex(db, id, entry, await claimRows(db, id), [...indexedSightings, { ...fields, media }], dates.book)
    const before = [
      checkMark(db, id, mark, who),
      db.prepare(`INSERT INTO revisions(entry_id, kind, rev, snapshot, actor, at) SELECT ?, ${abort}, ?, ? WHERE EXISTS (SELECT 1 FROM sightings WHERE entry_id = ? LIMIT 1 OFFSET ${SIGHTINGS_MAX - 1})`).bind(id, who.actor, at, id),
      ...dates.save,
      ...source.statements,
    ]
    try {
      const results = await db.batch<{ id: number }>([
        ...before,
        db.prepare(`INSERT INTO sightings(entry_id, first_entry, source_id, ${OCCURRENCE_COLUMNS}, page_order, char_order, created_by, created_at, updated_at) VALUES(?, ?, ${SOURCE_ID}, ${OCCURRENCE_MARKS}, ?, ?, ?, ?, ?) RETURNING id`)
          .bind(id, id, source.hash, ...OCCURRENCE_FIELDS.map(field => fields[field] ?? null), pageOrderOf(fields.page), charOrderOf(media), who.actor, at, at),
        ...insertVias(db, SIGHTING_SEQ, source.vias),
        ...insertCites(db, SIGHTING_SEQ, source.cites),
        insertMedia(db, SIGHTING_SEQ, media),
        db.prepare('UPDATE entries SET updated_at = ? WHERE id = ?').bind(at, id),
        db.prepare(`INSERT INTO revisions(entry_id, sighting_id, kind, rev, snapshot, actor, agent, at, ip_hash) VALUES(?, ${SIGHTING_SEQ}, 'sighting', 1, ?, ?, ${ACTOR_IS_AGENT}, ?, ?)`)
          .bind(id, sightingSnapshot(fields, media), who.actor, who.actor, at, who.ip),
        ...fulfillStatements,
        ...index,
        recount(db, id, fulfilledAny && fulfillSourceId ? [fulfillSourceId] : []),
        ...(((fields.cites ?? []).length > 0 || fulfilledAny) ? sourceCitationsRefreshStatements(db, id) : []),
        ...dates.reindex,
      ])
      return results[before.length].results[0].id
    } catch (error) {
      if (attempt < 4 && await revisionMark(db, id) !== mark) continue
      if ((await sightingRows(db, id)).length >= SIGHTINGS_MAX) throw new SightingLimitError()
      throw error
    }
  }
}

// `media` is the whole list the sighting should hold, or null to leave its pictures as they are.
export async function editSighting(db: D1Database, id: number, baseRev: number, fields: SightingFields, media: StoredImage[] | null, who: Who, summary: string | null, expectedEntry: number): Promise<SightingEditResult> {
  return writeSighting(db, id, baseRev, fields, media, who, summary, expectedEntry)
}

export const SHARED_SYNC_MAX = 25
export const IMAGE_SHARED_FIELDS = ['place', 'original_date', 'page', 'location', 'lat', 'lng'] as const
export type LinkedSighting = { id: number; entry_id: number; rev: number; ids: string | null; viaSource: boolean; viaImage: boolean }
export type SyncedSighting = { id: number; entry_id: number; rev: number }
export type SourceEditResult =
  | { ok: true; sourceId: number; updated: SyncedSighting[]; skipped: number }
  | { ok: false; code: 'missing' | 'blank' | 'tooMany' | 'unchanged' | 'ownLink' | 'selfMade'; count?: number }

// Visible sightings on live records that share this sighting's source or any of its pictures.
// Inner subqueries cap scanned index rows so hidden/merged rows cannot cause unbounded reads.
export async function linkedSightings(
  db: D1Database,
  sighting: Pick<Sighting, 'id' | 'source_id' | 'media'>,
  limit = SHARED_SYNC_MAX,
): Promise<{ items: LinkedSighting[]; more: boolean }> {
  const cap = Math.max(1, limit)
  const scanCap = (cap + 1) * 4
  const found = new Map<number, LinkedSighting>()
  let more = false

  if (sighting.source_id != null) {
    const { results } = await db.prepare(`
      SELECT s.id, s.entry_id, s.rev, e.ids
      FROM (
        SELECT id, entry_id, rev, hidden_at
        FROM sightings INDEXED BY sightings_by_source
        WHERE source_id = ?1 AND id != ?2
        ORDER BY id
        LIMIT ?3
      ) s
      CROSS JOIN entries e ON e.id = s.entry_id
      WHERE s.hidden_at IS NULL AND ${LIVE}
    `).bind(sighting.source_id, sighting.id, scanCap).all<{ id: number; entry_id: number; rev: number; ids: string | null }>()
    if (results.length > cap) more = true
    for (const row of results.slice(0, cap)) {
      found.set(row.id, { ...row, viaSource: true, viaImage: false })
    }
  }

  const imageKeys = [...new Set(sighting.media.map(picture => picture.image_key))].slice(0, MEDIA_MAX)
  const mediaScanCap = (cap + 1) * MEDIA_MAX
  for (const key of imageKeys) {
    const { results } = await db.prepare(`
      SELECT s.id, s.entry_id, s.rev, e.ids
      FROM (
        SELECT sighting_id
        FROM sighting_media INDEXED BY sighting_media_by_image
        WHERE image_key = ?1
        LIMIT ?3
      ) x
      JOIN sightings s ON s.id = x.sighting_id
      JOIN entries e ON e.id = s.entry_id
      WHERE s.id != ?2 AND s.hidden_at IS NULL AND ${LIVE}
    `).bind(key, sighting.id, mediaScanCap).all<{ id: number; entry_id: number; rev: number; ids: string | null }>()
    const unique = new Map<number, { id: number; entry_id: number; rev: number; ids: string | null }>()
    for (const row of results) unique.set(row.id, row)
    if (unique.size > cap) more = true
    for (const row of [...unique.values()].slice(0, cap)) {
      const existing = found.get(row.id)
      if (existing) existing.viaImage = true
      else found.set(row.id, { ...row, viaSource: false, viaImage: true })
    }
  }

  const items = [...found.values()].sort((a, b) => a.id - b.id)
  if (items.length > cap) more = true
  return { items: items.slice(0, cap), more }
}

// Propagates changed citation fields (and matching document-level fields on same-image sightings)
// to sightings still linked to `before` at write time.
export async function syncLinkedSightings(
  db: D1Database,
  before: Pick<Sighting, 'id' | 'source_id' | 'media'>,
  prev: SightingFields,
  next: SightingFields,
  who: Who,
  summary: string | null,
  onlyIds?: readonly number[],
): Promise<{ updated: SyncedSighting[]; skipped: number }> {
  const changedCitation = CITATION_FIELDS.filter(field => prev[field] !== next[field])
  const changedImageFields = IMAGE_SHARED_FIELDS.filter(field => prev[field] !== next[field])
  if (!changedCitation.length && !changedImageFields.length) return { updated: [], skipped: 0 }

  const { items } = await linkedSightings(db, before, SHARED_SYNC_MAX)
  const allow = onlyIds ? new Set(onlyIds) : null
  const targets = allow ? items.filter(item => allow.has(item.id)) : items
  const beforeImageKeys = new Set(before.media.map(picture => picture.image_key))
  const updated: SyncedSighting[] = []
  let skipped = 0

  for (const target of targets) {
    let saved: SyncedSighting | null = null
    let untouched = false
    for (let attempt = 0; attempt < 3; attempt++) {
      const live = await getSighting(db, target.id)
      if (!live || live.hidden_at) break
      const stillSameSource = target.viaSource && before.source_id != null && live.source_id === before.source_id
      const stillSameImage = target.viaImage && live.media.some(picture => beforeImageKeys.has(picture.image_key))
      if (!stillSameSource && !stillSameImage) break
      const rawCites = await rawCitesOfSighting(db, target.id)
      const fields: SightingFields = {
        ...snapshotOf(live, SIGHTING_FIELDS),
        vias: live.vias.map(({ id: _, ...via }) => via),
        cites: rawCites,
      } as SightingFields
      let dirty = false
      for (const field of changedCitation) {
        if (fields[field] !== next[field]) {
          ;(fields as Record<string, unknown>)[field] = next[field]
          dirty = true
        }
      }
      if (stillSameImage) {
        for (const field of changedImageFields) {
          if (field === 'lat' || field === 'lng') continue
          if (live[field] === prev[field] && fields[field] !== next[field]) {
            ;(fields as Record<string, unknown>)[field] = next[field]
            dirty = true
          }
        }
        if ((prev.lat !== next.lat || prev.lng !== next.lng) && live.lat === prev.lat && live.lng === prev.lng && (fields.lat !== next.lat || fields.lng !== next.lng)) {
          fields.lat = next.lat
          fields.lng = next.lng
          dirty = true
        }
      }
      if (!dirty) { untouched = true; break }
      if (!live.media.length && !citesEvidence(fields) && !fields.place) break
      const result = await writeSighting(db, target.id, live.rev, fields, null, who, summary, live.entry_id)
      if (result.ok) {
        saved = { id: target.id, entry_id: live.entry_id, rev: result.rev }
        break
      }
      if (result.code !== 'conflict') break
    }
    if (saved) updated.push(saved)
    else if (!untouched) skipped++
  }
  return { updated, skipped }
}

// Updates the bibliographic citation of all visible sightings directly citing `sourceId`,
// carrying over any aliases and archive URLs to the resulting source row.
export async function editSource(
  db: D1Database,
  sourceId: number,
  citation: Citation,
  who: Who,
  summary: string | null,
): Promise<SourceEditResult> {
  const source = await getVisibleSource(db, sourceId)
  if (!source) return { ok: false, code: 'missing' }
  if (blankCitation(citation)) return { ok: false, code: 'blank' }
  const [oldHash, newHash] = await Promise.all([citationHash(source), citationHash(citation)])
  if (!newHash) return { ok: false, code: 'blank' }
  if (oldHash === newHash) return { ok: false, code: 'unchanged' }
  if (citation.url && citation.url !== source.url && isOwnLink(citation.url)) return { ok: false, code: 'ownLink' }

  const scanCap = (SHARED_SYNC_MAX + 1) * 4
  const { results: rawRows } = await db.prepare(`
    SELECT s.id, s.entry_id, (s.hidden_at IS NULL AND ${LIVE}) AS visible
    FROM (
      SELECT id, entry_id, hidden_at
      FROM sightings INDEXED BY sightings_by_source
      WHERE source_id = ?1
      ORDER BY id
      LIMIT ?2
    ) s
    LEFT JOIN entries e ON e.id = s.entry_id
  `).bind(sourceId, scanCap).all<{ id: number; entry_id: number; visible: number }>()
  if (rawRows.length >= scanCap) return { ok: false, code: 'tooMany', count: rawRows.length }
  const results = rawRows.filter(row => row.visible === 1)
  if (!results.length) return { ok: false, code: 'missing' }
  if (results.length > SHARED_SYNC_MAX) return { ok: false, code: 'tooMany', count: results.length }

  const updated: SyncedSighting[] = []
  let skipped = 0, unproven = false
  for (const row of results) {
    let saved: SyncedSighting | null = null
    for (let attempt = 0; attempt < 3; attempt++) {
      const live = await getSighting(db, row.id)
      if (!live || live.hidden_at || live.source_id !== sourceId) break
      const rawCites = await rawCitesOfSighting(db, row.id)
      const fields: SightingFields = {
        ...snapshotOf(live, SIGHTING_FIELDS),
        ...citation,
        vias: live.vias.map(({ id: _, ...via }) => via),
        cites: rawCites,
      } as SightingFields
      if (!live.media.length && !citesEvidence(fields) && !fields.place) break
      const result = await writeSighting(db, row.id, live.rev, fields, null, who, summary, live.entry_id)
      if (result.ok) {
        saved = { id: row.id, entry_id: live.entry_id, rev: result.rev }
        break
      }
      if (result.code === 'selfMade') unproven = true
      if (result.code !== 'conflict') break
    }
    if (saved) updated.push(saved)
    else skipped++
  }
  if (!updated.length && unproven) return { ok: false, code: 'selfMade' }
  const nextSource = await db.prepare('SELECT id FROM sources WHERE hash = ?').bind(newHash).first<{ id: number }>()
  const nextId = nextSource?.id ?? sourceId
  if (nextId !== sourceId && updated.length > 0) {
    await db.batch([
      db.prepare('INSERT OR IGNORE INTO source_aliases(source_id, spelling, lookup) SELECT ?1, spelling, lookup FROM source_aliases WHERE source_id = ?2').bind(nextId, sourceId),
      db.prepare('INSERT OR IGNORE INTO source_archives(source_id, url) SELECT ?1, url FROM source_archives WHERE source_id = ?2').bind(nextId, sourceId),
    ])
  }
  return { ok: true, sourceId: nextId, updated, skipped }
}

export async function restoreSighting(db: D1Database, entryId: number, sightingId: number, baseRev: number, fields: SightingFields, who: Who, sourceRev: number, from: number | null = null): Promise<SightingEditResult> {
  return writeSighting(db, sightingId, baseRev, fields, null, who, `r${sourceRev}`, entryId, true, from)
}

export type LinkResult = { ok: true; rev: number; entry_id: number; cited_entry_id: number | null } | { ok: false; code: 'missing' | 'conflict' | 'merged' | 'full' | 'ownLink' | 'selfMade' | CiteError }

// Patches one cite edge on a sighting against its live state, matching by target sighting or named source
// hash so concurrent edits on other fields never cause stale-rev conflicts.
export async function linkSightings(db: D1Database, sightingId: number, cite: Cite, who: Who, summary: string | null): Promise<LinkResult> {
  const cleanList = tidyCites([cite])
  if (!cleanList.length) return { ok: false, code: 'citeMissing' }
  const next = cleanList[0]
  const syncError = citeInputError([next], sightingId)
  if (syncError) return { ok: false, code: syncError }
  const targetHash = await citationHash(next)
  for (let attempt = 0; ; attempt++) {
    const current = await getSighting(db, sightingId)
    if (!current || current.hidden_at) return { ok: false, code: 'missing' }
    const entry = await getEntryRow(db, current.entry_id)
    if (!entry || entry.hidden_at) return { ok: false, code: 'missing' }
    if (entry.merged_into) return { ok: false, code: 'merged' }
    const rawCites = await rawCitesOfSighting(db, sightingId)
    const rawHashes = await Promise.all(rawCites.map(row => citationHash(row)))
    let matched = -1
    let citedEntryId: number | null = null
    if (next.sighting !== null) {
      const target = await getSighting(db, next.sighting)
      citedEntryId = target?.entry_id ?? null
      matched = rawCites.findIndex(row => row.sighting === next.sighting)
      // Upgrading an unseen stub that names the same source preserves its attested source fields.
      if (matched < 0 && targetHash !== null) {
        matched = rawCites.findIndex((row, index) => row.sighting === null && rawHashes[index] === targetHash)
      }
      if (matched < 0 && target?.source_id != null) {
        const targetSourceHash = await citationHash(target)
        if (targetSourceHash !== null) {
          matched = rawCites.findIndex((row, index) => row.sighting === null && rawHashes[index] === targetSourceHash)
        }
      }
    } else if (targetHash !== null) {
      matched = rawCites.findIndex((row, index) => row.sighting === null && rawHashes[index] === targetHash)
    }
    const updated = [...rawCites]
    if (matched >= 0) {
      const prev = updated[matched]
      const keepSource = blankCitation(next) && !blankCitation(prev)
      updated[matched] = {
        ...next,
        ...(keepSource ? snapshotOf(prev, CITATION_FIELDS) : {}),
        quote: next.kind === 'edition' ? null : (next.quote ?? prev.quote),
        note: next.note ?? prev.note,
      }
    } else {
      if (updated.length >= CITES_MAX) return { ok: false, code: 'full' }
      updated.push(next)
    }
    const fields: SightingFields = {
      ...snapshotOf(current, SIGHTING_FIELDS),
      vias: current.vias.map(({ id: _, ...via }) => via),
      cites: updated,
    } as SightingFields
    const result = await writeSighting(db, sightingId, current.rev, fields, null, who, summary, current.entry_id)
    if (result.ok) return { ok: true, rev: result.rev, entry_id: current.entry_id, cited_entry_id: citedEntryId }
    if (result.code !== 'conflict' || attempt >= 4) return result
  }
}

export type EntryLinkEdit = {
  sightingId: number
  baseRev: number
  cites: Cite[]
}

export type EntryLinksResult =
  | { ok: true; updated: number }
  | { ok: false; code: 'missing' | 'conflict' | 'merged' | 'citeLimit' | CiteError }

// Atomically updates `sighting_cites` across multiple sightings of one record in a single `db.batch`,
// supporting simultaneous additions, removals, and direction reversals while guarding against cycles.
export async function saveEntryLinks(
  db: D1Database,
  entryId: number,
  edits: readonly EntryLinkEdit[],
  who: Who,
  summary: string | null,
): Promise<EntryLinksResult> {
  for (let attempt = 0; ; attempt++) {
    const mark = await revisionMark(db, entryId)
    const entry = await getEntryRow(db, entryId)
    if (!entry || entry.hidden_at) return { ok: false, code: 'missing' }
    if (entry.merged_into) return { ok: false, code: 'merged' }
    const sightings = await sightingRows(db, entryId)
    const visible = sightings.filter(sighting => !sighting.hidden_at)
    const byId = new Map(visible.map(sighting => [sighting.id, sighting]))
    const rawBySighting = await rawCitesOfSightings(db, visible.map(sighting => sighting.id))

    const editMap = new Map<number, { sighting: Sighting; baseRev: number; nextCites: Cite[]; rawCites: Cite[] }>()
    for (const edit of edits) {
      const current = byId.get(edit.sightingId)
      if (!current) return { ok: false, code: 'missing' }
      if (current.rev !== edit.baseRev) return { ok: false, code: 'conflict' }
      const rawCites = rawBySighting.get(edit.sightingId) ?? []
      // Count deduplicated submitted + preserved rows before CITES_MAX truncation so overflows fail explicitly.
      const dedupedSubmitted = new Map<string, Cite>()
      for (const item of edit.cites) {
        const cleanItem = tidyCites([item])[0]
        if (cleanItem) dedupedSubmitted.set(citeKey(cleanItem), cleanItem)
      }
      const suppressedCount = rawCites.filter(row => row.sighting !== null && blankCitation(row) && !current.cites.some(r => r.sighting === row.sighting)).length
      if (dedupedSubmitted.size + suppressedCount > CITES_MAX) return { ok: false, code: 'citeLimit' }
      const merged = preserveHiddenCites([...dedupedSubmitted.values()], rawCites, current.cites)
      const syncError = citeInputError(merged, edit.sightingId)
      if (syncError) return { ok: false, code: syncError }
      editMap.set(edit.sightingId, { sighting: current, baseRev: edit.baseRev, nextCites: merged, rawCites })
    }

    // Build complete proposed adjacency for all visible sightings of this record.
    const adjacency = new Map<number, number[]>()
    const externalCiters = new Map<number, Set<number>>()
    const newlyAddedTargets = new Set<number>()
    for (const sighting of visible) {
      const planned = editMap.get(sighting.id)
      const finalCites = planned ? planned.nextCites : (rawBySighting.get(sighting.id) ?? [])
      const prevTargets = new Set((rawBySighting.get(sighting.id) ?? []).map(cite => cite.sighting).filter((target): target is number => target !== null))
      const targets: number[] = []
      for (const cite of finalCites) {
        if (cite.sighting === null) continue
        targets.push(cite.sighting)
        if (planned && !prevTargets.has(cite.sighting)) newlyAddedTargets.add(cite.sighting)
        if (!byId.has(cite.sighting)) {
          const set = externalCiters.get(cite.sighting) ?? new Set<number>()
          set.add(sighting.id)
          externalCiters.set(cite.sighting, set)
        }
      }
      adjacency.set(sighting.id, targets)
    }

    if (detectBatchCycles(adjacency)) return { ok: false, code: 'citeCycle' }

    const externalNewTargets = [...newlyAddedTargets].filter(targetId => !byId.has(targetId))
    if (externalNewTargets.length) {
      const { results: foundTargets } = await db.prepare(
        `SELECT s.id FROM sightings s JOIN entries e ON e.id = s.entry_id
         WHERE s.id IN (SELECT value FROM json_each(?)) AND s.hidden_at IS NULL AND e.hidden_at IS NULL AND e.merged_into IS NULL`,
      ).bind(JSON.stringify(externalNewTargets)).all<{ id: number }>()
      if (foundTargets.length !== externalNewTargets.length) return { ok: false, code: 'citeMissing' }
    }

    const citeSignature = (list: readonly Cite[]) => tidyCites(list).map(citeKey).sort().join('\u0001')
    const changed = [...editMap.values()].filter(item => citeSignature(item.rawCites) !== citeSignature(item.nextCites))
    if (!changed.length) return { ok: true, updated: 0 }

    // Guard against cross-record transitive cycles (<=16 hops) formed via any external target cited by this record.
    const externalStarts = [...externalCiters.keys()]
    if (externalStarts.length) {
      const entrySightingIds = [...byId.keys()]
      const { results: reached } = await db.prepare(
        `WITH RECURSIVE reach(origin, id, depth) AS (
           SELECT sighting_id, cited_id, 1 FROM sighting_cites
           WHERE sighting_id IN (SELECT value FROM json_each(?1)) AND cited_id IS NOT NULL
           UNION
           SELECT r.origin, sc.cited_id, r.depth + 1 FROM reach r
           JOIN sighting_cites sc ON sc.sighting_id = r.id
           WHERE sc.cited_id IS NOT NULL AND r.depth < 16 AND r.id NOT IN (SELECT value FROM json_each(?2))
         ) SELECT DISTINCT origin, id FROM reach WHERE id IN (SELECT value FROM json_each(?2))`,
      ).bind(JSON.stringify(externalStarts), JSON.stringify(entrySightingIds)).all<{ origin: number; id: number }>()
      const combined = new Map<number, number[]>()
      for (const [node, targets] of adjacency) combined.set(node, [...targets])
      for (const row of reached) {
        const list = combined.get(row.origin) ?? []
        list.push(row.id)
        combined.set(row.origin, list)
      }
      if (detectBatchCycles(combined)) return { ok: false, code: 'citeCycle' }
    }

    const changedIds = changed.map(item => item.sighting.id)
    const oldCiteSources = (await db.prepare(
      'SELECT DISTINCT source_id FROM sighting_cites WHERE sighting_id IN (SELECT value FROM json_each(?)) AND source_id IS NOT NULL',
    ).bind(JSON.stringify(changedIds)).all<{ source_id: number }>()).results.map(row => row.source_id)

    const allNextCites = changed.flatMap(item => item.nextCites)
    const dates = await prepareDates(db, allNextCites.map(cite => cite.report_date))
    const citeSourceStatements: D1PreparedStatement[] = []
    const preparedChanged = await Promise.all(changed.map(async item => {
      const resolvedCites = await Promise.all(item.nextCites.map(async cite => {
        const ref = await citationOf(db, cite, dates.book)
        citeSourceStatements.push(...ref.statements)
        return { kind: cite.kind, hash: ref.hash, sighting: cite.sighting, quote: cite.quote, note: cite.note }
      }))
      const fields: SightingFields = {
        ...snapshotOf(item.sighting, SIGHTING_FIELDS),
        vias: item.sighting.vias.map(({ id: _, ...via }) => via),
        cites: item.nextCites,
      } as SightingFields
      return { ...item, resolvedCites, fields }
    }))

    const at = now()
    const editedVisibleCites = new Map<number, Cite[]>()
    for (const item of preparedChanged) {
      const hiddenTargets = new Set(item.rawCites.map(cite => cite.sighting).filter((target): target is number => target !== null && !item.sighting.cites.some(vis => vis.sighting === target)))
      editedVisibleCites.set(
        item.sighting.id,
        hiddenTargets.size
          ? item.nextCites.flatMap(cite => cite.sighting === null || !hiddenTargets.has(cite.sighting) ? [cite] : (!blankCitation(cite) ? [{ ...cite, sighting: null }] : []))
          : item.nextCites,
      )
    }
    const indexedSightings: SightingState[] = sightings.map(sighting =>
      editedVisibleCites.has(sighting.id) ? { ...sighting, cites: editedVisibleCites.get(sighting.id)! } : sighting,
    )
    const index = await reindex(db, entryId, entry, await claimRows(db, entryId), indexedSightings, dates.book)
    try {
      await db.batch([
        checkMark(db, entryId, mark, who),
        ...dates.save,
        ...citeSourceStatements,
        ...preparedChanged.flatMap(item => {
          const nextRev = item.baseRev + 1
          return [
            db.prepare('UPDATE sightings SET rev = ?, updated_at = ? WHERE id = ? AND entry_id = ? AND rev = ? AND hidden_at IS NULL AND EXISTS (SELECT 1 FROM entries WHERE id = sightings.entry_id AND hidden_at IS NULL AND merged_into IS NULL)')
              .bind(nextRev, at, item.sighting.id, entryId, item.baseRev),
            checkChanged(db, entryId, who),
            db.prepare('DELETE FROM sighting_cites WHERE sighting_id = ?').bind(item.sighting.id),
            ...insertCites(db, item.sighting.id, item.resolvedCites),
            revision(db, who, { entry: entryId, sighting: item.sighting.id, kind: 'sighting_edit', rev: nextRev, snapshot: sightingSnapshot(item.fields, item.sighting.media), summary }),
          ]
        }),
        ...sourceCitationsRefreshStatements(db, entryId),
        ...[...new Set(oldCiteSources)].map(sourceId =>
          db.prepare('DELETE FROM sources WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM sightings WHERE source_id = ?1) AND NOT EXISTS (SELECT 1 FROM sighting_vias WHERE source_id = ?1) AND NOT EXISTS (SELECT 1 FROM sighting_cites WHERE source_id = ?1) AND NOT EXISTS (SELECT 1 FROM source_citation_edges WHERE citing_source_id = ?1) AND NOT EXISTS (SELECT 1 FROM source_citations WHERE citing_source_id = ?1) AND NOT EXISTS (SELECT 1 FROM source_citations WHERE cited_source_id = ?1) AND NOT EXISTS (SELECT 1 FROM source_aliases WHERE source_id = ?1) AND NOT EXISTS (SELECT 1 FROM source_alias_changes WHERE source_id = ?1) AND NOT EXISTS (SELECT 1 FROM source_archives WHERE source_id = ?1) AND NOT EXISTS (SELECT 1 FROM source_archive_changes WHERE source_id = ?1)').bind(sourceId),
        ),
        db.prepare('UPDATE entries SET updated_at = ? WHERE id = ?').bind(at, entryId),
        ...index,
        recount(db, entryId, oldCiteSources),
        ...dates.reindex,
      ])
      return { ok: true, updated: preparedChanged.length }
    } catch (error) {
      const latestEntry = await getEntryRow(db, entryId)
      if (!latestEntry || latestEntry.hidden_at) return { ok: false, code: 'missing' }
      if (latestEntry.merged_into) return { ok: false, code: 'merged' }
      const latestSightings = await sightingRows(db, entryId)
      const latestById = new Map(latestSightings.filter(s => !s.hidden_at).map(s => [s.id, s]))
      for (const item of preparedChanged) {
        const latest = latestById.get(item.sighting.id)
        if (!latest) return { ok: false, code: 'missing' }
        if (latest.rev !== item.baseRev) return { ok: false, code: 'conflict' }
      }
      if (attempt < 4 && await revisionMark(db, entryId) !== mark) continue
      throw error
    }
  }
}

async function writeSighting(db: D1Database, id: number, baseRev: number, sent: SightingFields, media: StoredImage[] | null, who: Who, summary: string | null, expectedEntry: number, restore = false, from: number | null = null): Promise<SightingEditResult> {
  for (let attempt = 0; ; attempt++) {
    const initial = await sightingRow(db, id)
    if (!initial || initial.entry_id !== expectedEntry) return { ok: false, code: 'missing' }
    const mark = await revisionMark(db, initial.entry_id)
    if (await redacted(db, from)) return { ok: false, code: 'missing' }
    const sightings = await sightingRows(db, initial.entry_id)
    const current = sightings.find(sighting => sighting.id === id)
    if (!current) {
      if (attempt < 4) continue
      return { ok: false, code: 'conflict' }
    }
    if (current.rev !== baseRev) return { ok: false, code: 'conflict' }
    const entry = await getEntryRow(db, current.entry_id)
    if (!entry || current.hidden_at || await closedTo(db, entry, who.actor)) return { ok: false, code: 'missing' }
    if (entry.merged_into) return { ok: false, code: 'merged' }
    const rev = current.rev + 1
    const kept = media ?? current.media
    const fields = restore ? { ...sent, vias: heldPictures(sent.vias, current.vias) } : sent
    if (citesThisSite(fields, current)) return { ok: false, code: 'ownLink' }
    const claims = await claimRows(db, current.entry_id)
    if (losesProof(claims, sightings, sightings.map(sighting => sighting.id === id ? { ...sighting, ...fields, media: kept } : sighting))) return { ok: false, code: 'selfMade' }
    const rawCites = await rawCitesOfSighting(db, id)
    if (!restore) {
      const heldTargets = new Set(rawCites.map(cite => cite.sighting).filter((target): target is number => target !== null))
      const badCite = await validateCiteTargets(db, fields.cites ?? [], id, heldTargets)
      if (badCite) return { ok: false, code: badCite }
    } else if ((fields.cites ?? []).some(cite => cite.sighting === id)) {
      return { ok: false, code: 'citeSelf' }
    }
    const dates = await prepareDates(db, sightingDates([fields]))
    const source = await sourceOf(db, fields, dates.book)
    const hiddenTargets = new Set(rawCites.map(cite => cite.sighting).filter((target): target is number => target !== null && !current.cites.some(vis => vis.sighting === target)))
    const visibleEditedCites = hiddenTargets.size
      ? (fields.cites ?? []).flatMap(cite => {
          if (cite.sighting === null || !hiddenTargets.has(cite.sighting)) return [cite]
          return !blankCitation(cite) ? [{ ...cite, sighting: null }] : []
        })
      : fields.cites
    const index = await reindex(db, current.entry_id, entry, claims, sightings.map(s => s.id === id ? { ...s, ...fields, cites: visibleEditedCites, media: kept } : s), dates.book)
    const rawCiteSources = await db.prepare('SELECT DISTINCT source_id FROM sighting_cites WHERE sighting_id = ? AND source_id IS NOT NULL').bind(id).all<{ source_id: number }>()
    const oldSources = [current.source_id, ...current.vias.map(via => via.id), ...rawCiteSources.results.map(row => row.source_id)]
    try {
      await db.batch([
        checkMark(db, current.entry_id, mark, who),
        ...dates.save,
        ...source.statements,
        db.prepare(`UPDATE sightings SET source_id = ${SOURCE_ID}, ${OCCURRENCE_FIELDS.map(column => `${column} = ?`).join(', ')}, page_order = ?, char_order = ?, rev = ?, updated_at = ? WHERE id = ? AND entry_id = ? AND rev = ? AND hidden_at IS NULL AND EXISTS (SELECT 1 FROM entries WHERE id = sightings.entry_id AND (hidden_at IS NULL OR check_id IS NOT NULL AND removed_by IS NULL) AND merged_into IS NULL)`)
          .bind(source.hash, ...OCCURRENCE_FIELDS.map(field => fields[field] ?? null), pageOrderOf(fields.page), charOrderOf(kept), rev, now(), id, current.entry_id, baseRev),
        checkChanged(db, current.entry_id, who),
        db.prepare('DELETE FROM sighting_via_media WHERE sighting_id = ?').bind(id),
        db.prepare('DELETE FROM sighting_vias WHERE sighting_id = ?').bind(id),
        ...insertVias(db, id, source.vias),
        db.prepare('DELETE FROM sighting_cites WHERE sighting_id = ?').bind(id),
        ...insertCites(db, id, source.cites),
        ...sourceCitationsRefreshStatements(db, current.entry_id),
        // A source no sighting cites any more, as its work, as a via, or as a named older work, is not kept.
        ...[...new Set(oldSources)].filter(sourceId => sourceId !== null).map(sourceId => db.prepare('DELETE FROM sources WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM sightings WHERE source_id = ?1) AND NOT EXISTS (SELECT 1 FROM sighting_vias WHERE source_id = ?1) AND NOT EXISTS (SELECT 1 FROM sighting_cites WHERE source_id = ?1) AND NOT EXISTS (SELECT 1 FROM source_citation_edges WHERE citing_source_id = ?1) AND NOT EXISTS (SELECT 1 FROM source_citations WHERE citing_source_id = ?1) AND NOT EXISTS (SELECT 1 FROM source_citations WHERE cited_source_id = ?1) AND NOT EXISTS (SELECT 1 FROM source_aliases WHERE source_id = ?1) AND NOT EXISTS (SELECT 1 FROM source_alias_changes WHERE source_id = ?1) AND NOT EXISTS (SELECT 1 FROM source_archives WHERE source_id = ?1) AND NOT EXISTS (SELECT 1 FROM source_archive_changes WHERE source_id = ?1)').bind(sourceId)),
        ...(media ? [db.prepare('DELETE FROM sighting_media WHERE sighting_id = ?').bind(id), insertMedia(db, id, media)] : []),
        db.prepare('UPDATE entries SET updated_at = ? WHERE id = ?').bind(now(), current.entry_id),
        revision(db, who, { entry: current.entry_id, sighting: id, kind: 'sighting_edit', rev, snapshot: sightingSnapshot(fields, kept), summary }),
        ...index,
        recount(db, current.entry_id, oldSources),
        ...dates.reindex,
      ])
      return { ok: true, rev }
    } catch (error) {
      const latest = await sightingRow(db, id)
      if (!latest || latest.entry_id !== expectedEntry || latest.hidden_at) return { ok: false, code: 'missing' }
      const latestEntry = await getEntryRow(db, expectedEntry)
      if (!latestEntry || await closedTo(db, latestEntry, who.actor)) return { ok: false, code: 'missing' }
      if (latestEntry.merged_into) return { ok: false, code: 'merged' }
      if (latest.rev !== baseRev) return { ok: false, code: 'conflict' }
      if (attempt < 4 && await revisionMark(db, current.entry_id) !== mark) continue
      throw error
    }
  }
}

/** The fields an entry revision holds, or null when it is not one this app wrote. */
export function entryFieldsOf(raw: string): EntryFields | null {
  try {
    const value = JSON.parse(raw)
    if (!value || typeof value !== 'object' || Array.isArray(value) || !Array.isArray(value.claims)) return null
    for (const field of ['description', 'radical'] as const) if (typeof value[field] !== 'string' && value[field] != null) return null
    if (value.strokes != null && (!Number.isInteger(value.strokes) || value.strokes < 0 || value.strokes > STROKES_MAX)) return null
    const claims = parseClaims(value.claims)
    if (!claims) return null
    return { description: value.description ?? null, radical: value.radical ?? null, strokes: value.strokes ?? null, claims }
  } catch { return null }
}

// Any revision of a record's fields can be made current again; the journal gains a row and loses none.
export async function revertEntry(db: D1Database, id: number, revisionId: number, who: Who) {
  const old = await db.prepare(`SELECT snapshot, rev FROM revisions WHERE id = ? AND entry_id = ? AND sighting_id IS NULL AND redacted_at IS NULL AND kind IN ('create','edit','revert','merge','unmerge')`).bind(revisionId, id).first<{ snapshot: string; rev: number }>()
  const entry = await getEntryRow(db, id)
  const fields = old ? entryFieldsOf(old.snapshot) : null
  if (!old || !entry || !fields) return { ok: false as const, code: 'missing' as const }
  return editEntry(db, id, entry.rev, fields, who, `r${old.rev}`, 'revert', revisionId)
}

/** Tags a record as self-made, once its evidence shows it. */
export async function tagSelfMade(db: D1Database, id: number, who: Who) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const found = await getEntry(db, id)
    if (!found || found.entry.merged_into || isSelfMade(found.claims) || await closedTo(db, found.entry, who.actor)) return
    const fields = { ...snapshotOf(found.entry, ENTRY_FIELDS), claims: [...found.claims, newClaim('tag', SELF_MADE_TAG)] } as EntryFields
    if ((await editEntry(db, id, found.entry.rev, fields, who, null)).ok) return
  }
}

// A redacted revision keeps its row, author and time, and no longer says what the record held. The
// state a record or a sighting holds now is not a past one, and stays.
export async function redactRevision(db: D1Database, entry: number, revisionId: number, who: Who, summary: string | null) {
  const row = await db.prepare(`SELECT r.rev, r.kind, r.sighting_id, CASE WHEN r.sighting_id IS NULL THEN e.rev ELSE s.rev END AS current FROM revisions r JOIN entries e ON e.id = r.entry_id LEFT JOIN sightings s ON s.id = r.sighting_id WHERE r.id = ? AND r.entry_id = ? AND r.redacted_at IS NULL AND (r.kind IN ('create','edit','revert','merge','unmerge','sighting','sighting_edit') OR (r.kind = 'hide' AND r.summary IS NOT NULL))`).bind(revisionId, entry).first<{ rev: number; kind: string; sighting_id: number | null; current: number | null }>()
  if (!row || row.current === row.rev) return false
  // A merge is told in both journals with the same words, one row right after the other: the other copy loses them
  // too. The row of the record that stayed keeps its state, which is redacted by itself.
  const twin = row.kind !== 'merge' ? null : await db.prepare(`SELECT t.id, t.redacted_at, t.id < r.id AS source FROM revisions r JOIN revisions t ON t.kind = 'merge' AND t.sighting_id IS NULL
      AND ((t.id < r.id AND t.entry_id = json_extract(r.snapshot, '$.from') AND json_extract(t.snapshot, '$.into') = r.entry_id) OR (t.id > r.id AND t.entry_id = json_extract(r.snapshot, '$.into') AND json_extract(t.snapshot, '$.from') = r.entry_id))
    WHERE r.id = ? ORDER BY abs(t.id - r.id) LIMIT 1`).bind(revisionId).first<{ id: number; redacted_at: string | null; source: number }>()
  await db.batch([
    // A redacted merge still says which record it joined and what it gave, by key, so it can be undone, and a
    // redacted move which evidence went where.
    db.prepare(`UPDATE revisions SET snapshot = CASE WHEN kind = 'hide' THEN snapshot WHEN kind IN ('create','edit') AND json_extract(snapshot, '$.moved') IS NOT NULL THEN json_object('moved', json_extract(snapshot, '$.moved')) WHEN kind IN ('merge','unmerge') THEN json_object('from', json_extract(snapshot, '$.from'), 'into', json_extract(snapshot, '$.into'), 'added', json(json_extract(snapshot, '$.added')), 'scoped', json(json_extract(snapshot, '$.scoped')), 'filled', json(json_extract(snapshot, '$.filled')), 'dropped', json(json_extract(snapshot, '$.dropped'))) ELSE '{}' END, summary = NULL, redacted_at = ?, redacted_by = ? WHERE id = ?`).bind(now(), who.actor, revisionId),
    ...(!twin || twin.redacted_at ? [] : [twin.source ? db.prepare('UPDATE revisions SET summary = NULL, redacted_at = ?, redacted_by = ? WHERE id = ?').bind(now(), who.actor, twin.id) : db.prepare('UPDATE revisions SET summary = NULL WHERE id = ?').bind(twin.id)]),
    db.prepare('DELETE FROM date_readings WHERE transcription NOT IN (SELECT value FROM evidence_dates WHERE value IS NOT NULL)'),
    revision(db, who, { entry, sighting: row.sighting_id, kind: 'redact', rev: row.rev, snapshot: JSON.stringify({ revision: revisionId }), summary }),
  ])
  return true
}

export type MergeResult = { ok: true } | { ok: false; code: 'self' | 'order' | 'missing' | 'merged' | 'full' }

// A duplicate joins the record it repeats. Its sightings move there and its claims are joined to that
// record's; the duplicate keeps its own claims as they were, so parting the two gives each back its own.
export async function mergeEntry(db: D1Database, from: number, into: number, who: Who, summary: string | null): Promise<MergeResult> {
  if (from === into) return { ok: false, code: 'self' }
  if (from < into) return { ok: false, code: 'order' }
  for (let attempt = 0; ; attempt++) {
    const marks = [await revisionMark(db, from), await revisionMark(db, into)]
    const source = await getEntryRow(db, from), target = await getEntryRow(db, into)
    if (!source || source.hidden_at || !target || target.merged_into || target.hidden_at) return { ok: false, code: 'missing' }
    if (source.merged_into) return { ok: false, code: 'merged' }
    const [moving, staying] = [await sightingRows(db, from), await sightingRows(db, into)]
    if (moving.length + staying.length > SIGHTINGS_MAX) return { ok: false, code: 'full' }
    // A relation to either record, or to one merged into either before, would name the record itself once they are one.
    const pair = new Set([...await mergedParts(db, from), ...await mergedParts(db, into)])
    const between = relationsTo(await claimRows(db, into), pair)
    const joined = joinClaims(between.kept, relationsTo(await claimRows(db, from), pair).kept)
    // What the record that stays leaves unsaid, the duplicate may say.
    const filled = FILLED_FIELDS.filter(field => target[field] === null && source[field] !== null)
    const fields = { ...snapshotOf(target, ENTRY_FIELDS), ...snapshotOf(source, filled), claims: joined.claims } as EntryFields
    const rev = target.rev + 1, at = now()
    try {
      await db.batch([
        checkMark(db, from, marks[0], who),
        checkMark(db, into, marks[1], who),
        db.prepare(`UPDATE entries SET ${ENTRY_FIELDS.map(field => `${field} = ?`).join(', ')}, rev = ?, updated_at = ? WHERE id = ? AND rev = ? AND merged_into IS NULL AND hidden_at IS NULL`)
          .bind(...ENTRY_FIELDS.map(field => fields[field] ?? null), rev, at, into, target.rev),
        checkChanged(db, into, who),
        db.prepare('UPDATE entries SET merged_into = ?, updated_at = ? WHERE id = ? AND merged_into IS NULL AND hidden_at IS NULL').bind(into, at, from),
        checkChanged(db, from, who),
        db.prepare('UPDATE sightings SET entry_id = ? WHERE entry_id = ?').bind(into, from),
        db.prepare('UPDATE comments SET entry_id = ? WHERE entry_id = ?').bind(into, from),
        db.prepare('DELETE FROM claims WHERE entry_id = ?').bind(into),
        insertClaims(db, into, joined.claims),
        revision(db, who, { entry: from, kind: 'merge', rev: source.rev, snapshot: JSON.stringify({ into }), summary }),
        revision(db, who, { entry: into, kind: 'merge', rev, snapshot: JSON.stringify({ ...JSON.parse(entrySnapshot(fields)), from, added: joined.added, scoped: joined.scoped, filled, dropped: between.dropped.map(claim => claim.key) }), summary }),
        ...(source.import_id !== null ? [adjustImportCounts(db, source.import_id, -1, source.reviewed_at ? 0 : -1, !source.reviewed_at && source.postponed_at ? -1 : 0)] : []),
      ])
    } catch (error) {
      if (attempt < 4 && ((await revisionMark(db, from)) !== marks[0] || (await revisionMark(db, into)) !== marks[1])) continue
      throw error
    }
    await refresh(db, from)
    await refresh(db, into)
    return { ok: true }
  }
}

/** The duplicates that joined this record and can part from it. */
export async function mergedInto(db: D1Database, id: number) {
  const { results } = await db.prepare('SELECT id FROM entries WHERE merged_into = ? AND hidden_at IS NULL ORDER BY id LIMIT 200').bind(id).all<{ id: number }>()
  return results.map(row => row.id)
}

// Every record that was merged into this one, however far back, and the record itself.
const PARTS = 'WITH RECURSIVE part(id) AS (SELECT ?1 UNION SELECT e.id FROM entries e JOIN part ON e.merged_into = part.id)'
async function mergedParts(db: D1Database, id: number) {
  const { results } = await db.prepare(`${PARTS} SELECT id FROM part`).bind(id).all<{ id: number }>()
  return results.map(row => row.id)
}

// A record's claims as the last revision before `revisionId` that says what it held gives them. A redacted
// revision says nothing, and the one before it is read.
async function claimsBefore(db: D1Database, entry: number, revisionId: number) {
  const { results } = await db.prepare("SELECT snapshot FROM revisions WHERE entry_id = ? AND id < ? AND sighting_id IS NULL AND kind IN ('create','edit','revert','merge','unmerge') ORDER BY id DESC LIMIT 50").bind(entry, revisionId).all<{ snapshot: string }>()
  for (const row of results) { const fields = entryFieldsOf(row.snapshot); if (fields) return fields.claims }
  return []
}

/** The journal row of the removal or merge that last took a number out of use. */
export const retiredAt = async (db: D1Database, id: number) =>
  (await db.prepare("SELECT MAX(id) AS id FROM revisions WHERE entry_id = ? AND sighting_id IS NULL AND kind IN ('hide', 'merge')").bind(id).first<{ id: number | null }>())!.id

// Parting a duplicate from the record it joined: the sightings it brought go back with it, and the record
// that stayed loses what it held only by them.
// `expected` is the merge whoever allowed the change read, from `retiredAt`: one made since is another.
export async function unmergeEntry(db: D1Database, id: number, who: Who, expected?: number | null) {
  for (let attempt = 0; ; attempt++) {
    // The mark is read before the row, so a change to the row in between stops the batch.
    const own = await revisionMark(db, id)
    const entry = await getEntryRow(db, id)
    if (!entry?.merged_into) return false
    const into = entry.merged_into
    if (expected !== undefined && await retiredAt(db, id) !== expected) return false
    const marks = [own, await revisionMark(db, into)]
    const target = await getEntryRow(db, into)
    // A hidden record keeps what it holds out of sight, the duplicates that joined it too.
    if (!target || target.merged_into || target.hidden_at || entry.hidden_at) return false
    const { results: back } = await db.prepare(`${PARTS} SELECT id FROM sightings WHERE entry_id = ?2 AND first_entry IN (SELECT id FROM part)`).bind(id, into).all<{ id: number }>()
    // Every merge into the record says what it gave; a claim two duplicates gave leaves with the last of them.
    const { results: merges } = await db.prepare(`SELECT id, json_extract(snapshot, '$.from') AS source, json_extract(snapshot, '$.added') AS added, json_extract(snapshot, '$.scoped') AS scoped, json_extract(snapshot, '$.filled') AS filled, json_extract(snapshot, '$.dropped') AS dropped FROM revisions WHERE entry_id = ? AND kind = 'merge' ORDER BY id DESC LIMIT ${SIGHTINGS_MAX}`).bind(into).all<{ id: number; source: number | null; added: string | null; scoped: string | null; filled: string | null; dropped: string | null }>()
    const listed = (text: string | null): string[] => { try { const value: unknown = JSON.parse(text ?? '[]'); return Array.isArray(value) ? value.filter(item => typeof item === 'string') : [] } catch { return [] } }
    const { results: others } = await db.prepare(`SELECT k.entry_id, ${CLAIM_COLUMNS.map(column => `k.${column}`).join(', ')} FROM entries e JOIN claims k ON k.entry_id = e.id WHERE e.merged_into = ?1 AND e.id != ?2 ORDER BY k.entry_id, k.position LIMIT 5000`).bind(into, id).all<ClaimRow & { entry_id: number }>()
    const still = Object.values(Object.groupBy(others, row => row.entry_id)).map(rows => rows!.map(toClaim))
    const parted = partClaims(await claimRows(db, into), new Set(back.map(row => row.id)), { added: merges.flatMap(row => listed(row.added)), scoped: merges.flatMap(row => listed(row.scoped)) }, still)
    // The relations the record held to the duplicate come back with it, as the record held them before the merge,
    // resting on the evidence it still holds.
    const merge = merges.find(row => row.source === id)
    const dropped = new Set(listed(merge?.dropped ?? null))
    const before = merge && dropped.size ? (await claimsBefore(db, into, merge.id)).filter(claim => dropped.has(claim.key)) : []
    const gone = new Set(back.map(row => row.id))
    const { results: held } = await db.prepare('SELECT id FROM sightings WHERE entry_id = ?').bind(into).all<{ id: number }>()
    let claims = restoreClaims(parted, before, new Set(held.map(row => row.id).filter(sighting => !gone.has(sighting))))
    // A field the duplicate filled is emptied again unless it has been rewritten since.
    const filled = listed(merge?.filled ?? null)
    const emptied = Object.fromEntries(FILLED_FIELDS.flatMap(field => filled.includes(field) && entry[field] === target[field] ? [[field, null]] : []))
    // Shown as self-made only by the evidence that goes back, the record is tagged so no longer.
    const shown = await sightingRows(db, into)
    if (losesProof(claims, shown, shown.filter(sighting => !gone.has(sighting.id))))
      claims = claims.filter(claim => claim.kind !== 'tag' || claim.value !== SELF_MADE_TAG)
    const fields = { ...snapshotOf(target, ENTRY_FIELDS), ...emptied, claims } as EntryFields
    const rev = target.rev + 1, at = now()
    try {
      await db.batch([
        checkMark(db, id, marks[0], who),
        checkMark(db, into, marks[1], who),
        db.prepare(`UPDATE entries SET ${ENTRY_FIELDS.map(field => `${field} = ?`).join(', ')}, rev = ?, updated_at = ? WHERE id = ? AND rev = ? AND merged_into IS NULL`)
          .bind(...ENTRY_FIELDS.map(field => fields[field] ?? null), rev, at, into, target.rev),
        checkChanged(db, into, who),
        db.prepare('UPDATE entries SET merged_into = NULL, updated_at = ? WHERE id = ? AND merged_into = ?').bind(at, id, into),
        checkChanged(db, id, who),
        db.prepare(`${PARTS} UPDATE sightings SET entry_id = ?1 WHERE entry_id = ?2 AND first_entry IN (SELECT id FROM part)`).bind(id, into),
        db.prepare(`${PARTS} UPDATE comments SET entry_id = ?1 WHERE entry_id = ?2 AND first_entry IN (SELECT id FROM part)`).bind(id, into),
        // A comment written after the merge about evidence that goes back goes back with it.
        db.prepare('UPDATE comments SET entry_id = ?1 WHERE entry_id = ?2 AND sighting_id IN (SELECT id FROM sightings WHERE entry_id = ?1)').bind(id, into),
        db.prepare('DELETE FROM claims WHERE entry_id = ?').bind(into),
        insertClaims(db, into, claims),
        revision(db, who, { entry: id, kind: 'unmerge', rev: entry.rev, snapshot: JSON.stringify({ into }) }),
        revision(db, who, { entry: into, kind: 'unmerge', rev, snapshot: JSON.stringify({ ...JSON.parse(entrySnapshot(fields)), from: id }) }),
        ...(entry.import_id !== null ? [adjustImportCounts(db, entry.import_id, 1, entry.reviewed_at ? 0 : 1, !entry.reviewed_at && entry.postponed_at ? 1 : 0)] : []),
      ])
    } catch (error) {
      if (attempt < 4 && ((await revisionMark(db, id)) !== marks[0] || (await revisionMark(db, into)) !== marks[1])) continue
      throw error
    }
    await refresh(db, id)
    await refresh(db, into)
    return true
  }
}

/** Whether a sighting is the last its record shows, or the last a record merged into it brought: that record
 * would have none when the merge is undone. */
export function standsAlone(sightings: readonly Pick<Sighting, 'id' | 'first_entry' | 'hidden_at'>[], id: number) {
  const sighting = sightings.find(item => item.id === id)
  return !sightings.some(other => other.id !== id && !other.hidden_at && other.first_entry === sighting?.first_entry)
}

export type MoveResult = 'done' | 'missing' | 'merged' | 'conflict' | 'only' | 'same' | 'crowded' | 'selfMade'

// Moves a sighting to another record, with its history, its comments, its reports and the claims that rest
// on it alone. Both records say so in their journal. It is the other record's own from then on, so undoing
// a merge of the first does not bring it back, unless it has been moved back meanwhile. What the journal of
// a record merged into the first says of it stays there.
export async function moveSighting(db: D1Database, from: number, id: number, baseRev: number, into: number, who: Who, summary: string | null): Promise<MoveResult> {
  if (from === into) return 'same'
  const result = await relocate(db, from, id, baseRev, into, who, summary)
  return typeof result === 'string' ? result as MoveResult : 'done'
}

/** Moves a sighting to a record made for it in the same write, and answers that record. A record is made
 * only for a form no live record states: one that does is answered as `{ described }`, where the evidence
 * belongs. Tags are given on the record's page. */
export async function splitSighting(db: D1Database, from: number, id: number, baseRev: number, fields: EntryFields, who: Who, summary: string | null): Promise<{ id: number } | { described: number } | EvidenceError | 'checked' | Exclude<MoveResult, 'done' | 'same'>> {
  const described = await describedBy(db, fields.claims)
  if (described !== null) return { described }
  return relocate(db, from, id, baseRev, { ...fields, claims: mapSightings(fields.claims.filter(claim => claim.kind !== 'tag'), () => null) }, who, summary)
}

/** The first live record that states one of these descriptions or Unicode code points, or null. */
export async function describedBy(db: D1Database, claims: readonly Claim[]) {
  for (const claim of claims) {
    // A code is found however it was written, as the add form finds it.
    const char = claim.kind === 'encoding' && claim.data?.charset === 'unicode' ? encodedCharacter(claim.value) : null
    const [found] = claim.kind === 'ids' ? await claimedBy(db, 'ids', claim.value, 1) : char ? await encodedAs(db, char, 1) : []
    if (found) return found.id
  }
  return null
}

const nextEntry = async (db: D1Database) => ((await db.prepare(`SELECT ${ENTRY_SEQ} AS seq`).first<{ seq: number | null }>())?.seq ?? 0) + 1

async function relocate(db: D1Database, from: number, id: number, baseRev: number, to: number | EntryFields, who: Who, summary: string | null): Promise<{ id: number } | EvidenceError | 'checked' | Exclude<MoveResult, 'done' | 'same'>> {
  for (let attempt = 0; ; attempt++) {
    // A new record takes the next number. Another one made meanwhile has it, and the write starts over.
    const made = typeof to === 'number' ? null : to
    const into = typeof to === 'number' ? to : await nextEntry(db)
    const marks = [await revisionMark(db, from), await revisionMark(db, into)]
    const source = await getEntryRow(db, from)
    const target = made ? { ...snapshotOf(made, ENTRY_FIELDS), id: into, rev: 0, check_id: null, import_id: null, reviewed_at: null, reviewed_by: null, review_rev: 0, merged_into: null, hidden_at: null } as unknown as Entry : await getEntryRow(db, into)
    if (!source || source.hidden_at || !target || target.hidden_at) return 'missing'
    if (source.merged_into || target.merged_into) return 'merged'
    const [leaving, staying] = [await sightingRows(db, from), made ? [] : await sightingRows(db, into)]
    const sighting = leaving.find(item => item.id === id)
    if (!sighting || sighting.hidden_at) return 'missing'
    if (sighting.rev !== baseRev) return 'conflict'
    if (standsAlone(leaving, id)) return 'only'
    if (staying.length >= SIGHTINGS_MAX) return 'crowded'
    if (losesProof(await claimRows(db, from), leaving, leaving.filter(item => item.id !== id))) return 'selfMade'
    // Old evidence that only names a place may still be told apart; a link that is no source makes no record.
    const unsourced = made && citesEvidence(sighting) && evidenceError([sighting], [sighting.media.length > 0], made.claims)
    if (unsourced) return unsourced.error
    const past = (entry: number, way: 'from' | 'to') => db.prepare(`SELECT json_extract(snapshot, '$.moved') AS moved FROM revisions WHERE entry_id = ? AND kind IN ('create','edit') AND json_extract(snapshot, '$.moved.sighting') = ? AND json_extract(snapshot, '$.moved.${way}') IS NOT NULL ORDER BY id DESC LIMIT 1`).bind(entry, id)
    const [came, went] = (await db.batch<{ moved: string }>([past(from, 'from'), past(into, 'to')])).map(({ results }) => results[0] ? JSON.parse(results[0].moved) as Partial<Brought> & { first?: number } : null)
    // Moved back, it is again the part of the record it was.
    const { results: parts } = await db.prepare(`${PARTS} SELECT id FROM part`).bind(into).all<{ id: number }>()
    const first = parts.some(part => part.id === went?.first) ? went!.first! : into
    const claims = moveClaims(await claimRows(db, from), made ? made.claims : await claimRows(db, into), id, into, { added: came?.added ?? [], joined: came?.joined ?? [] })
    const left = leaving.filter(item => item.id !== id), held = [...staying, { ...sighting, entry_id: into, first_entry: first }].sort((a, b) => a.id - b.id)
    const at = now()
    const [fromComments, intoComments] = await Promise.all([
      db.prepare('SELECT sighting_id, body FROM comments WHERE entry_id = ? AND hidden_at IS NULL ORDER BY id').bind(from).all<{ sighting_id: number | null; body: string }>(),
      made ? Promise.resolve({ results: [] as { sighting_id: number | null; body: string }[] }) : db.prepare('SELECT sighting_id, body FROM comments WHERE entry_id = ? AND hidden_at IS NULL ORDER BY id').bind(into).all<{ sighting_id: number | null; body: string }>(),
    ])
    const movedComments = fromComments.results.filter(comment => comment.sighting_id === id).map(comment => comment.body)
    const leftComments = fromComments.results.filter(comment => comment.sighting_id !== id).map(comment => comment.body)
    const heldComments = [...intoComments.results.map(comment => comment.body), ...movedComments]
    const indexes = [...await reindex(db, from, source, claims.from, left, undefined, leftComments), ...await reindex(db, into, target, claims.into, held, undefined, heldComments)]
    const write = (entry: Entry, said: Claim[], moved: { sighting: number; to?: number; from?: number; first?: number } & Partial<Brought>) => [
      db.prepare('UPDATE entries SET rev = rev + 1, updated_at = ? WHERE id = ? AND rev = ? AND merged_into IS NULL AND hidden_at IS NULL').bind(at, entry.id, entry.rev),
      checkChanged(db, entry.id, who),
      db.prepare('DELETE FROM claims WHERE entry_id = ?').bind(entry.id),
      insertClaims(db, entry.id, said),
      revision(db, who, { entry: entry.id, kind: entry.rev ? 'edit' : 'create', rev: entry.rev + 1, snapshot: JSON.stringify({ ...JSON.parse(entrySnapshot({ ...snapshotOf(entry, ENTRY_FIELDS), claims: said } as EntryFields)), moved }), summary }),
    ]
    const told = write(source, claims.from, { sighting: id, to: into, first: sighting.first_entry })
    try {
      await db.batch([
        checkMark(db, from, marks[0], who),
        checkMark(db, into, marks[1], who),
        ...(made ? [underCheck(db, who, null), ...tagsMade(db, tagsNamed(made.claims), who)] : []),
        // The making of a record tells no one, so the first record tells of the move while the evidence is still its own.
        ...(made ? [
          db.prepare(`INSERT INTO entries(id, rev, ${ENTRY_FIELDS.join(', ')}, created_by, created_at, updated_at) VALUES(?, 0, ${ENTRY_FIELDS.map(() => '?').join(', ')}, ?, ?, ?)`).bind(into, ...ENTRY_FIELDS.map(field => made[field] ?? null), who.actor, at, at),
          ...told,
        ] : []),
        db.prepare('UPDATE sightings SET entry_id = ?, first_entry = ?, updated_at = ? WHERE id = ? AND entry_id = ? AND rev = ? AND hidden_at IS NULL').bind(into, first, at, id, from, baseRev),
        checkChanged(db, from, who),
        db.prepare('UPDATE revisions SET entry_id = ? WHERE entry_id = ? AND sighting_id = ?').bind(into, from, id),
        db.prepare('UPDATE comments SET entry_id = ?, first_entry = ? WHERE entry_id = ? AND sighting_id = ?').bind(into, first, from, id),
        db.prepare('UPDATE reports SET entry_id = ? WHERE sighting_id = ?').bind(into, id),
        // A record merged into the first keeps its own claims for an undo; they cannot rest on it either.
        db.prepare(`${PARTS} UPDATE claims SET sightings = (SELECT json_group_array(value) FROM json_each(claims.sightings) WHERE value != ?2) WHERE entry_id IN (SELECT id FROM part WHERE id != ?1) AND EXISTS (SELECT 1 FROM json_each(claims.sightings) WHERE value = ?2)`).bind(from, id),
        ...(made ? [] : told),
        ...write(target, claims.into, { sighting: id, from, ...claims.brought }),
        ...indexes,
        recount(db, from, [sighting.source_id, ...sighting.vias.map(via => via.id), ...sighting.cites.map(cite => cite.source_id)]),
        recount(db, into),
        ...sourceCitationsRefreshStatements(db, from),
        ...sourceCitationsRefreshStatements(db, into),
      ])
      return { id: into }
    } catch (error) {
      const overtaken = (await revisionMark(db, from)) !== marks[0] || (await revisionMark(db, into)) !== marks[1] || (made && await nextEntry(db) !== into)
      if (overtaken && attempt < 4) continue
      // A check that began meanwhile stops the making of a record too.
      if (made) {
        if (await runningCheck(db, who.actor) !== null) return 'checked'
        if (overtaken) return 'conflict'
        if (error instanceof Error && /CHECK constraint failed/.test(error.message)) return 'checked'
      }
      throw error
    }
  }
}

type Visibility = { hidden: boolean; removed?: boolean; reason?: RetireReason; /** Keeps what the record held from all who could not see it before. */ unseen?: boolean }
export type RemoveResult = 'done' | 'missing' | 'merged' | 'conflict' | 'only' | 'selfMade'
export type RetireResult = 'done' | 'missing' | 'merged' | 'conflict' | 'reason'

// Hides a record or a sighting, or shows it again. `refuse` reads what the change would be made to, and
// its answer ends the change instead.
async function setVisible<R>(db: D1Database, target: { entry: number; sighting?: number | null }, { hidden, removed = false, reason, unseen = false }: Visibility, who: Who, summary: string | null,
  refuse: (entry: Entry | null, sighting: Sighting | null, sightings: Sighting[], mark: number) => R | null | Promise<R | null>, also: readonly D1PreparedStatement[] = []): Promise<R | 'done'> {
  for (let attempt = 0; ; attempt++) {
    const mark = await revisionMark(db, target.entry)
    const entry = await getEntryRow(db, target.entry)
    const sightings = await sightingRows(db, target.entry, false, !hidden && target.sighting == null)
    const sighting = target.sighting != null ? sightings.find(s => s.id === target.sighting) ?? null : null
    const refused = await refuse(entry, sighting, sightings, mark)
    if (refused !== null || !entry) return refused ?? 'done'
    const at = hidden ? now() : null
    let nextSightings: SightingState[] = sighting ? sightings.map(s => s.id === sighting.id ? { ...s, hidden_at: at } : s) : sightings
    if (sighting) {
      const siblingIds = sightings.filter(s => !s.hidden_at && s.id !== sighting.id).map(s => s.id)
      if (siblingIds.length) {
        const rawBySibling = await rawCitesOfSightings(db, siblingIds)
        nextSightings = sightings.map(s => {
          if (s.id === sighting.id) return { ...s, hidden_at: at }
          if (s.hidden_at) return s
          const rawList = rawBySibling.get(s.id) ?? []
          if (!rawList.some(cite => cite.sighting === sighting.id)) return s
          const updatedCites: Cite[] = []
          for (const rawCite of rawList) {
            if (rawCite.sighting === sighting.id) {
              if (!hidden) updatedCites.push(rawCite)
              else if (!blankCitation(rawCite)) updatedCites.push({ ...rawCite, sighting: null })
              else if (removed) updatedCites.push(rawCite)
            } else {
              const kept = s.cites.find(c => c.sighting === rawCite.sighting && c.kind === rawCite.kind && citationKey(c) === citationKey(rawCite))
              if (kept) updatedCites.push(kept)
            }
          }
          return { ...s, cites: updatedCites }
        })
      }
    }
    const claims = await claimRows(db, target.entry)
    const index = await reindex(db, target.entry,
      sighting ? entry : { ...entry, hidden_at: at }, claims,
      nextSightings)
    const update = sighting
      ? db.prepare('UPDATE sightings SET hidden_at = ?, removed_by = ? WHERE id = ? AND entry_id = ?').bind(at, removed && hidden ? who.actor : null, sighting.id, target.entry)
      : db.prepare('UPDATE entries SET hidden_at = ?, removed_by = ?, check_id = CASE WHEN ? THEN check_id END WHERE id = ?').bind(at, removed && hidden ? who.actor : null, Number(unseen), target.entry)
    try {
      await db.batch([
        checkMark(db, target.entry, mark, who), update,
        // What the record's page shows changed, so its time of change moves too.
        db.prepare('UPDATE entries SET updated_at = ? WHERE id = ?').bind(now(), target.entry),
        checkChanged(db, target.entry, who),
        revision(db, who, { entry: target.entry, sighting: target.sighting, kind: hidden ? 'hide' : 'unhide', rev: 0, snapshot: JSON.stringify(removed ? { removed: true, reason } : {}), summary }),
        ...also,
        // First shown now: its tags are made with it, as its contributor's.
        ...(!sighting && !hidden && entry.check_id !== null ? tagsMade(db, tagsNamed(claims), { actor: entry.created_by }) : []),
        ...(!sighting && isWaiting(entry) ? [db.prepare('UPDATE checks SET waiting = waiting - 1 WHERE id = ?').bind(entry.check_id)] : []),
        ...index,
        recount(db, target.entry),
        ...sourceCitationsRefreshStatements(db, target.entry),
        ...(!sighting && entry.import_id !== null && !entry.merged_into && Boolean(entry.hidden_at) !== hidden
          ? [adjustImportCounts(db, entry.import_id, hidden ? -1 : 1, entry.reviewed_at ? 0 : hidden ? -1 : 1, !entry.reviewed_at && entry.postponed_at ? (hidden ? -1 : 1) : 0)]
          : []),
      ])
      return 'done'
    } catch (error) {
      if (attempt < 4 && await revisionMark(db, target.entry) !== mark) continue
      throw error
    }
  }
}

// A moderator's hide takes over a removal, so that only a moderator shows the record or sighting again.
export async function setHidden(db: D1Database, target: { entry: number; sighting?: number | null }, hidden: boolean, who: Who, summary: string | null) {
  return await setVisible(db, target, { hidden }, who, summary, (entry, sighting) => {
    if (!entry || (target.sighting != null && !sighting)) return 'missing' as const
    // A record that waits is shown by settling it, which its check counts.
    if (!sighting && !hidden && isWaiting(entry)) return 'missing' as const
    const now = sighting ? sighting.hidden_at : entry.hidden_at
    const wasRemoved = sighting ? sighting.removed_by : entry.removed_by
    return Boolean(now) === hidden && !(hidden && wasRemoved) ? 'same' as const : null
  }) !== 'missing'
}

// Retires a record's number: the record leaves the catalogue and keeps its permanent code, pictures (out of
// public reach) and history. Its reason stands on the page of the number, and `other` needs words. Callers ask `retiring` first.
export async function removeEntry(db: D1Database, id: number, baseRev: number, who: Who, reason: RetireReason, note: string | null, expectedMark?: number): Promise<RetireResult> {
  const result = await setVisible(db, { entry: id }, { hidden: true, removed: true, reason }, who, note, (entry, _sighting, _sightings, mark) => {
    if (reason === 'other' && !note?.trim()) return 'reason' as const
    if (!entry || entry.hidden_at) return 'missing' as const
    if (entry.merged_into) return 'merged' as const
    return entry.rev === baseRev && (expectedMark === undefined || mark === expectedMark) ? null : 'conflict' as const
  })
  const creator = result === 'done' && isSourceless(reason) ? (await getEntryRow(db, id))?.created_by : null
  if (creator) await gather(db, creator)
  return result
}

/** Settles a record that waits for a moderator: shown, or its number retired with a reason and what it held kept unseen. The
 * check counts the records shown one after the other and ends at `ends`. A record changed after `version` stays as it is. */
export async function settleWaiting(db: D1Database, id: number, check: number, version: number, who: Who, verdict: { pass: true; ends: number } | { pass: false; reason: RetireReason; note: string | null }): Promise<RetireResult> {
  const refuse = async (entry: Entry | null) => {
    if (!verdict.pass && verdict.reason === 'other' && !verdict.note?.trim()) return 'reason' as const
    if (!entry || entry.check_id !== check || !isWaiting(entry)) return 'missing' as const
    return (await db.prepare('SELECT max(id) AS id FROM revisions WHERE entry_id = ?').bind(id).first<{ id: number }>())!.id === version ? null : 'conflict' as const
  }
  return setVisible(db, { entry: id }, verdict.pass ? { hidden: false } : { hidden: true, removed: true, reason: verdict.reason, unseen: true }, who, verdict.pass ? null : verdict.note, refuse, [verdict.pass
    ? db.prepare('UPDATE checks SET streak = streak + 1, ended_at = CASE WHEN streak + 1 >= ?2 THEN ?3 END WHERE id = ?1 AND ended_at IS NULL').bind(check, verdict.ends, now())
    : db.prepare('UPDATE checks SET streak = 0 WHERE id = ? AND ended_at IS NULL').bind(check)])
}

/** Puts a contributor-removed record back into the catalogue. One a moderator hid stays hidden. `expected` is
 * the removal whoever allowed the change read, from `retiredAt`: one made since is another. */
export async function putBackEntry(db: D1Database, id: number, who: Who, expected?: number | null): Promise<RemoveResult> {
  const result: RemoveResult = await setVisible(db, { entry: id }, { hidden: false, removed: true }, who, null, async entry => {
    // What a moderator did not pass was never shown, so only a moderator shows it.
    if (!entry || !entry.hidden_at || !entry.removed_by || entry.check_id !== null && !await isModerator(db, who.actor)) return 'missing' as const
    if (entry.merged_into) return 'merged' as const
    return expected === undefined || await retiredAt(db, id) === expected ? null : 'conflict' as const
  })
  if (result === 'done') await db.prepare('UPDATE reports SET resolved_at = ?, resolved_by = ? WHERE entry_id = ? AND put_back = 1 AND resolved_at IS NULL AND EXISTS (SELECT 1 FROM entries WHERE id = reports.entry_id AND hidden_at IS NULL)').bind(now(), who.actor, id).run()
  return result
}

// Takes a sighting off its record. A record keeps at least one, so its last is moved or edited instead.
export const removeSighting = (db: D1Database, entryId: number, id: number, baseRev: number, who: Who, summary: string | null): Promise<RemoveResult> =>
  setVisible(db, { entry: entryId, sighting: id }, { hidden: true, removed: true }, who, summary, async (entry, sighting, sightings) => {
    if (!entry || !sighting || sighting.hidden_at || await closedTo(db, entry, who.actor)) return 'missing' as const
    if (entry.merged_into) return 'merged' as const
    if (sighting.rev !== baseRev) return 'conflict' as const
    const left = sightings.filter(other => other.id !== id && !other.hidden_at)
    if (!left.length) return 'only' as const
    return losesProof(await claimRows(db, entryId), sightings, left) ? 'selfMade' as const : null
  })

/** Puts a removed sighting back on its record. One a moderator hid stays hidden. */
export const putBackSighting = (db: D1Database, entryId: number, id: number, who: Who): Promise<RemoveResult> =>
  setVisible(db, { entry: entryId, sighting: id }, { hidden: false, removed: true }, who, null, async (entry, sighting) => {
    if (!entry || !sighting?.hidden_at || !sighting.removed_by || await closedTo(db, entry, who.actor)) return 'missing' as const
    return entry.merged_into ? 'merged' as const : null
  })

/** Brings one record's tags, counts and summary up to date from what it holds. */
export async function refresh(db: D1Database, id: number) {
  for (let attempt = 0; ; attempt++) {
    const mark = await revisionMark(db, id)
    try {
      await withDateIndex(db, async guard => {
        const entry = await getEntryRow(db, id)
        if (entry) await db.batch([guard, checkMark(db, id, mark, { actor: entry.created_by, ip: null }), ...await reindex(db, id, entry, await claimRows(db, id), await sightingRows(db, id)), recount(db, id), ...sourceCitationsRefreshStatements(db, id)])
      })
      return
    } catch (error) {
      if (attempt >= 4 || await revisionMark(db, id) === mark) throw error
    }
  }
}

// Evidence that moved while its form was open is reported where it is now.
// `removal` is the reason a report gives for retiring the record's number, `mergeWith` the record it repeats.
export async function report(db: D1Database, target: { entry: number; sighting?: number | null }, reason: string, reporter: string, { removal = null, mergeWith = null }: { removal?: RetireReason | null; mergeWith?: number | null } = {}) {
  await db.prepare('INSERT INTO reports(entry_id, sighting_id, reason, reporter, at, removal, merge_with) VALUES(COALESCE((SELECT entry_id FROM sightings WHERE id = ?2), ?1), ?2, ?3, ?4, ?5, ?6, ?7)').bind(target.entry, target.sighting ?? null, reason, reporter, now(), removal, mergeWith).run()
}

export async function resolveReport(db: D1Database, id: number, by: string) {
  return Boolean(await db.prepare('UPDATE reports SET resolved_at = ?, resolved_by = ? WHERE id = ? AND resolved_at IS NULL RETURNING id').bind(now(), by, id).first())
}

// ---------- Reads ----------

export const SIGHTINGS_MAX = 200
const CITATION_COLUMNS = CITATION_FIELDS.map(field => `c.${field}`).join(', ')
const CITATION = 'LEFT JOIN sources c ON c.id = s.source_id'

export const getEntryRow = (db: D1Database, id: number) => db.prepare('SELECT * FROM entries WHERE id = ?').bind(id).first<Entry>()

type ClaimRow = { key: string; kind: string; value: string; data: string | null; sightings: string; under: string }
const toClaim = (row: ClaimRow): Claim => ({ key: row.key, kind: row.kind as Claim['kind'], value: row.value, data: row.data ? JSON.parse(row.data) : null, sightings: JSON.parse(row.sightings), under: JSON.parse(row.under) })
export const claimRows = async (db: D1Database, id: number) => (await db.prepare(`SELECT ${CLAIM_COLUMNS.join(', ')} FROM claims WHERE entry_id = ? ORDER BY position`).bind(id).all<ClaimRow>()).results.map(toClaim)

type MediaRow = StoredImage & { sighting_id: number }
function withMedia<T extends { id: number }>(sightings: T[], media: MediaRow[]) {
  const found = new Map<number, StoredImage[]>()
  for (const { sighting_id, ...image } of media) found.set(sighting_id, [...(found.get(sighting_id) ?? []), image])
  return sightings.map(sighting => ({ ...sighting, media: found.get(sighting.id) ?? [] }))
}
type ViaRow = Omit<Via, 'pictures'> & { id: number; sighting_id: number; position: number; pictures: string }
// A sighting's vias in chain order; the queries leave the order of a sighting's few rows to here.
function withVias<T extends { id: number }>(sightings: T[], vias: ViaRow[]) {
  const found = new Map<number, (Via & { id: number })[]>()
  for (const { sighting_id, position: _, pictures, ...via } of [...vias].sort((a, b) => a.sighting_id - b.sighting_id || a.position - b.position)) {
    found.set(sighting_id, [...(found.get(sighting_id) ?? []), pictures === '[]' ? via : { ...via, pictures: JSON.parse(pictures) as ViaPicture[] }])
  }
  return sightings.map(sighting => ({ ...sighting, vias: found.get(sighting.id) ?? [] }))
}
// Each via reads its few pictures by their key, which is the order they are in.
const VIA_PICTURES = `(SELECT json_group_array(json_object(${VIA_IMAGE_FIELDS.map(field => `'${field}', x.${field}`).join(', ')})) FROM sighting_via_media x WHERE x.sighting_id = v.sighting_id AND x.via_position = v.position)`
const VIA_COLUMNS = `v.sighting_id, v.position, v.quote, v.source_id AS id, ${CITATION_FIELDS.map(field => `c.${field}`).join(', ')}, ${VIA_PICTURES} AS pictures`
// D1 bounds a statement to 100 parameters; a chain read names its sightings in chunks of this size.
const VIA_READ = 90
// The whole chains of the sightings named, read by the key of `sighting_vias` in one batch.
async function viasOfSightings(db: D1Database, ids: readonly number[]) {
  if (!ids.length) return []
  const chunks: number[][] = []
  for (let at = 0; at < ids.length; at += VIA_READ) chunks.push(ids.slice(at, at + VIA_READ))
  return (await db.batch(chunks.map(chunk => db.prepare(`SELECT ${VIA_COLUMNS} FROM sighting_vias v JOIN sources c ON c.id = v.source_id WHERE v.sighting_id IN (${chunk.map(() => '?').join(', ')}) ORDER BY v.sighting_id, v.position`).bind(...chunk)))).flatMap(result => result.results as ViaRow[])
}
// Only the sightings `sightingRows` reads, so a merged record past SIGHTINGS_MAX costs no more.
const VIAS_OF_ENTRY = `SELECT ${VIA_COLUMNS} FROM sightings s JOIN sighting_vias v ON v.sighting_id = s.id JOIN sources c ON c.id = v.source_id WHERE s.entry_id = ?1 AND s.id <= COALESCE((SELECT id FROM sightings WHERE entry_id = ?1 ORDER BY id LIMIT 1 OFFSET ${SIGHTINGS_MAX - 1}), ${Number.MAX_SAFE_INTEGER}) ORDER BY s.id`
const MEDIA_OF_ENTRY = `SELECT x.sighting_id, ${IMAGE_FIELDS.map(field => `x.${field}`).join(', ')} FROM sightings s JOIN sighting_media x ON x.sighting_id = s.id WHERE s.entry_id = ? ORDER BY x.sighting_id, x.position`

const CITE_ROW_COLUMNS = `sc.sighting_id, sc.position, sc.kind, sc.source_id, sc.cited_id, sc.quote, sc.note,
  ${CITATION_FIELDS.map(field => `ns.${field}`).join(', ')},
  cs.entry_id AS t_entry_id, cs.place AS t_place, ${datingOriginal('cs')} AS t_original_date,
  cs.hidden_at AS t_hidden_at, cs.source_id AS t_source_id,
  ce.hidden_at AS te_hidden_at, ce.merged_into AS te_merged_into,
  ${CITATION_FIELDS.map(field => `csrc.${field} AS t_${field}`).join(', ')},
  (SELECT x.thumb_key FROM sighting_media x WHERE x.sighting_id = cs.id ORDER BY x.position LIMIT 1) AS t_thumb_key`
const CITE_JOINS = `LEFT JOIN sources ns ON ns.id = sc.source_id LEFT JOIN sightings cs ON cs.id = sc.cited_id LEFT JOIN entries ce ON ce.id = cs.entry_id LEFT JOIN sources csrc ON csrc.id = cs.source_id`
const CITES_OF_ENTRY = `SELECT ${CITE_ROW_COLUMNS} FROM sightings s JOIN sighting_cites sc ON sc.sighting_id = s.id ${CITE_JOINS} WHERE s.entry_id = ?1 AND s.id <= COALESCE((SELECT id FROM sightings WHERE entry_id = ?1 ORDER BY id LIMIT 1 OFFSET ${SIGHTINGS_MAX - 1}), ${Number.MAX_SAFE_INTEGER}) ORDER BY s.id`
async function citesOfSightings(db: D1Database, ids: readonly number[]) {
  if (!ids.length) return []
  const chunks: number[][] = []
  for (let at = 0; at < ids.length; at += VIA_READ) chunks.push(ids.slice(at, at + VIA_READ))
  return (await db.batch(chunks.map(chunk => db.prepare(`SELECT ${CITE_ROW_COLUMNS} FROM sighting_cites sc ${CITE_JOINS} WHERE sc.sighting_id IN (${chunk.map(() => '?').join(', ')})`).bind(...chunk)))).flatMap(result => result.results as CiteQueryRow[])
}
const CITED_BY_MAX = 60
const CITED_BY_COLUMNS = `sc.cited_id AS target_id, sc.sighting_id, sc.position, sc.kind, sc.quote, sc.note, s.entry_id, s.place, ${datingOriginal('s')} AS original_date, c.title, c.author, c.report_date, (SELECT x.thumb_key FROM sighting_media x WHERE x.sighting_id = s.id ORDER BY x.position LIMIT 1) AS thumb_key`
const CITED_BY_OF_ENTRY = `SELECT ${CITED_BY_COLUMNS} FROM sightings t JOIN sighting_cites sc INDEXED BY sighting_cites_by_cited ON sc.cited_id = t.id JOIN sightings s ON s.id = sc.sighting_id JOIN entries e ON e.id = s.entry_id LEFT JOIN sources c ON c.id = s.source_id WHERE t.entry_id = ?1 AND t.hidden_at IS NULL AND s.hidden_at IS NULL AND ${LIVE} AND t.id <= COALESCE((SELECT id FROM sightings WHERE entry_id = ?1 ORDER BY id LIMIT 1 OFFSET ${SIGHTINGS_MAX - 1}), ${Number.MAX_SAFE_INTEGER}) ORDER BY t.id LIMIT ${CITED_BY_MAX}`

type CiteQueryRow = Citation & {
  sighting_id: number; position: number; kind: CiteKind; source_id: number | null; cited_id: number | null; quote: string | null; note: string | null
  t_entry_id: number | null; t_place: string | null; t_original_date: string | null; t_hidden_at: string | null; t_removed_by?: string | null; t_source_id: number | null
  te_hidden_at: string | null; te_merged_into: number | null
  t_url: string | null; t_title: string | null; t_author: string | null; t_publisher: string | null; t_report_date: string | null; t_container: string | null; t_source_kind: string | null
  t_thumb_key: string | null
}
type CitedByRow = InboundCite & { target_id: number }

// Lazy lookup of `removed_by` only when a hidden target without own `source_id` exists, keeping pre-0051 test schemas working.
// Chunked below D1's 100-parameter limit for multi-hop stemma walks.
async function fillRemovedBy(db: D1Database, rows: CiteQueryRow[]): Promise<CiteQueryRow[]> {
  const hiddenIds = [...new Set(rows.filter(row => row.cited_id !== null && row.source_id === null && row.t_hidden_at !== null && row.te_hidden_at === null && row.te_merged_into === null).map(row => row.cited_id!))]
  if (!hiddenIds.length) return rows
  const byId = new Map<number, string | null>()
  for (let i = 0; i < hiddenIds.length; i += 80) {
    const chunk = hiddenIds.slice(i, i + 80)
    const { results } = await db.prepare(`SELECT id, removed_by FROM sightings WHERE id IN (${chunk.map(() => '?').join(', ')})`).bind(...chunk).all<{ id: number; removed_by: string | null }>()
    for (const row of results) byId.set(row.id, row.removed_by)
  }
  return rows.map(row => row.cited_id !== null && byId.has(row.cited_id) ? { ...row, t_removed_by: byId.get(row.cited_id)! } : row)
}

// Resolves a stored `sighting_cites` row without mutating stored edges:
// visible witness -> witness; own named source -> unseen stub; user-removed target in live entry -> removed stub; moderator-hidden -> suppressed.
function resolveCiteRow(row: CiteQueryRow): ResolvedCite | null {
  const targetLive = row.cited_id !== null && row.t_entry_id !== null && row.te_hidden_at === null && row.te_merged_into === null
  const ownCitation = snapshotOf(row, CITATION_FIELDS) as Citation
  if (targetLive && row.t_hidden_at === null) {
    return {
      kind: row.kind, sighting: row.cited_id, ...ownCitation, quote: row.quote, note: row.note,
      source_id: row.source_id, status: 'witness',
      target: { id: row.cited_id!, entry_id: row.t_entry_id!, title: row.t_title, place: row.t_place ?? '', author: row.t_author, report_date: row.t_report_date, original_date: row.t_original_date, thumb_key: row.t_thumb_key },
    }
  }
  if (row.source_id !== null) {
    return {
      kind: row.kind, sighting: null, ...ownCitation, quote: row.quote, note: row.note,
      source_id: row.source_id, status: 'unseen', target: null,
    }
  }
  if (targetLive && row.t_hidden_at !== null && Boolean(row.t_removed_by)) {
    return {
      kind: row.kind, sighting: row.cited_id,
      ...ownCitation,
      quote: row.quote, note: row.note, source_id: row.source_id, status: 'removed',
      target: { id: row.cited_id!, entry_id: row.t_entry_id!, title: row.t_title, place: row.t_place ?? '', author: row.t_author, report_date: row.t_report_date, original_date: row.t_original_date, thumb_key: null, removed: true },
    }
  }
  return null
}

function withCites<T extends { id: number }>(sightings: T[], rows: CiteQueryRow[]) {
  const found = new Map<number, ResolvedCite[]>()
  for (const row of [...rows].sort((a, b) => a.sighting_id - b.sighting_id || a.position - b.position)) {
    const resolved = resolveCiteRow(row)
    if (resolved) found.set(row.sighting_id, [...(found.get(row.sighting_id) ?? []), resolved])
  }
  return sightings.map(sighting => ({ ...sighting, cites: found.get(sighting.id) ?? [] }))
}

function withCitedBy<T extends { id: number }>(sightings: T[], rows: CitedByRow[]) {
  const found = new Map<number, InboundCite[]>()
  for (const { target_id, ...inbound } of [...rows].sort((a, b) => a.target_id - b.target_id || a.sighting_id - b.sighting_id || a.position - b.position)) {
    found.set(target_id, [...(found.get(target_id) ?? []), inbound])
  }
  return sightings.map(sighting => ({ ...sighting, cited_by: found.get(sighting.id) ?? [] }))
}

export async function rawCitesOfSighting(db: D1Database, sightingId: number): Promise<Cite[]> {
  const { results } = await db.prepare(`SELECT sc.kind, sc.cited_id AS sighting, sc.quote, sc.note, ${CITATION_FIELDS.map(field => `c.${field}`).join(', ')} FROM sighting_cites sc LEFT JOIN sources c ON c.id = sc.source_id WHERE sc.sighting_id = ? ORDER BY sc.position`).bind(sightingId).all<Cite>()
  return results
}

export async function rawCitesOfSightings(db: D1Database, sightingIds: readonly number[]): Promise<Map<number, Cite[]>> {
  const map = new Map<number, Cite[]>()
  if (!sightingIds.length) return map
  const { results } = await db.prepare(
    `SELECT sc.sighting_id, sc.kind, sc.cited_id AS sighting, sc.quote, sc.note, ${CITATION_FIELDS.map(field => `c.${field}`).join(', ')}
     FROM sighting_cites sc
     LEFT JOIN sources c ON c.id = sc.source_id
     WHERE sc.sighting_id IN (SELECT value FROM json_each(?))
     ORDER BY sc.sighting_id, sc.position`,
  ).bind(JSON.stringify(sightingIds)).all<Cite & { sighting_id: number }>()
  for (const row of results) {
    const { sighting_id, ...cite } = row
    const list = map.get(sighting_id) ?? []
    list.push(cite)
    map.set(sighting_id, list)
  }
  return map
}

/**
 * Merges submitted edits with hidden raw provenance rows the editor could not see:
 * - Restores hidden `cited_id` on an `unseen`-degraded stub if the editor kept that row's kind + citation.
 * - Re-attaches moderator-suppressed rows (not visible in `resolved`) so unrelated edits never delete them.
 */
export function preserveHiddenCites(submitted: readonly Cite[], raw: readonly Cite[], resolved: readonly ResolvedCite[]): Cite[] {
  const hiddenStubs = raw.filter(row => row.sighting !== null && !blankCitation(row) && !resolved.some(r => r.sighting === row.sighting))
  const suppressed = raw.filter(row => row.sighting !== null && blankCitation(row) && !resolved.some(r => r.sighting === row.sighting))
  const usedStubs = new Set<number>()
  const merged = tidyCites(submitted).map(row => {
    if (row.sighting !== null || blankCitation(row)) return row
    const matchIndex = hiddenStubs.findIndex((rawRow, idx) => !usedStubs.has(idx) && rawRow.kind === row.kind && citationKey(rawRow) === citationKey(row))
    if (matchIndex < 0) return row
    usedStubs.add(matchIndex)
    return { ...row, sighting: hiddenStubs[matchIndex].sighting }
  })
  for (const row of suppressed) {
    if (merged.length >= CITES_MAX) break
    if (!merged.some(item => item.sighting === row.sighting && item.kind === row.kind)) merged.push(row)
  }
  return merged
}

export async function sightingSiblings(db: D1Database, entryId: number, excludeId: number) {
  const { results } = await db.prepare(`SELECT s.id, c.title, s.place, c.report_date, ${datingOriginal('s')} AS original_date FROM sightings s LEFT JOIN sources c ON c.id = s.source_id WHERE s.entry_id = ? AND s.hidden_at IS NULL AND s.id != ? ORDER BY s.id LIMIT ${SIGHTINGS_MAX}`)
    .bind(entryId, excludeId).all<{ id: number; title: string | null; place: string; report_date: string | null; original_date: string | null }>()
  return results
}

// A record's sightings, each with its citation, pictures, vias, and provenance cites.
export async function sightingRows(db: D1Database, id: number, who = false, unhidingEntry = false) {
  const [rows, media, vias, cites, citedBy] = await db.batch<unknown>([
    db.prepare(`SELECT s.*, ${CITATION_COLUMNS}${who ? `, ${WHO_COLUMNS}` : ''} FROM sightings s ${CITATION} ${who ? WHO('s.created_by') : ''} WHERE s.entry_id = ? ORDER BY s.id LIMIT ${SIGHTINGS_MAX}`).bind(id),
    db.prepare(MEDIA_OF_ENTRY).bind(id),
    db.prepare(VIAS_OF_ENTRY).bind(id),
    db.prepare(CITES_OF_ENTRY).bind(id),
    db.prepare(CITED_BY_OF_ENTRY).bind(id),
  ])
  const rawCiteRows = unhidingEntry
    ? (cites.results as CiteQueryRow[]).map(row => row.t_entry_id === id ? { ...row, te_hidden_at: null } : row)
    : (cites.results as CiteQueryRow[])
  const citeRowsResolved = await fillRemovedBy(db, rawCiteRows)
  return withCitedBy(
    withCites(
      withVias(withMedia(rows.results as Omit<Sighting, 'media' | 'vias' | 'cites' | 'cited_by'>[], media.results as MediaRow[]), vias.results as ViaRow[]),
      citeRowsResolved,
    ),
    citedBy.results as CitedByRow[],
  ) as Sighting[]
}

const sightingRow = (db: D1Database, id: number) => db.prepare('SELECT id, entry_id, rev, hidden_at FROM sightings WHERE id = ?').bind(id).first<Pick<Sighting, 'id' | 'entry_id' | 'rev' | 'hidden_at'>>()

export async function getEntry(db: D1Database, id: number) {
  const entry = await db.prepare(`SELECT e.*, ${WHO_COLUMNS}, i.name AS import_name, COALESCE(rm.id, rp.id) AS reviewed_by_id, COALESCE(rm.name, rp.name) AS reviewed_by_name FROM entries e ${WHO('e.created_by')} LEFT JOIN imports i ON i.id = e.import_id LEFT JOIN people rp ON rp.id = e.reviewed_by LEFT JOIN people rm ON rm.id = rp.merged_into WHERE e.id = ?`).bind(id).first<Entry & { by_id: string; by_name: string; by_agent: string | null; by_model: string | null; import_name: string | null; reviewed_by_id: string | null; reviewed_by_name: string | null }>()
  if (!entry) return null
  return { entry, claims: await claimRows(db, id), sightings: await sightingRows(db, id, true) }
}

export async function getSighting(db: D1Database, id: number) {
  const [row, media, vias, cites, citedBy] = await db.batch<unknown>([
    db.prepare(`SELECT s.*, ${CITATION_COLUMNS} FROM sightings s ${CITATION} WHERE s.id = ?`).bind(id),
    db.prepare(`SELECT sighting_id, ${IMAGE_FIELDS.join(', ')} FROM sighting_media WHERE sighting_id = ? ORDER BY position`).bind(id),
    db.prepare(`SELECT ${VIA_COLUMNS} FROM sighting_vias v JOIN sources c ON c.id = v.source_id WHERE v.sighting_id = ? ORDER BY v.position`).bind(id),
    db.prepare(`SELECT ${CITE_ROW_COLUMNS} FROM sighting_cites sc ${CITE_JOINS} WHERE sc.sighting_id = ? ORDER BY sc.position`).bind(id),
    db.prepare(`SELECT ${CITED_BY_COLUMNS} FROM sighting_cites sc INDEXED BY sighting_cites_by_cited JOIN sightings s ON s.id = sc.sighting_id JOIN entries e ON e.id = s.entry_id LEFT JOIN sources c ON c.id = s.source_id WHERE sc.cited_id = ? AND s.hidden_at IS NULL AND ${LIVE} LIMIT ${CITED_BY_MAX}`).bind(id),
  ])
  const citeRowsResolved = await fillRemovedBy(db, cites.results as CiteQueryRow[])
  return (withCitedBy(
    withCites(
      withVias(withMedia(row.results as Omit<Sighting, 'media' | 'vias' | 'cites' | 'cited_by'>[], media.results as MediaRow[]), vias.results as ViaRow[]),
      citeRowsResolved,
    ),
    citedBy.results as CitedByRow[],
  )[0] as Sighting | undefined) ?? null
}

/** Whether a stored object belongs to a sighting anyone may see. */
export async function mediaVisible(db: D1Database, key: string) {
  const live = 'JOIN sightings s ON s.id = x.sighting_id JOIN entries e ON e.id = s.entry_id WHERE s.hidden_at IS NULL AND e.hidden_at IS NULL AND e.merged_into IS NULL'
  return Boolean(await db.prepare(`SELECT 1 FROM sighting_media x INDEXED BY sighting_media_by_image ${live} AND x.image_key = ?1 UNION ALL SELECT 1 FROM sighting_media x INDEXED BY sighting_media_by_thumb ${live} AND x.thumb_key = ?1
    UNION ALL SELECT 1 FROM sighting_via_media x INDEXED BY sighting_via_media_by_image ${live} AND x.image_key = ?1 UNION ALL SELECT 1 FROM sighting_via_media x INDEXED BY sighting_via_media_by_thumb ${live} AND x.thumb_key = ?1 LIMIT 1`).bind(key).first())
}

export type Listing = { filter?: string | null; block?: string | null; facet?: string | null; facets?: readonly string[]; hashTags?: readonly string[]; matchedTags?: readonly string[]; excludeTags?: readonly string[]; creator?: string | null; radical?: string | null; decade?: string | null; yearFrom?: number | null; yearTo?: number | null; within?: readonly string[]; without?: readonly string[]; query?: string | null; also?: readonly string[]; variants?: readonly string[]; order?: Order; seed?: number | null; after?: string | null; limit?: number }
// The candidates one read of a search tests: more than the largest page, so one read can fill a page.
export const SEARCH_WINDOW = 288

// The one key a filter names, or null for a filter that is not one.
export function listTag(filter?: string | null) {
  const f = !filter ? null : (STATUSES as readonly string[]).includes(filter) ? `f:${filter}` : (NEEDS as readonly string[]).includes(filter as Need) ? `n:${filter}` : undefined
  if (f === undefined) return null
  return f ?? 'all'
}

// A Unicode block under a status filter (`u:<status>:<block>`) or a planned block with no filter
// (`u:planned:<block>`), null when unset, or undefined when invalid.
export function blockTag(filter?: string | null, block?: string | null) {
  if (!block) return null
  if (isPlannedBlock(block)) return filter ? undefined : `u:${PLANNED}:${block}`
  if (!filter || !(STATUSES as readonly string[]).includes(filter) || !isUnicodeBlock(block)) return undefined
  return `u:${filter}:${block}`
}

// A collection (`c:`), a tag (`t:`), or a component sub-script (`cs:`), as the key it is listed under.
export function facetTag(facet?: string | null) {
  if (!facet) return null
  const match = /^(cs|[ct]):([^|\s]{1,40})$/u.exec(facet.normalize('NFC'))
  return match ? `${match[1]}:${match[2]}` : undefined
}

// Who made a character (`m:`), as the key the records that name them are listed under.
export function creatorTag(creator?: string | null) {
  if (!creator) return null
  const name = creatorKey(creator.normalize('NFC').trim())
  return validCreator(name) ? `m:${name}` : undefined
}

// A radical's path (`b:`), as the key its records and its branches' records are listed under.
export function radicalTag(radical?: string | null) {
  if (!radical) return null
  const path = parsePath(radical)
  return path ? `b:${path}` : undefined
}

// A decade, written as its first year's number (`1930`, or `-168` for 169 BCE), as the key its records are listed under.
export function decadeTag(decade?: string | null) {
  if (!decade) return null
  return isDecade(decade) ? `y:${decade}` : undefined
}

// The works a list keeps to (`r:`) and leaves out (`x:`), as the keys they are listed under, or null for a
// name that is no listed work.
export function markTags(within: readonly string[] = [], without: readonly string[] = []) {
  if (![...within, ...without].every(id => LISTABLE.some(work => work.id === id))) return null
  return [...new Set([...within.map(id => `r:${id}`), ...without.map(id => `x:${id}`)])]
}

export function exactSearchIds(query: string) {
  const ids = cleanIds(query)
  return isDescription(ids) ? ids : null
}

// Other spellings of the description searched for, found in the browser, are searched with it: at most
// ALSO_MAX, each a description of its own, none the query itself.
export const ALSO_MAX = 15
export function alsoSearchIds(query: string, values: readonly string[] = []) {
  const exact = exactSearchIds(query)
  if (!exact) return []
  return [...new Set(values.map(exactSearchIds).filter((ids): ids is string => ids !== null && ids !== exact))].slice(0, ALSO_MAX)
}

// A word that is one character may be a part of a description, and is found under the spellings of that part too.
const isPart = (term: string) => [...term].length === 1 && !/[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Hangul}\p{N}]/u.test(term)
/** Parts IWDS counts as one with a part that are searched with it, at most. */
export const MATES_MAX = 2
/** Expanded variant forms merged into a single-character search, at most (keeps D1 bind counts well under 100). */
export const VARIANTS_MAX = 18
// The part rows a part is found under: its ideograph, its abstract structure form (`p:` and `p:s:`), and IWDS mates (capped at MATES_MAX + 1 rows to stay within D1's bind limit).
const partRows = (part: string) => {
  const own = radicalEquivalent(part)
  const struct = abstractPart(own)
  const rows = [`p:${own}`]
  if (struct !== own) rows.push(`p:${struct}`)
  rows.push(`p:s:${struct}`)
  for (const mate of [...assimilationEquivalents(own), ...groupMates(own)]) {
    if (rows.length > MATES_MAX) break
    const row = `p:${radicalEquivalent(mate)}`
    if (!rows.includes(row)) rows.push(row)
  }
  return rows.slice(0, MATES_MAX + 1)
}
// The index rows a variant form is found under: encoded/PUA characters match as part (and in FTS); unencoded IDS match by structure key.
function variantRows(variants: readonly string[] = []) {
  const rows: string[] = []
  const chars: string[] = []
  let kept = 0
  for (const raw of variants) {
    if (kept >= VARIANTS_MAX) break
    const item = raw.trim()
    if (!item) continue
    if (isPart(item)) {
      const own = radicalEquivalent(item)
      rows.push(`p:${own}`)
      chars.push(item)
      kept++
    } else {
      const ids = exactSearchIds(item)
      const keys = ids ? structurePattern(ids) : null
      if (keys?.length === 1) {
        rows.push(`p:${keys[0]}`)
        kept++
      }
    }
  }
  return { rows, chars }
}

/** Structure keys at most in one search, over all the structures typed. */
export const SEARCH_KEYS_MAX = 8
/** Full-text clauses at most in one search. */
export const SEARCH_TEXT_TERMS_MAX = FTS_CLAUSES_MAX
// A query as the structures and the text typed in it. A whole description is one structure, spaces and
// all; otherwise each unquoted run between spaces that starts with an operator is one (⿲, ⿰氵, ⿰氵⿱？木),
// read into the keys a record must hold (see `$lib/structure`), and the rest is full-text.
function readQuery(query: string) {
  const whole = exactSearchIds(query)
  if (whole) return { structures: [structurePattern(whole)!], shapes: [] as { method: ShapeMethod; code: string }[], codes: [] as { row: string; fts: string }[], words: [] as string[], text: '', fts: null as string | null, ftsClauses: 0, quoted: false }
  const structures: string[][] = [], shapes: { method: ShapeMethod; code: string }[] = [], codes = new Map<string, string[]>(), rest: string[] = []
  let quoted = false
  for (const match of query.trim().matchAll(/"([^"]+)"|(\S+)/gu)) {
    if (match[1] !== undefined) {
      quoted = true
      rest.push(`"${match[1]}"`)
    } else if (match[2] !== undefined) {
      const shape = parseShapeQuery(match[2])
      if (shape) { shapes.push(shape); continue }
      const char = searchedCode(match[2])
      if (char) {
        // Text that pads the code (U+054E6) is found by the code as it was typed.
        const spelt = [codePoints(char), match[2]].map(code => `"${ftsTokens(code).join(' ')}"`), row = linkedCodeRow(char)
        codes.set(row, [...new Set([...codes.get(row) ?? [], ...spelt])])
        continue
      }
      const keys = structurePattern(match[2])
      if (keys) structures.push(keys)
      else rest.push(match[2])
    }
  }
  const text = rest.join(' ')
  const { match: fts, clauses: ftsClauses } = buildFtsQuery(text)
  return { structures, shapes, codes: [...codes].map(([row, spelt]) => ({ row, fts: spelt.length > 1 ? `(${spelt.join(' OR ')})` : spelt[0] })), words: [...new Set(terms(text))], text, fts, ftsClauses: ftsClauses + codes.size, quoted }
}

/** Why a query cannot be searched, or null for one that can, the empty one included. */
export function searchProblem(query: string): 'queryTooLong' | 'noSearchTerms' | 'tooManyTerms' | null {
  const typed = query.trim()
  if (typed.length > SEARCH_LENGTH_MAX) return 'queryTooLong'
  const { structures, shapes, codes, fts, ftsClauses } = readQuery(typed)
  if (typed && !structures.length && !shapes.length && !codes.length && !fts) return 'noSearchTerms'
  return structures.length + shapes.length > SEARCH_TERMS_MAX || codes.length > SEARCH_TERMS_MAX || structures.flat().length > SEARCH_KEYS_MAX || ftsClauses > SEARCH_TEXT_TERMS_MAX ? 'tooManyTerms' : null
}

/** The parts of a query that is parts alone, such as 艹時, or null for a description, a structure, a quoted phrase or a query with a longer word. */
export function searchParts(query: string) {
  const { structures, shapes, codes, words, quoted } = readQuery(query)
  return !structures.length && !shapes.length && !codes.length && !quoted && words.length && words.length <= SEARCH_TERMS_MAX && words.every(isPart) ? words : null
}

// Other spellings of the parts searched for, found in the browser, are searched with them: at most
// PART_ALSO_MAX runs of at most PART_RUN_MAX parts, none the parts of the query itself.
export const PART_ALSO_MAX = PART_SPELLINGS_MAX - 1
export function alsoSearchParts(query: string, values: readonly string[] = []) {
  const typed = searchParts(query)
  if (!typed) return []
  const seen = new Set([[...typed].sort().join('')]), runs: string[] = []
  for (const value of values) {
    const parts = [...new Set(terms(value))], key = [...parts].sort().join('')
    if (!parts.length || parts.length > PART_RUN_MAX || !parts.every(isPart) || parts.join('') !== [...new Set([...value.normalize('NFKC')].map(radicalEquivalent))].join('') || seen.has(key)) continue
    seen.add(key)
    runs.push(parts.join(''))
  }
  return runs.slice(0, PART_ALSO_MAX)
}

/** The other spellings a search is made under: of a whole description, or of a query that is parts alone. */
export const alsoSearch = (query: string, values: readonly string[] = []) => exactSearchIds(query) ? alsoSearchIds(query, values) : alsoSearchParts(query, values)

// Required facet keys (`c:`, `t:`, `cs:`), or null when any key is malformed or too many are given.
export const FACETS_MAX = 5
export function requiredFacetTags(facets: readonly string[] = []) {
  if (facets.length > FACETS_MAX) return null
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of facets) {
    const key = facetTag(raw)
    if (!key) return null
    if (!seen.has(key)) { seen.add(key); out.push(key) }
  }
  return out
}

// Tags excluded from a listing (`t:`), or null when any name is malformed or too many are given.
export function excludeFacetTags(tags: readonly string[] = []) {
  if (tags.length > 10) return null
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of tags) {
    const key = facetTag(`t:${raw}`)
    if (!key) return null
    if (!seen.has(key)) { seen.add(key); out.push(key) }
  }
  return out
}

// Year bounds for a listing: each null or an integer in [-9999, 9999], with from <= to.
export function yearRangeOf(from?: number | null, to?: number | null) {
  const valid = (v: number | null | undefined) => v === null || v === undefined || (Number.isInteger(v) && v >= -9999 && v <= 9999)
  if (!valid(from) || !valid(to)) return null
  const f = from ?? null, t = to ?? null
  if (f !== null && t !== null && f > t) return null
  return { yearFrom: f, yearTo: t }
}

// One predicate a matching record must satisfy: any of `tags` in `entry_tags`, `fts` in `entry_fts`, or `shape` in `entry_shape_codes`.
type SearchClause = { tags?: readonly string[]; fts?: string; shape?: { method: ShapeMethod; code: string } }

// The keys every row of a listing holds and the clauses it is searched for. `spelt` are alternative spellings
// (other part spellings, or full-text matching for multi-part queries) any of which satisfies the search.
// Null names a listing that is not one.
function listPlan({ filter, block, facet, facets, hashTags, matchedTags, excludeTags, creator, radical, decade, yearFrom, yearTo, within, without, query, also, variants }: Listing) {
  const base = listTag(filter), unicodeBlock = blockTag(filter, block), own = facetTag(facet), extraFacets = requiredFacetTags(facets), requiredTags = excludeFacetTags(hashTags), matchedTagKeys = excludeFacetTags(matchedTags), exclude = excludeFacetTags(excludeTags), years = yearRangeOf(yearFrom, yearTo), maker = creatorTag(creator), filed = radicalTag(radical), period = decadeTag(decade), marks = markTags(within, without)
  if (!base || unicodeBlock === undefined || own === undefined || !extraFacets || !requiredTags || !matchedTagKeys || !exclude || !years || maker === undefined || filed === undefined || period === undefined || !marks) return null
  if (searchProblem(query ?? '')) return null
  const { structures, shapes, codes, words, text, fts, quoted } = readQuery(query ?? '')
  // A whole description is found under its other spellings too, each one structure of its own.
  const others = alsoSearchIds(query ?? '', also).flatMap(ids => { const keys = structurePattern(ids); return keys?.length === 1 ? keys : [] })
  const abstractOf = (key: string): string[] => {
    if (isOperator(key)) return []
    const struct = idsAtLevel(key, 'structure')
    return struct ? [...(struct !== key ? [`p:${struct}`] : []), `p:s:${struct}`] : []
  }
  const extraIdsVariants = structures.length === 1 && !shapes.length && !codes.length && !fts && variants?.length ? variantRows(variants) : { rows: [], chars: [] }
  const held: SearchClause[] = [
    ...shapes.map(shape => ({ shape })),
    ...structures.flatMap((keys, sIdx) => keys.map((key, kIdx) => {
      const spellings = keys.length === 1 ? [key, ...assimilationStructures(key), ...others] : [key, ...assimilationStructures(key)]
      const primary = sIdx === 0 && kIdx === 0 && keys.length === 1
      const tags = [...new Set([...spellings.map(row => `p:${row}`), ...spellings.flatMap(abstractOf), ...(primary ? extraIdsVariants.rows : [])])]
      // A character the description is written for is sought in what records state, their readings and relations among it, never in their prose or citations.
      const variantFts = primary && extraIdsVariants.chars.length ? ftsOrTerms(extraIdsVariants.chars) : null
      return variantFts ? { tags, fts: `{claims} : ${variantFts}` } : { tags }
    })),
  ]
  const baseKey = unicodeBlock ?? (base !== 'all' ? base : null)
  const keys = [...new Set([...(own ? [own] : []), ...extraFacets, ...requiredTags, ...(maker ? [maker] : []), ...(filed ? [filed] : []), ...(period ? [period] : []), ...marks, ...(baseKey ? [baseKey] : [])])]

  const spelt: SearchClause[][] = []
  // A code is found where it is written, or by the record's link to its character.
  const textClauses: SearchClause[] = codes.map(({ row, fts }) => ({ tags: [row], fts }))
  const pureParts = !structures.length && !shapes.length && !codes.length && !quoted && words.length > 0 && words.length <= SEARCH_TERMS_MAX && words.every(isPart)
  if (pureParts && words.length === 1) {
    const word = words[0]
    const extra = variants?.length ? variantRows(variants) : { rows: [], chars: [] }
    const tags = [...new Set([...partRows(word), ...extra.rows])]
    const match = ftsOrTerms([word, ...extra.chars]) ?? fts
    textClauses.push(match ? { tags, fts: match } : { tags })
    for (const run of alsoSearchParts(query ?? '', also).map(item => [...item])) {
      spelt.push(run.map(part => {
        if (run.length === 1) {
          const runMatch = ftsOrTerms([part])
          return runMatch ? { tags: partRows(part), fts: runMatch } : { tags: partRows(part) }
        }
        return { tags: partRows(part) }
      }))
    }
  } else if (pureParts) {
    // 2–5 parts: match as components in `entry_tags` (or browser-supplied `also` spellings) OR as full-text in `entry_fts`.
    for (const part of words) textClauses.push({ tags: partRows(part) })
    for (const run of alsoSearchParts(query ?? '', also).map(item => [...item])) {
      spelt.push(run.map(part => {
        if (run.length === 1) {
          const match = ftsOrTerms([part])
          return match ? { tags: partRows(part), fts: match } : { tags: partRows(part) }
        }
        return { tags: partRows(part) }
      }))
    }
    if (fts) spelt.push([{ fts }])
  } else if (fts) {
    // Mixed query (e.g. `亻 word`, `⿰木？ Kyoto`) or full-text prose/phrase query.
    // Standalone single-character parts in an unquoted mixed query still match component mates via `p:*` OR prose via FTS.
    const standaloneParts: string[] = []
    const proseTokens: string[] = []
    for (const match of text.matchAll(/"([^"]+)"|(\S+)/gu)) {
      if (match[1] !== undefined) {
        proseTokens.push(`"${match[1]}"`)
      } else if (match[2] !== undefined) {
        const token = match[2]
        const norm = [...token.normalize('NFKC')].map(radicalEquivalent).join('')
        if (standaloneParts.length < SEARCH_TERMS_MAX && isPart(norm)) {
          if (!standaloneParts.includes(norm)) standaloneParts.push(norm)
        } else {
          proseTokens.push(token)
        }
      }
    }
    if (standaloneParts.length && (proseTokens.length || codes.length)) {
      for (const part of standaloneParts) {
        const match = ftsOrTerms([part])
        textClauses.push(match ? { tags: partRows(part), fts: match } : { tags: partRows(part) })
      }
      const proseFts = buildFtsQuery(proseTokens.join(' ')).match
      if (proseFts) textClauses.push({ fts: proseFts })
    } else {
      textClauses.push({ fts })
    }
  }
  if (matchedTagKeys.length && !structures.length && textClauses.length) {
    if (textClauses.length === 1 && !spelt.length) {
      textClauses[0] = { ...textClauses[0], tags: [...new Set([...(textClauses[0].tags ?? []), ...matchedTagKeys])] }
    } else {
      spelt.push([{ tags: matchedTagKeys }])
    }
  }
  return { keys, exclude, yearFrom: years.yearFrom, yearTo: years.yearTo, words: [...held, ...textClauses], spelt }
}
type Plan = NonNullable<ReturnType<typeof listPlan>>

function clauseSql(clause: SearchClause, from: 't' | 'd'): { sql: string; values: string[] } {
  const parts: string[] = []
  const values: string[] = []
  if (clause.tags?.length) {
    parts.push(`EXISTS (SELECT 1 FROM entry_tags w WHERE w.tag ${clause.tags.length === 1 ? '= ?' : `IN (${clause.tags.map(() => '?')})`} AND w.entry_id = ${from}.entry_id)`)
    values.push(...clause.tags)
  }
  if (clause.fts) {
    // The match is read once and its records looked up. Tied to the row tested, it would run again for each of them.
    parts.push(`${from}.entry_id IN (SELECT rowid FROM entry_fts WHERE entry_fts MATCH ?)`)
    values.push(clause.fts)
  }
  if (clause.shape) {
    parts.push(`EXISTS (SELECT 1 FROM entry_shape_codes sc WHERE sc.method = ? AND sc.code >= ? AND sc.code < ? AND sc.entry_id = ${from}.entry_id)`)
    values.push(clause.shape.method, clause.shape.code, nextPrefix(clause.shape.code))
  }
  return { sql: parts.length > 1 ? `(${parts.join(' OR ')})` : parts[0], values }
}

// Whether a row of `from` holds the clauses: every clause of the query, or every clause of another spelling of it.
// `given` is a clause the rows read are known to hold.
function wordsTest(plan: Plan, from: 't' | 'd', given?: SearchClause) {
  const spellings = [plan.words.filter(clause => clause !== given), ...plan.spelt].filter(clauses => clauses.length)
  const built = spellings.map(clauses => clauses.map(clause => clauseSql(clause, from)))
  const tests = built.map(items => items.map(item => item.sql).join(' AND '))
  const values = built.flatMap(items => items.flatMap(item => item.values))
  return { tests: tests.length > 1 ? [`(${tests.map(test => `(${test})`).join(' OR ')})`] : tests, values }
}

// One key is the range read and the others are tested on each row of it, with the words.
function listRead(plan: Plan, range = plan.keys[0] ?? 'all') {
  const words = wordsTest(plan, 't'), keys = plan.keys.filter(key => key !== range)
  const yearTests: string[] = [], yearValues: number[] = []
  if (plan.yearFrom !== null) { yearTests.push('t.year >= ?'); yearValues.push(plan.yearFrom) }
  if (plan.yearTo !== null) { yearTests.push('t.year <= ?'); yearValues.push(plan.yearTo) }
  const tests = [
    ...words.tests,
    ...keys.map(() => 'EXISTS (SELECT 1 FROM entry_tags w WHERE w.tag = ? AND w.entry_id = t.entry_id)'),
    ...plan.exclude.map(() => 'NOT EXISTS (SELECT 1 FROM entry_tags x WHERE x.tag = ? AND x.entry_id = t.entry_id)'),
    ...yearTests,
  ]
  return { tag: range, tests, values: [...words.values, ...keys, ...plan.exclude, ...yearValues], searching: tests.length > 0 }
}

export const TILE_COLUMNS = 'e.id, e.ids, e.layout, e.glyph, e.cover_key, e.sightings, e.status, e.status_of, e.types, e.first_year, e.first_year_kind, (SELECT f.closeness FROM sightings f WHERE f.id = e.first_sighting) AS first_closeness, e.marks, e.import_id, e.reviewed_at'

// Where each order reads its range, and the place a cursor names in it: the record alone for the orders
// by record, the count and the record for the orders by count. Null names a cursor that is not one.
// The order indexes leave out word and part rows, which are only looked up by key; a read names that so it may use them.
const LISTED = "t.tag NOT GLOB '[wp]:*'"
// A shuffled list reads by rank from its seed to the end, then from 0 to the seed. The expression is the
// one migration 0013 indexes, so it must stay the same character for character.
const MIXED = '(((t.entry_id % 4294967296) * 1540483477) % 4294967296)'
const FOLDED = `((${MIXED} | (${MIXED} >> 16)) - (${MIXED} & (${MIXED} >> 16)))`
const RANK = `((${FOLDED} * 73244475) % 4294967296)`
// The orders by year read only the records that have one.
const ORDER_READS: Record<Exclude<Order, 'random'>, { by: string; past: string; counted: boolean; key: string }> = {
  new: { by: 't.entry_id DESC', past: 't.entry_id < ?', counted: false, key: 't.sightings' },
  old: { by: 't.entry_id', past: 't.entry_id > ?', counted: false, key: 't.sightings' },
  most: { by: 't.sightings DESC, t.entry_id DESC', past: `(t.sightings, t.entry_id) < (?, ?) AND ${LISTED}`, counted: true, key: 't.sightings' },
  fewest: { by: 't.sightings, t.entry_id', past: `(t.sightings, t.entry_id) > (?, ?) AND ${LISTED}`, counted: true, key: 't.sightings' },
  earliest: { by: 't.year, t.entry_id', past: `(t.year, t.entry_id) > (?, ?) AND t.year IS NOT NULL AND ${LISTED}`, counted: true, key: 't.year' },
  latest: { by: 't.year DESC, t.entry_id DESC', past: `(t.year, t.entry_id) < (?, ?) AND t.year IS NOT NULL AND ${LISTED}`, counted: true, key: 't.year' },
}
// Before every year there is: a year is at most four digits on either side of the era.
const YEAR_MIN = -10000
const ID = /^[1-9]\d{0,15}$/, COUNT = /^(0|[1-9]\d{0,8})$/, YEAR = /^(0|-?[1-9]\d{0,8})$/
export function cursorOf(order: Order, after: string | null | undefined): number[] | null | undefined {
  if (order === 'random') return after === null || after === undefined ? [] : seedOf(after) === null ? null : [Number(after)]
  const descending = order === 'new' || order === 'most' || order === 'latest'
  if (after === null || after === undefined) return ORDER_READS[order].counted ? (descending ? [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER] : [YEAR_MIN, 0]) : [descending ? Number.MAX_SAFE_INTEGER : 0]
  const parts = after.split('.')
  if (ORDER_READS[order].counted ? parts.length !== 2 || !(order === 'earliest' || order === 'latest' ? YEAR : COUNT).test(parts[0]) || !ID.test(parts[1]) : parts.length !== 1 || !ID.test(parts[0])) return null
  return parts.map(Number)
}
const cursorAt = (order: Order, row: { id: number; counted: number }) => order === 'random' || !ORDER_READS[order].counted ? String(order === 'random' ? row.counted : row.id) : `${row.counted}.${row.id}`

// The rank ranges a shuffled list has left to read, [from, to) each, after the rank a cursor names.
export function shuffleRanges(seed: number, after: number | null): [number, number][] {
  const ranges: [number, number][] = after === null ? [[seed, SEEDS], [0, seed]] : after >= seed ? [[after + 1, SEEDS], [0, seed]] : [[after + 1, seed]]
  return ranges.filter(([from, to]) => from < to)
}

// `range` names the key to read; without it the first key is read. A shuffled list may need a second
// read once the first reaches the end of the ranks: `part` names it, and `taken` the rows the first gave.
export function listStatement(db: D1Database, listing: Listing, range?: string, part = 0, taken = 0) {
  const plan = listPlan(listing)
  const order = listing.order ?? ORDER, cursor = cursorOf(order, listing.after)
  if (!plan || !cursor) return null
  const ranks = order === 'random' ? listing.seed === null || listing.seed === undefined ? null : shuffleRanges(listing.seed, cursor[0] ?? null)[part] ?? null : part ? null : undefined
  if (ranks === null) return null
  const read = listRead(plan, range)
  // The range drives the query. Tests are projections, not filters:
  // LIMIT therefore bounds candidates read even when no row passes.
  const tests = read.tests.join(' AND ') || '1'
  const { by, past, key } = order === 'random' ? { by: RANK, past: `${RANK} >= ? AND ${RANK} < ? AND ${LISTED}`, key: RANK } : ORDER_READS[order]
  return db.prepare(`SELECT ${TILE_COLUMNS}, ${key} AS counted, (${tests}) AS matches FROM entry_tags t CROSS JOIN entries e ON e.id = t.entry_id WHERE t.tag = ? AND ${past} ORDER BY ${by} LIMIT ?`)
    .bind(...read.values, read.tag, ...(ranks ?? cursor), (read.searching ? SEARCH_WINDOW : listing.limit ?? PAGE) + 1 - taken)
}

export type TileRow = Pick<Entry, 'id' | 'ids' | 'layout' | 'glyph' | 'cover_key' | 'sightings' | 'status' | 'status_of' | 'types' | 'first_year' | 'first_year_kind' | 'marks' | 'import_id' | 'reviewed_at'> & { first_closeness: string | null }
export type Tile = Pick<Entry, 'id' | 'ids' | 'layout' | 'glyph' | 'cover_key' | 'sightings' | 'status' | 'status_of'> & { types: SightingType[]; firstYear: string | null; firstYearKind: YearKind | null; firstCloseness: Closeness | null; marks: string[]; awaitingReview: boolean }
export const toTile = ({ types, first_year, first_year_kind, first_closeness, marks, import_id, reviewed_at, ...row }: TileRow): Tile => ({ ...row, types: parseSightingTypes(types), firstYear: first_year, firstYearKind: first_year_kind, firstCloseness: closenessOf(first_closeness), marks: parseMarks(marks), awaitingReview: import_id !== null && reviewed_at === null })

/** One page of a listing. A search whose shortest range is at most TOTAL_READ rows is read whole from that range, so
 * its first page holds its first records; a broader one is tested a window at a time and may need further reads. */
export async function list(db: D1Database, listing: Listing) {
  const plan = listPlan(listing)
  if (!plan || !cursorOf(listing.order ?? ORDER, listing.after) || (listing.order === 'random' && (listing.seed ?? null) === null)) return null
  const searched = plan.words.length || plan.spelt.length ? await searchRange(db, listing) : null
  if (searched && searched.from.size <= TOTAL_READ) return foundPage(db, listing, searched.from)
  // Of several keys the one with the fewest records is read, so a short list is not sought in a long one.
  let range: string | undefined
  if (plan.keys.length > 1) {
    const { results } = await db.prepare('SELECT tag, n FROM tag_counts WHERE tag IN (SELECT value FROM json_each(?))').bind(JSON.stringify(plan.keys)).all<{ tag: string; n: number }>()
    const sizes = new Map(results.map(row => [row.tag, row.n]))
    range = plan.keys.reduce((least, key) => (sizes.get(key) ?? 0) < (sizes.get(least) ?? 0) ? key : least)
  }
  const read = listRead(plan, range)
  const limit = listing.limit ?? PAGE
  const window = read.searching ? SEARCH_WINDOW : limit
  const results: (TileRow & { counted: number; matches: number })[] = []
  for (let part = 0; results.length <= window; part++) {
    const statement = listStatement(db, listing, range, part, results.length)
    if (!statement) break
    results.push(...(await statement.all<TileRow & { counted: number; matches: number }>()).results)
  }
  const tiles: Tile[] = []
  let consumed = 0
  for (const { matches, counted: _, ...row } of results.slice(0, window)) {
    consumed++
    if (matches) tiles.push(toTile(row))
    if (tiles.length === limit) break
  }
  const next = consumed < results.length ? cursorAt(listing.order ?? ORDER, results[consumed - 1]) : null
  return { tiles, next, partial: read.searching && next !== null && tiles.length < limit, read: consumed }
}

// A list read whole from one range has numbered pages: page n starts after row (n − 1) × the page size of
// that range. A search and a shuffled list have none. Finding a page counts the rows before it in the index,
// so the records that pages reach are bounded, and with them the pages of the smallest size.
export const PAGED_MAX = 19200
export const PAGES_MAX = PAGED_MAX / PAGE_SIZES[0]
export const pageOf = (value: string | null | undefined) => value && /^[1-9]\d{0,3}$/.test(value) && Number(value) <= PAGES_MAX ? Number(value) : null
function pagedRange(listing: Listing) {
  const plan = listPlan(listing), order = listing.order ?? ORDER
  if (!plan || order === 'random') return null
  const read = listRead(plan)
  return read.searching ? null : { tag: read.tag, order, ...ORDER_READS[order] }
}
/** The cursor page `number` of a listing starts after: null for the first page, undefined when the listing has no such page. */
export async function pageCursor(db: D1Database, listing: Listing, number: number): Promise<string | null | undefined> {
  if (number === 1) return null
  const range = pagedRange(listing)
  const size = listing.limit ?? PAGE
  if (!range || !Number.isInteger(number) || number < 1 || (number - 1) * size >= PAGED_MAX) return undefined
  // The row before the page and the page's first row: a page without a first row is no page.
  const { results } = await db.prepare(`SELECT t.entry_id AS id, ${range.key} AS counted FROM entry_tags t WHERE t.tag = ? AND ${range.past} ORDER BY ${range.by} LIMIT 2 OFFSET ?`)
    .bind(range.tag, ...cursorOf(range.order, null)!, (number - 1) * size - 1).all<{ id: number; counted: number }>()
  return results.length === 2 ? cursorAt(range.order, results[0]) : undefined
}
/** How many pages a listing has, over at most PAGED_MAX records; null for a listing without numbered pages. */
export async function pageCount(db: D1Database, listing: Listing): Promise<{ records: number; pages: number; floor: boolean } | null> {
  const range = pagedRange(listing)
  if (!range) return null
  // The orders by year list only the dated records, which no kept count names.
  const dated = range.order === 'earliest' || range.order === 'latest'
  const row = await (dated
    ? db.prepare(`SELECT count(*) AS n FROM (SELECT 1 FROM entry_tags t WHERE t.tag = ? AND t.year IS NOT NULL AND ${LISTED} LIMIT ${PAGED_MAX})`)
    : db.prepare('SELECT n FROM tag_counts WHERE tag = ?')).bind(range.tag).first<{ n: number }>()
  const records = Math.min(PAGED_MAX, row?.n ?? 0)
  // A list that reaches the last page offered may run on past it.
  return { records, pages: Math.ceil(records / (listing.limit ?? PAGE)), floor: records === PAGED_MAX }
}

// A search is counted once, from the shortest range it is tested against: a key, a part/structure tag, or
// an FTS match. A query with alternative spellings is counted from one clause of each spelling, since a
// record found holds every clause of one of them. At most TOTAL_READ records of that range are read; past
// that the count is a floor.
export const TOTAL_READ = 1000
export type TotalRange =
  | { tag: string; words?: undefined; fts?: undefined; shape?: undefined }
  | { tag?: undefined; words: readonly string[]; fts?: readonly string[]; shape?: undefined }
  | { tag?: undefined; words?: undefined; fts: readonly string[]; shape?: undefined }
  | { tag?: undefined; words?: undefined; fts?: undefined; shape: { method: ShapeMethod; code: string } }
const rowsIn = (rows: number) => rows === 1 ? '= ?' : `IN (${Array(rows).fill('?')})`
export const wordSize = (rows: number) => `SELECT count(*) AS n FROM (SELECT 1 FROM entry_tags WHERE tag ${rowsIn(rows)} LIMIT ${TOTAL_READ + 1})`
export const ftsSize = `SELECT count(*) AS n FROM (SELECT 1 FROM entry_fts WHERE entry_fts MATCH ? LIMIT ${TOTAL_READ + 1})`
// Probe code rows, not distinct records: DISTINCT before LIMIT can traverse an unbounded range.
export const shapeSize = `SELECT count(*) AS n FROM (SELECT 1 FROM entry_shape_codes WHERE method = ? AND code >= ? AND code < ? LIMIT ${TOTAL_READ + 1})`

function sameClauseRange(clause: SearchClause, from: TotalRange): boolean {
  if (from.tag !== undefined) return false
  if (from.shape) return Boolean(clause.shape && clause.shape.method === from.shape.method && clause.shape.code === from.shape.code)
  if (clause.shape) return false
  const fTags = from.words ?? [], cTags = clause.tags ?? []
  const fFts = from.fts ?? [], cFts = clause.fts ? [clause.fts] : []
  return fTags.length === cTags.length && fTags.every((t, i) => t === cTags[i])
    && fFts.length === cFts.length && fFts.every((f, i) => f === cFts[i])
}

// The conditions every row of a range must pass, and the values they bind after the range's own.
function foundFilter(plan: Plan, from: TotalRange) {
  const tags = (plan.keys.length ? plan.keys : ['all']).filter(tag => tag !== from.tag)
  // The rows of one clause read alone are known to hold it, unless another spelling could do without it.
  const given = from.tag === undefined && !plan.spelt.length ? plan.words.find(clause => sameClauseRange(clause, from)) : undefined
  const words = wordsTest(plan, 'd', given)
  const yearPreds: string[] = [], yearValues: number[] = []
  if (plan.yearFrom !== null) { yearPreds.push('y.year >= ?'); yearValues.push(plan.yearFrom) }
  if (plan.yearTo !== null) { yearPreds.push('y.year <= ?'); yearValues.push(plan.yearTo) }
  const yearTest = yearPreds.length ? [`EXISTS (SELECT 1 FROM entry_tags y WHERE y.tag = 'all' AND y.entry_id = d.entry_id AND ${yearPreds.join(' AND ')})`] : []
  const tests = [
    ...words.tests,
    ...tags.map(() => 'EXISTS (SELECT 1 FROM entry_tags w WHERE w.tag = ? AND w.entry_id = d.entry_id)'),
    ...plan.exclude.map(() => 'NOT EXISTS (SELECT 1 FROM entry_tags x WHERE x.tag = ? AND x.entry_id = d.entry_id)'),
    ...yearTest,
  ].join(' AND ') || '1'
  return { tests, values: [...words.values, ...tags, ...plan.exclude, ...yearValues] }
}

// A search's range and its tests name the same rows, and D1 binds at most 100 values a statement: each value is bound once.
function bindOnce(db: D1Database, sql: string, values: readonly (string | number)[]) {
  const distinct = [...new Set(values)]
  let at = 0
  return db.prepare(sql.replace(/\?/g, () => `?${distinct.indexOf(values[at++]) + 1}`)).bind(...distinct)
}

// The rows read of each of a range's branches: all of them where the range is known to be short, else an equal share.
const branchRows = (from: TotalRange & { size?: number }, branches: number) =>
  from.size !== undefined && from.size <= TOTAL_READ ? TOTAL_READ : Math.ceil(TOTAL_READ / Math.max(1, branches))

// The records of a range that the search finds, as `d`: at most TOTAL_READ read.
function rangeFound(plan: Plan, from: TotalRange & { size?: number }) {
  const { tests, values } = foundFilter(plan, from)
  if (from.shape) {
    const range = `SELECT DISTINCT entry_id FROM (SELECT entry_id FROM entry_shape_codes WHERE method = ? AND code >= ? AND code < ? ORDER BY code, entry_id LIMIT ${TOTAL_READ})`
    return { range, tests, values: [from.shape.method, from.shape.code, nextPrefix(from.shape.code), ...values] }
  }
  const tagBranches = from.tag !== undefined ? [from.tag] : [...(from.words ?? [])]
  const ftsBranches = from.tag !== undefined ? [] : [...(from.fts ?? [])]
  const each = branchRows(from, tagBranches.length + ftsBranches.length)
  let range: string
  let rangeValues: string[]
  if (!ftsBranches.length) {
    range = tagBranches.length > 1
      ? `SELECT entry_id FROM entry_tags WHERE tag ${rowsIn(tagBranches.length)} LIMIT ${TOTAL_READ}`
      : `SELECT entry_id FROM entry_tags WHERE tag = ? ORDER BY entry_id LIMIT ${TOTAL_READ}`
    rangeValues = tagBranches
  } else if (!tagBranches.length && ftsBranches.length === 1) {
    range = `SELECT rowid AS entry_id FROM entry_fts WHERE entry_fts MATCH ? LIMIT ${TOTAL_READ}`
    rangeValues = ftsBranches
  } else {
    // The full-text branches are one MATCH, since D1 caps the terms of a compound SELECT.
    const parts = [
      ...(tagBranches.length ? [`SELECT entry_id FROM (SELECT entry_id FROM entry_tags WHERE tag ${rowsIn(tagBranches.length)} LIMIT ${Math.min(TOTAL_READ, each * tagBranches.length)})`] : []),
      `SELECT entry_id FROM (SELECT rowid AS entry_id FROM entry_fts WHERE entry_fts MATCH ? LIMIT ${Math.min(TOTAL_READ, each * ftsBranches.length)})`,
    ]
    range = parts.join(' UNION ALL ')
    rangeValues = [...tagBranches, ftsBranches.map(match => `(${match})`).join(' OR ')]
  }
  return { range, tests, values: [...rangeValues, ...values] }
}
export function totalStatement(db: D1Database, listing: Listing, from: TotalRange & { size?: number }) {
  const plan = listPlan(listing)
  if (!plan) return null
  const { range, tests, values } = rangeFound(plan, from)
  // A single tag or single FTS range holds each record once; several tags or branches can name one record twice.
  const several = from.tag === undefined && ((from.words?.length ?? 0) + (from.fts?.length ?? 0)) > 1
  return bindOnce(db, `SELECT ${several ? 'count(DISTINCT d.entry_id)' : 'count(*)'} AS n FROM (${range}) d WHERE ${tests}`, values)
}

// The shortest range a search is tested against, as `searchTotal` counts it, with the size of the shortest
// of its keys, which `list` reads. Null for a listing that is no search.
async function searchRange(db: D1Database, listing: Listing) {
  const plan = listPlan(listing)
  const keys = plan?.keys.length ? plan.keys : ['all']
  if (!plan || (!plan.words.length && keys.length < 2 && !plan.exclude.length && plan.yearFrom === null && plan.yearTo === null)) return null
  const spellings = [plan.words, ...plan.spelt].filter(spelling => spelling.length), clauses = spellings.flat()
  const probes: D1PreparedStatement[] = [
    db.prepare('SELECT tag, n FROM tag_counts WHERE tag IN (SELECT value FROM json_each(?))').bind(JSON.stringify(keys)),
  ]
  const probeSlots: { clause: SearchClause; tagSlot: number | null; ftsSlot: number | null; shapeSlot: number | null }[] = []
  for (const clause of clauses) {
    let tagSlot: number | null = null, ftsSlot: number | null = null, shapeSlot: number | null = null
    if (clause.tags?.length) { tagSlot = probes.length; probes.push(db.prepare(wordSize(clause.tags.length)).bind(...clause.tags)) }
    if (clause.fts) { ftsSlot = probes.length; probes.push(db.prepare(ftsSize).bind(clause.fts)) }
    if (clause.shape) { shapeSlot = probes.length; probes.push(db.prepare(shapeSize).bind(clause.shape.method, clause.shape.code, nextPrefix(clause.shape.code))) }
    probeSlots.push({ clause, tagSlot, ftsSlot, shapeSlot })
  }
  const probeResults = await db.batch<{ tag: string; n: number }>(probes)
  const sizes = new Map(probeResults[0].results.map(row => [row.tag, row.n]))
  const sized = new Map<SearchClause, number>()
  for (const { clause, tagSlot, ftsSlot, shapeSlot } of probeSlots) {
    const tagN = tagSlot === null ? 0 : (probeResults[tagSlot].results[0]?.n ?? 0)
    const ftsN = ftsSlot === null ? 0 : (probeResults[ftsSlot].results[0]?.n ?? 0)
    const shapeN = shapeSlot === null ? 0 : (probeResults[shapeSlot].results[0]?.n ?? 0)
    sized.set(clause, Math.min(TOTAL_READ + 1, tagN + ftsN + shapeN))
  }
  const clauseRange = (clause: SearchClause): TotalRange => {
    if (clause.shape) return { shape: clause.shape }
    if (clause.tags?.length && clause.fts) return { words: clause.tags, fts: [clause.fts] }
    if (clause.tags?.length) return { words: clause.tags }
    return { fts: [clause.fts!] }
  }
  // The least clause of each spelling: together they hold every record the clauses find.
  const least = spellings.map(spelling => spelling.reduce((best, clause) => sized.get(clause)! < sized.get(best)! ? clause : best))
  const ranges: (TotalRange & { size: number })[] = [
    ...keys.map(tag => ({ tag, size: sizes.get(tag) ?? 0 })),
    ...(spellings.length > 1
      ? [(() => {
          const words = [...new Set(least.flatMap(clause => clause.tags ?? []))]
          const fts = [...new Set(least.flatMap(clause => clause.fts ? [clause.fts] : []))]
          const size = least.reduce((sum, clause) => sum + sized.get(clause)!, 0)
          const base: TotalRange = words.length && fts.length ? { words, fts } : words.length ? { words } : { fts }
          return { ...base, size }
        })()]
      : plan.words.map(clause => ({ ...clauseRange(clause), size: sized.get(clause)! }))),
  ]
  return { plan, from: ranges.reduce((best, range) => range.size < best.size ? range : best), pool: Math.min(...keys.map(tag => sizes.get(tag) ?? 0)) }
}

/** The records of a range that the search finds after the listing's cursor, in the listing's order: one page and a row more.
 * The range holds at most TOTAL_READ rows, which bounds the rows tested and sorted. */
export function foundPageStatement(db: D1Database, listing: Listing, from: TotalRange & { size?: number }) {
  const plan = listPlan(listing), order = listing.order ?? ORDER, cursor = cursorOf(order, listing.after)
  if (!plan || !cursor) return null
  const { range, tests, values } = rangeFound(plan, from)
  let by: string, past: string, key: string, places: number[]
  if (order === 'random') {
    if (!Number.isSafeInteger(listing.seed)) return null
    // Whole numbers of our own are written in, which leaves the values one statement may bind to the search.
    const ranges = shuffleRanges(listing.seed!, cursor[0] ?? null)
    past = `(${ranges.map(([low, high]) => `(${RANK} >= ${low} AND ${RANK} < ${high})`).join(' OR ') || '0'}) AND ${LISTED}`
    by = `${RANK} < ${listing.seed}, ${RANK}`
    key = RANK
    places = []
  } else {
    ({ by, past, key } = ORDER_READS[order])
    places = cursor
  }
  return bindOnce(db, `SELECT ${TILE_COLUMNS}, ${key} AS counted FROM (SELECT DISTINCT entry_id FROM (${range})) d CROSS JOIN entry_tags t ON t.tag = 'all' AND t.entry_id = d.entry_id CROSS JOIN entries e ON e.id = d.entry_id WHERE ${tests} AND ${past} ORDER BY ${by} LIMIT ?`,
    [...values, ...places, (listing.limit ?? PAGE) + 1])
}
async function foundPage(db: D1Database, listing: Listing, from: TotalRange & { size: number }) {
  const { results } = await foundPageStatement(db, listing, from)!.all<TileRow & { counted: number }>()
  const shown = results.slice(0, listing.limit ?? PAGE)
  const next = results.length > shown.length ? cursorAt(listing.order ?? ORDER, shown.at(-1)!) : null
  return { tiles: shown.map(({ counted: _, ...row }) => toTile(row)), next, partial: false, read: shown.length }
}

// How many records a search finds, and how many it looks through. Null for a listing that is no search.
export async function searchTotal(db: D1Database, listing: Listing): Promise<{ n: number; floor: boolean; pool: number } | null> {
  const searched = await searchRange(db, listing)
  if (!searched) return null
  const { from, pool } = searched
  if (!from.size) return { n: 0, floor: false, pool }
  const counted = await totalStatement(db, listing, from)!.first<{ n: number }>()
  return { n: counted?.n ?? 0, floor: from.size > TOTAL_READ, pool }
}

// D1 allows at most five terms in a compound SELECT, fewer than the branches a variant search reads.
export const D1_COMPOUND_TERMS_MAX = 5

// The newest records a search finds, at most `limit` from each statement. Each tag or FTS branch of the
// range is read newest first on its own, an equal share of TOTAL_READ each, since the index gives several
// of them in no one order and sorting them all would read every row. D1 caps a compound SELECT at five
// terms, so the branches are split across statements that `searchFound` batches and merges. Hidden and
// merged records are left out.
export function foundStatements(db: D1Database, listing: Listing, from: TotalRange & { size?: number }, limit: number) {
  const plan = listPlan(listing)
  if (!plan) return null
  const { tests, values } = foundFilter(plan, from)
  if (from.shape) {
    const range = `SELECT DISTINCT entry_id FROM (SELECT entry_id FROM entry_shape_codes WHERE method = ? AND code >= ? AND code < ? ORDER BY code, entry_id LIMIT ${TOTAL_READ})`
    return [db.prepare(`SELECT DISTINCT d.entry_id AS id FROM (${range}) d CROSS JOIN entries e ON e.id = d.entry_id WHERE e.hidden_at IS NULL AND e.merged_into IS NULL AND ${tests} ORDER BY d.entry_id DESC LIMIT ?`)
      .bind(from.shape.method, from.shape.code, nextPrefix(from.shape.code), ...values, limit)]
  }
  const tagBranches = from.tag !== undefined ? [from.tag] : [...(from.words ?? [])]
  const ftsBranches = from.tag !== undefined ? [] : [...(from.fts ?? [])]
  const each = branchRows(from, tagBranches.length + ftsBranches.length)
  const branches = [
    ...tagBranches.map(tag => ({ sql: `SELECT entry_id FROM (SELECT entry_id FROM entry_tags WHERE tag = ? ORDER BY entry_id DESC LIMIT ${each})`, value: tag })),
    ...ftsBranches.map(fts => ({ sql: `SELECT entry_id FROM (SELECT rowid AS entry_id FROM entry_fts WHERE entry_fts MATCH ? ORDER BY rowid DESC LIMIT ${each})`, value: fts })),
  ]
  const statements: D1PreparedStatement[] = []
  for (let at = 0; at < branches.length; at += D1_COMPOUND_TERMS_MAX) {
    const part = branches.slice(at, at + D1_COMPOUND_TERMS_MAX)
    const range = part.map(branch => branch.sql).join(' UNION ALL ')
    statements.push(db.prepare(`SELECT DISTINCT d.entry_id AS id FROM (${range}) d CROSS JOIN entries e ON e.id = d.entry_id WHERE e.hidden_at IS NULL AND e.merged_into IS NULL AND ${tests} ORDER BY d.entry_id DESC LIMIT ?`)
      .bind(...part.map(branch => branch.value), ...values, limit))
  }
  return statements
}
export async function searchFound(db: D1Database, listing: Listing, limit: number): Promise<number[] | null> {
  const searched = await searchRange(db, listing)
  if (!searched) return null
  if (!searched.from.size) return []
  const statements = foundStatements(db, listing, searched.from, limit)
  if (!statements?.length) return []
  const answers = await db.batch<{ id: number }>(statements)
  const ids = new Set<number>()
  for (const { results } of answers) for (const row of results) ids.add(row.id)
  return [...ids].sort((a, b) => b - a).slice(0, limit)
}

// The chronology (年表): every dated record in the order of its earliest year, each with the evidence
// that holds that year, read from a place in the year index on. A place is a year and a record, and a
// page starts at its own first row. The decades and their counts come from the counts kept with each write.
export const CHRONICLE_PAGE = 100
export const decadeCountsStatement = (db: D1Database) => db.prepare("SELECT tag, n FROM tag_counts WHERE tag >= 'y:' AND tag < 'y;' AND n > 0")
const CHRONICLE_COLUMNS = `${TILE_COLUMNS}, t.year AS year, s.id AS s_id, s.place AS s_place, ${datingOriginal('s')} AS s_original, c.title AS c_title, c.author AS c_author, c.report_date AS c_report`
const CHRONICLE_FROM = `entry_tags t CROSS JOIN entries e ON e.id = t.entry_id LEFT JOIN sightings s ON s.id = e.first_sighting LEFT JOIN sources c ON c.id = s.source_id`
const CHRONICLE_DATED = `t.tag = 'all' AND t.year IS NOT NULL AND ${LISTED}`
// A page is read forwards from a place, inclusive, or backwards from just before one; both read one row
// past the page, to know whether more lie that way.
export const chronicleStatement = (db: D1Database, at: [number, number], limit = CHRONICLE_PAGE + 1) =>
  db.prepare(`SELECT ${CHRONICLE_COLUMNS} FROM ${CHRONICLE_FROM} WHERE ${CHRONICLE_DATED} AND (t.year, t.entry_id) >= (?, ?) ORDER BY t.year, t.entry_id LIMIT ?`).bind(at[0], at[1], limit)
export const chronicleBackStatement = (db: D1Database, before: [number, number], limit = CHRONICLE_PAGE + 1) =>
  db.prepare(`SELECT ${CHRONICLE_COLUMNS} FROM ${CHRONICLE_FROM} WHERE ${CHRONICLE_DATED} AND (t.year, t.entry_id) < (?, ?) ORDER BY t.year DESC, t.entry_id DESC LIMIT ?`).bind(before[0], before[1], limit)

type ChronicleRow = TileRow & { year: number; s_id: number | null; s_place: string | null; s_original: string | null; c_title: string | null; c_author: string | null; c_report: string | null }
export type ChronicleEntry = { year: number; tile: Tile; sighting: { id: number; place: string | null; title: string | null; author: string | null; date: string | null; vias: (Via & { id: number })[]; cites: ResolvedCite[] } | null }
export type ChroniclePlace = { at: [number, number] } | { before: [number, number] }
const placeOf = (row: { year: number; id: number }) => `${row.year}.${row.id}`
const toEntry = ({ year, s_id, s_place, s_original, c_title, c_author, c_report, ...tile }: ChronicleRow): ChronicleEntry => ({
  year,
  tile: toTile(tile),
  // The date the year was read from: the work's own when it gave the year, else the report's.
  sighting: s_id === null ? null : { id: s_id, place: s_place, title: c_title, author: c_author, date: tile.first_year_kind === 'original' ? s_original : c_report, vias: [], cites: [] },
})

// Each page links to the page just before its first row and the page from the row after its last, so
// going back and forth returns to the same rows.
export async function chronology(db: D1Database, place: ChroniclePlace) {
  const forward = 'at' in place
  const edge = forward ? place.at : place.before
  const [counts, total, read, across] = await db.batch<Record<string, unknown>>([
    decadeCountsStatement(db),
    db.prepare("SELECT n FROM tag_counts WHERE tag = 'all'"),
    forward ? chronicleStatement(db, edge) : chronicleBackStatement(db, edge),
    // Whether anything lies on the other side of the place the page was read from.
    forward ? chronicleBackStatement(db, edge, 1) : chronicleStatement(db, edge, 1),
  ])
  const counted = counts.results as { tag: string; n: number }[], rows = read.results as ChronicleRow[], other = across.results as ChronicleRow[]
  const all = (total.results as { n: number }[])[0]
  const decades = counted.map(row => ({ decade: Number(row.tag.slice(2)), n: row.n })).sort((a, b) => a.decade - b.decade)
  const dated = decades.reduce((sum, row) => sum + row.n, 0)
  const shown = rows.slice(0, CHRONICLE_PAGE)
  if (!forward) shown.reverse()
  const more = rows.length > CHRONICLE_PAGE
  const first = shown[0], last = shown.at(-1)
  const entries = shown.map(toEntry)
  const sightings = entries.flatMap(entry => entry.sighting ? [entry.sighting] : [])
  const reports = entries.flatMap(entry => entry.sighting && secondhand(entry.tile.firstCloseness) ? [entry.sighting.id] : [])
  const [vias, cites] = await Promise.all([viasOfSightings(db, sightings.map(sighting => sighting.id)), citesOfSightings(db, reports)])
  const chains = new Map(withCites(withVias(sightings, vias), cites).map(sighting => [sighting.id, sighting]))
  return {
    decades,
    entries: entries.map(entry => entry.sighting ? { ...entry, sighting: { ...entry.sighting, vias: chains.get(entry.sighting.id)?.vias ?? [], cites: chains.get(entry.sighting.id)?.cites ?? [] } } : entry),
    earlier: first && (forward ? other.length > 0 : more) ? `before=${placeOf(first)}` : null,
    later: forward ? (more ? `at=${placeOf(rows[CHRONICLE_PAGE])}` : null) : last && other.length ? `at=${placeOf(other[0])}` : null,
    dated,
    undated: Math.max(0, (all?.n ?? 0) - dated),
  }
}

// A place in the chronology: from `year.record` on (?at=), the rows before one (?before=), or a decade's start.
export function chroniclePlace(at: string | null, before: string | null, from: string | null): ChroniclePlace | undefined {
  const parse = (text: string) => { const match = /^(0|-?[1-9]\d{0,8})\.([1-9]\d{0,15})$/.exec(text); return match ? [Number(match[1]), Number(match[2])] as [number, number] : undefined }
  if (at !== null) { const found = parse(at); return found && { at: found } }
  if (before !== null) { const found = parse(before); return found && { before: found } }
  if (from !== null) return isDecade(from) ? { at: [decadeStart(Number(from)), 0] } : undefined
  return { at: [YEAR_MIN, 0] }
}

export const MAP_LIMIT = 500
const MAP_COLUMNS = `${TILE_COLUMNS}, s.id AS s_id, s.location AS s_location, s.lat AS s_lat, s.lng AS s_lng, s.place AS s_place, ${datingOriginal('s')} AS s_original, c.title AS c_title, c.author AS c_author, c.report_date AS c_report`
type MapRow = TileRow & { s_id: number; s_location: string | null; s_lat: number | null; s_lng: number | null; s_place: string; s_original: string | null; c_title: string | null; c_author: string | null; c_report: string | null }
export type MapSighting = {
  sighting_id: number
  location: string | null
  lat: number | null
  lng: number | null
  place: string
  title: string | null
  author: string | null
  date: string | null
  tile: Tile
}

// Records placed on the ground through their located sightings. Sightings without a location stay off the map.
export async function locatedRecords(db: D1Database) {
  const [read, total] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT ${MAP_COLUMNS}
      FROM sightings s INDEXED BY sightings_located
      JOIN entries e ON e.id = s.entry_id
      LEFT JOIN sources c ON c.id = s.source_id
      WHERE s.hidden_at IS NULL
        AND (s.location IS NOT NULL OR (s.lat IS NOT NULL AND s.lng IS NOT NULL))
        AND e.hidden_at IS NULL AND e.merged_into IS NULL
      ORDER BY s.entry_id, s.id
      LIMIT ?`).bind(MAP_LIMIT + 1),
    db.prepare("SELECT n FROM tag_counts WHERE tag = 'all'"),
  ])
  const rows = read.results as MapRow[]
  const capped = rows.length > MAP_LIMIT
  const shown = rows.slice(0, MAP_LIMIT)
  const items: MapSighting[] = shown.map(({ s_id, s_location, s_lat, s_lng, s_place, s_original, c_title, c_author, c_report, ...tile }) => ({
    sighting_id: s_id,
    location: s_location,
    lat: s_lat,
    lng: s_lng,
    place: s_place,
    title: c_title,
    author: c_author,
    date: s_original ?? c_report,
    tile: toTile(tile),
  }))
  const locatedEntries = new Set(items.map(item => item.tile.id)).size
  const all = (total.results as { n: number }[])[0]?.n ?? 0
  return {
    items,
    located: locatedEntries,
    unlocated: Math.max(0, all - locatedEntries),
    capped,
  }
}

// The counts a page shows beside its filters. Tags are counted too, and read where they are listed. The
// radical paths (`b!`, `b:`) are stepped over by key, so the read does not grow with them.
export const countsStatement = (db: D1Database) => db.prepare(`SELECT tag, n FROM tag_counts WHERE (tag < 'b!' OR tag >= 'b;') AND n > 0 AND tag NOT LIKE '%|%' AND tag NOT LIKE 't:%' AND tag NOT LIKE 'm:%' AND (tag NOT LIKE 'u:%' OR tag LIKE 'u:planned:%')`)
export async function counts(db: D1Database) {
  const { results } = await countsStatement(db).all<{ tag: string; n: number }>()
  return Object.fromEntries(results.map(row => [row.tag, row.n])) as Record<string, number>
}

// Per-status Unicode block distribution (`u:<status>:<block>`), read as one small primary-key range of `tag_counts`.
export const unicodeBlockCountsStatement = (db: D1Database, status: Status) =>
  db.prepare(`SELECT substr(tag, ?) AS block, n FROM tag_counts WHERE tag >= ? AND tag < ? AND n > 0`)
    .bind(`u:${status}:`.length + 1, `u:${status}:`, `u:${status};`)
export async function unicodeBlockCounts(db: D1Database, status: Status): Promise<UnicodeBlockSlice[]> {
  const { results } = await unicodeBlockCountsStatement(db, status).all<{ block: string; n: number }>()
  return sortUnicodeBlockSlices(
    results
      .filter((row): row is { block: UnicodeBlockId; n: number } => isUnicodeBlock(row.block))
      .map(row => ({ block: row.block, n: row.n })),
  )
}

// All statuses' Unicode block distributions in one primary-key range scan of `tag_counts` (at most 4 * 14 rows).
export const allUnicodeBlockCountsStatement = (db: D1Database) =>
  db.prepare(`SELECT tag, n FROM tag_counts WHERE tag >= 'u:' AND tag < 'u;' AND n > 0`)
export async function allUnicodeBlockCounts(db: D1Database): Promise<Record<Status, UnicodeBlockSlice[]>> {
  const { results } = await allUnicodeBlockCountsStatement(db).all<{ tag: string; n: number }>()
  const grouped: Record<Status, UnicodeBlockSlice[]> = { encoded: [], unifiable: [], homograph: [], variant: [] }
  for (const row of results) {
    const [, status, block] = row.tag.split(':')
    if ((STATUSES as readonly string[]).includes(status) && isUnicodeBlock(block)) {
      grouped[status as Status].push({ block, n: row.n })
    }
  }
  for (const status of STATUSES) grouped[status] = sortUnicodeBlockSlices(grouped[status])
  return grouped
}

// The records each radical path holds, for the paths that can stand as a radical: a Kangxi radical in
// use, any path with enough records and any path a record states. `under` keeps the read to one radical
// and its branches. The paths with enough records are one range of `tag_counts_branches`, the stated
// paths one range of the counts, and the rest is read by key, so the read does not grow with the paths
// that hold fewer and that no record states.
export function radicalCountsStatement(db: D1Database, under?: string) {
  const from = `b:${under ?? ''}`, to = under ? `${from}\u{10FFFF}` : 'b;'
  const stated = `b!${under ?? ''}`, statedTo = under ? `${stated}\u{10FFFF}` : 'b"'
  return db.prepare(`SELECT 0 AS stated, substr(tag, 3) AS path, n FROM tag_counts INDEXED BY tag_counts_branches WHERE tag >= ?1 AND tag < ?2 AND n >= ${BRANCH_MIN}
    UNION ALL SELECT 0, substr(tag, 3), n FROM tag_counts WHERE tag IN (SELECT 'b:' || value FROM json_each(?3)) AND n > 0 AND n < ${BRANCH_MIN}
    UNION ALL SELECT 0, substr(t.tag, 3), t.n FROM tag_counts d CROSS JOIN tag_counts t ON t.tag = 'b:' || substr(d.tag, 3) WHERE d.tag >= ?4 AND d.tag < ?5 AND d.n > 0 AND t.n > 0 AND t.n < ${BRANCH_MIN}
    UNION ALL SELECT 1, substr(tag, 3), n FROM tag_counts WHERE tag >= ?4 AND tag < ?5 AND n > 0`).bind(from, to, JSON.stringify(under ? [under] : KANGXI), stated, statedTo)
}
export async function radicalCounts(db: D1Database, under?: string) {
  const { results } = await radicalCountsStatement(db, under).all<{ stated: number; path: string; n: number }>()
  return { counts: new Map(results.filter(row => !row.stated).map(row => [row.path, row.n])), stated: new Set(results.filter(row => row.stated).map(row => row.path)) }
}

/** The people records name as the maker of their character, those named most first, and how many records name each. */
export const CREATORS_MAX = 200
export const creatorCountsStatement = (db: D1Database) => db.prepare(`SELECT substr(tag, 3) AS name, n FROM tag_counts WHERE tag >= 'm:' AND tag < 'm;' AND n > 0 ORDER BY n DESC, tag LIMIT ${CREATORS_MAX}`)
export async function creatorCounts(db: D1Database) {
  const { results } = await creatorCountsStatement(db).all<{ name: string; n: number }>()
  return results
}

export const TAGS_MAX = 200
export async function tagCounts(db: D1Database) {
  const { results } = await db.prepare(`SELECT substr(tag, 3) AS tag, n FROM tag_counts WHERE tag >= 't:' AND tag < 't;' AND n > 0 ORDER BY n DESC, tag LIMIT ${TAGS_MAX}`).all<{ tag: string; n: number }>()
  return results
}

export type Source = { id: number } & Citation

export const getVisibleSource = (db: D1Database, id: number) => db.prepare(`
  SELECT id, ${CITATION_FIELDS.join(', ')} FROM sources
  WHERE id = ? AND (EXISTS (${CITING}) OR EXISTS (${CITING_AS_VIA}) OR EXISTS (${NAMED_UNSEEN}))
`).bind(id).first<Source>()

/** A picture as a social card crops it: the file, its thumbnail, its size and the characters marked on it. */
export type CardPicture = Pick<StoredImage, 'image_key' | 'thumb_key' | 'image_w' | 'image_h' | 'box'>
const CARD_PICTURE = 'x.image_key, x.thumb_key, x.image_w, x.image_h, x.box'

// A record's cover, by its thumbnail, while a visible sighting still shows it.
export const getCoverPicture = (db: D1Database, thumbKey: string) => db.prepare(`
  SELECT ${CARD_PICTURE} FROM sighting_media x INDEXED BY sighting_media_by_thumb
  JOIN sightings s ON s.id = x.sighting_id JOIN entries e ON e.id = s.entry_id
  WHERE x.thumb_key = ? AND s.hidden_at IS NULL AND ${LIVE}
  LIMIT 1
`).bind(thumbKey).first<CardPicture>()

// A source's cover comes from a visible sighting that cites the work itself.
export const getSourceArtwork = (db: D1Database, id: number) => db.prepare(`
  SELECT ${CARD_PICTURE} FROM sightings s INDEXED BY sightings_by_source
  CROSS JOIN entries e ON e.id = s.entry_id
  JOIN sighting_media x ON x.sighting_id = s.id
  WHERE s.source_id = ? AND s.hidden_at IS NULL AND ${LIVE}
  ORDER BY s.id, x.position
  LIMIT 1
`).bind(id).first<CardPicture>()

export const SOURCE_PAGE = 200

// A source and the records seen in it, each once, with the pages it was seen on.
export type SourceSighting = Pick<Sighting, 'id' | 'entry_id' | 'rev' | 'place' | 'original_date' | 'page' | 'style' | 'note' | 'quotes' | 'media'> & { contexts: Context[]; types: SightingType[]; tile: Tile; via: boolean; vias: (Via & { id: number })[] }
export type SourceNamed = { sighting_id: number; position: number; entry_id: number; place: string; title: string | null; author: string | null; report_date: string | null; original_date: string | null; kind: CiteKind; quote: string | null; note: string | null; tile: Tile }
const SOURCE_SIGHTING = ['rev', 'place', 'original_date', 'page', 'contexts', 'style', 'types', 'note', 'quotes'].map(field => `s.${field} AS s_${field}`).join(', ')

// A source with the visible sightings that cite it, each with its pictures and the record it belongs to:
// first those that cite it as their work, then those found through it. A sighting that cites one source
// both ways is listed once, as its work. Also returns `namedIn`: records naming this source in an unseen cite stub.
export async function sourcePage(db: D1Database, id: number, sort: SourceSightingSort = 'added') {
  // Found through a source: its rows of `sighting_vias`, in the order of their sightings. A sighting that
  // cites the source as its work too is left to the first way.
  const direct = sort === 'book'
    ? { from: 'sightings s INDEXED BY sightings_by_source_book CROSS JOIN entries e ON e.id = s.entry_id', live: 's.source_id = ?', order: 's.page_order, s.char_order, s.id' }
    : { from: 'sightings s INDEXED BY sightings_by_source CROSS JOIN entries e ON e.id = s.entry_id', live: 's.source_id = ?', order: 's.id' }
  const via = { from: 'sighting_vias v INDEXED BY sighting_vias_by_source CROSS JOIN sightings s ON s.id = v.sighting_id CROSS JOIN entries e ON e.id = s.entry_id', live: 'v.source_id = ? AND s.source_id IS NOT v.source_id', order: 'v.sighting_id' }
  const live = (way: typeof direct) => `${way.live} AND s.hidden_at IS NULL AND ${LIVE}`
  const namedQuery = `SELECT ${TILE_COLUMNS}, s.id AS s_id, sc.position AS sc_position, s.place AS s_place, ${datingOriginal('s')} AS s_original_date, cs_src.title AS s_title, cs_src.author AS s_author, cs_src.report_date AS s_report_date, sc.kind AS sc_kind, sc.quote AS sc_quote, sc.note AS sc_note
    FROM sighting_cites sc INDEXED BY sighting_cites_by_source
    CROSS JOIN sightings s ON s.id = sc.sighting_id
    CROSS JOIN entries e ON e.id = s.entry_id
    LEFT JOIN sources cs_src ON cs_src.id = s.source_id
    LEFT JOIN sightings t ON t.id = sc.cited_id
    LEFT JOIN entries te ON te.id = t.entry_id
    WHERE sc.source_id = ? AND s.hidden_at IS NULL AND ${LIVE}
      AND (sc.cited_id IS NULL OR t.id IS NULL OR t.hidden_at IS NOT NULL OR te.hidden_at IS NOT NULL OR te.merged_into IS NOT NULL)
    ORDER BY sc.sighting_id LIMIT ${SOURCE_PAGE}`
  const [found, ...queries] = await db.batch<unknown>([
    db.prepare(`SELECT id, ${CITATION_FIELDS.join(', ')} FROM sources WHERE id = ?`).bind(id),
    ...[direct, via].flatMap(way => [
      db.prepare(`SELECT ${TILE_COLUMNS}, s.id AS s_id, ${SOURCE_SIGHTING} FROM ${way.from} WHERE ${live(way)} ORDER BY ${way.order} LIMIT ${SOURCE_PAGE}`).bind(id),
      // An index on the source does not order a sighting's rows, so the query orders by sighting and the pictures are put in position here.
      db.prepare(`SELECT x.sighting_id, x.position, ${IMAGE_FIELDS.map(field => `x.${field}`).join(', ')} FROM ${way.from} JOIN sighting_media x ON x.sighting_id = s.id WHERE ${live(way)} ORDER BY ${way.order} LIMIT ${SOURCE_PAGE * MEDIA_MAX}`).bind(id),
    ]),
    db.prepare(namedQuery).bind(id),
  ])
  const source = found.results[0] as Source | undefined
  type Row = TileRow & { s_id: number; s_rev: number; s_place: string; s_original_date: string | null; s_page: string | null; s_contexts: string | null; s_style: string | null; s_types: string | null; s_note: string | null; s_quotes: string | null }
  type NamedRow = TileRow & { s_id: number; sc_position: number; s_place: string; s_original_date: string | null; s_title: string | null; s_author: string | null; s_report_date: string | null; sc_kind: CiteKind; sc_quote: string | null; sc_note: string | null }
  const listed = [false, true].flatMap((isVia, way) => withMedia((queries[way * 2].results as Row[]).map(({ s_id, s_rev, s_place, s_original_date, s_page, s_contexts, s_style, s_types, s_note, s_quotes, ...tile }) => ({
    id: s_id, entry_id: tile.id, rev: s_rev, place: s_place, original_date: s_original_date, page: s_page, contexts: parseContexts(s_contexts), style: s_style, note: s_note, quotes: s_quotes, types: parseSightingTypes(s_types), tile: toTile(tile), via: isVia,
  })), (queries[way * 2 + 1].results as (MediaRow & { position: number })[]).sort((a, b) => a.sighting_id - b.sighting_id || a.position - b.position).map(({ position: _, ...image }) => image)) as Omit<SourceSighting, 'vias'>[]).slice(0, SOURCE_PAGE)
  const namedIn: SourceNamed[] = (queries[4].results as NamedRow[]).map(({ s_id, sc_position, s_place, s_original_date, s_title, s_author, s_report_date, sc_kind, sc_quote, sc_note, ...tile }) => ({
    sighting_id: s_id, position: sc_position, entry_id: tile.id, place: s_place, title: s_title, author: s_author, report_date: s_report_date, original_date: s_original_date, kind: sc_kind, quote: sc_quote, note: sc_note, tile: toTile(tile),
  }))
  // A citation is shown while a visible sighting gives it directly, as a via, or as an unseen named older work.
  if (!source || (!listed.length && !namedIn.length)) return null
  return { source, sightings: withVias(listed, await viasOfSightings(db, listed.map(sighting => sighting.id))) as SourceSighting[], namedIn }
}

export const SOURCES_PAGE = 24
// The sightings read for each source and way it is cited, hidden or not, and the records a card draws.
export { SOURCE_CARD_READ } from './source-sightings'
export const SOURCE_CARD_RECORDS = 6

// Where a page of the gallery starts: after the source with this sort key and id. A cursor without a key
// is a place in a list read by id: the newest added, or the undated sources that end a sort by date. Null
// names a cursor of a shape the sort does not take.
export type SourceCursor = { key: number | null; id: number }
export const sourceCursorText = (cursor: SourceCursor) => cursor.key === null ? `${cursor.id}` : `${cursor.key}.${cursor.id}`
export function parseSourceCursor(sort: SourceSort, text: string): SourceCursor | null {
  const match = /^(?:(-?\d{1,9})\.)?([1-9]\d{0,15})$/.exec(text)
  if (!match || !Number.isSafeInteger(Number(match[2]))) return null
  const keyed = match[1] !== undefined
  if (sort === 'new' ? keyed : sort === 'most' ? !keyed || match[1].startsWith('-') : false) return null
  return { key: keyed ? Number(match[1]) : null, id: Number(match[2]) }
}

export type SourceCard = Source & { records: number; cover: string | null; tiles: Tile[] }

// Each order reads one partial index of the sources a visible record cites; a sort by date reads the dated
// ones by year and then the undated ones by id.
const SOURCE_READS = {
  new: { index: 'sources_listed', where: 'c.records > 0', key: null, descending: true },
  most: { index: 'sources_by_records', where: 'c.records > 0', key: 'records', descending: true },
  earliest: { index: 'sources_by_year', where: 'c.records > 0 AND c.year IS NOT NULL', key: 'year', descending: false },
  latest: { index: 'sources_by_year', where: 'c.records > 0 AND c.year IS NOT NULL', key: 'year', descending: true },
  undated: { index: 'sources_undated', where: 'c.records > 0 AND c.year IS NULL', key: null, descending: true },
} as const
type SourceRead = typeof SOURCE_READS[keyof typeof SOURCE_READS]

// Up to `limit` sources in one order after `cursor`. Each reads its first SOURCE_CARD_READ sightings of
// each way from its index and keeps the visible ones, so a source costs the same however long it is.
function sourceRun(db: D1Database, order: SourceRead, cursor: SourceCursor | null, limit: number, publisher: number | null, query: string) {
  const seen = (via: boolean) => `(SELECT json_group_array(json_array(r.entry_id, x.thumb_key)) ${sampledSightings(via)})`
  const direction = order.descending ? 'DESC' : 'ASC', past = order.descending ? '<' : '>'
  const start = order.descending ? Number.MAX_SAFE_INTEGER : YEAR_MIN
  const after = order.key ? `(c.${order.key}, c.id) ${past} (?, ?)` : `c.id ${past} ?`
  const bound = order.key ? [cursor?.key ?? start, cursor?.id ?? start] : [cursor?.id ?? start]
  type Row = Source & { year: number | null; records: number; direct: string; via: string }
  const sorted = `ORDER BY ${order.key ? `c.${order.key} ${direction}, ` : ''}c.id ${direction}`
  const within = `WHERE ${order.where} ${publisher !== null ? 'AND c.publisher_id = ?' : ''} AND ${after} ${sorted} LIMIT ?`
  const cards = `SELECT c.id, ${CITATION_FIELDS.map(field => `c.${field}`).join(', ')}, c.year, c.records, ${seen(false)} AS direct, ${seen(true)} AS via`
  // What a search finds is sorted as a whole, so its page is chosen before any source reads its sightings.
  return db.prepare(query
    ? `WITH page AS MATERIALIZED (SELECT c.id FROM (SELECT DISTINCT source_id FROM (${sourceMatches})) m CROSS JOIN sources c ON c.id = m.source_id ${within}) ${cards} FROM page CROSS JOIN sources c ON c.id = page.id ${sorted}`
    : `${cards} FROM sources c INDEXED BY ${order.index}${publisher !== null ? '_publisher' : ''} ${within}`)
    .bind(...(query ? sourceMatchParams(query) : []), ...(publisher !== null ? [publisher] : []), ...bound, limit).all<Row>().then(({ results }) => results)
}

// A page of the source gallery in one order: its sources, each with the records seen in it, and the cursor
// of the next page.
export async function sourceList(db: D1Database, sort: SourceSort = 'new', cursor: SourceCursor | null = null, publisher: number | null = null, query = '') {
  const dated = sort === 'earliest' || sort === 'latest'
  const tail = dated && cursor !== null && cursor.key === null
  const order = SOURCE_READS[tail ? 'undated' : sort]
  let rows = await sourceRun(db, order, cursor, SOURCES_PAGE + 1, publisher, query)
  if (dated && !tail && rows.length <= SOURCES_PAGE) rows = [...rows, ...await sourceRun(db, SOURCE_READS.undated, null, SOURCES_PAGE + 1 - rows.length, publisher, query)]
  const page = rows.slice(0, SOURCES_PAGE), end = page.at(-1)
  // A page that ends on an undated source goes on among the undated ones, by id.
  const next = rows.length > SOURCES_PAGE && end ? sourceCursorText({ key: order.key === null ? null : order.key === 'year' && end.year === null ? null : end[order.key], id: end.id }) : null
  const cards = page.map(({ direct, via, year: _, ...source }) => {
    const rows = [direct, via].flatMap(list => JSON.parse(list) as [number, string | null][])
    return { ...source, cover: rows.find(([, thumb]) => thumb)?.[1] ?? null, ids: [...new Set(rows.map(([id]) => id))].slice(0, SOURCE_CARD_RECORDS) }
  })
  const drawn = [...new Set(cards.flatMap(card => card.ids))]
  const tiles = await tilesOf(db, drawn)
  return { sources: cards.map(({ ids, ...card }): SourceCard => ({ ...card, tiles: ids.flatMap(id => tiles.get(id) ?? []) })), next }
}

// The tiles of the live records among `ids`, by record.
export async function tilesOf(db: D1Database, ids: readonly number[]) {
  const tiles = new Map<number, Tile>()
  if (!ids.length) return tiles
  const { results } = await db.prepare(`SELECT ${TILE_COLUMNS} FROM json_each(?) j CROSS JOIN entries e ON e.id = j.value WHERE e.hidden_at IS NULL AND e.merged_into IS NULL`).bind(JSON.stringify(ids)).all<TileRow>()
  for (const row of results) tiles.set(row.id, toTile(row))
  return tiles
}

// The records that state this value: the ones described by a sequence, given a code, or related to a character.
export async function claimedBy(db: D1Database, kind: Claim['kind'], value: string, limit = 6) {
  const { results } = await db.prepare('SELECT e.id, e.ids, e.layout, e.cover_key FROM claims k CROSS JOIN entries e ON e.id = k.entry_id WHERE k.kind = ? AND k.value = ? AND e.merged_into IS NULL AND e.hidden_at IS NULL ORDER BY k.entry_id LIMIT ?').bind(kind, value, limit).all<{ id: number; ids: string | null; layout: string | null; cover_key: string | null }>()
  return results
}

// The records that carry this character's Unicode code, however the code was typed: in either case, with or
// without text after it. Each spelling is one range of the index, and the code is then read from what was stored.
export async function encodedAs(db: D1Database, char: string, limit = 6) {
  const code = codePoints(char)
  const read = (prefix: string) => db.prepare("SELECT e.id, e.ids, e.layout, e.cover_key, k.value FROM claims k CROSS JOIN entries e ON e.id = k.entry_id WHERE k.kind = 'encoding' AND k.value >= ? AND k.value < ? AND json_extract(k.data, '$.charset') = 'unicode' AND e.merged_into IS NULL AND e.hidden_at IS NULL ORDER BY k.entry_id LIMIT 50").bind(prefix, `${prefix}\uffff`)
  const found = await db.batch<{ id: number; ids: string | null; layout: string | null; cover_key: string | null; value: string }>([code, code.toLowerCase()].map(read))
  const records = new Map(found.flatMap(({ results }) => results).filter(row => encodedCharacter(row.value) === char).map(({ value: _, ...record }) => [record.id, record]))
  return [...records.values()].sort((a, b) => a.id - b.id).slice(0, limit)
}

// Records already described by this sequence (or a known alternate spelling), offered while someone is adding one.
export async function sameIds(db: D1Database, ids: string, limit = 6) {
  const variants = idsSpellingVariants(ids)
  if (variants.length === 1) return claimedBy(db, 'ids', variants[0], limit)
  const read = (value: string) => db.prepare('SELECT e.id, e.ids, e.layout, e.cover_key FROM claims k CROSS JOIN entries e ON e.id = k.entry_id WHERE k.kind = ? AND k.value = ? AND e.merged_into IS NULL AND e.hidden_at IS NULL ORDER BY k.entry_id LIMIT ?').bind('ids', value, limit)
  const found = await db.batch<{ id: number; ids: string | null; layout: string | null; cover_key: string | null }>(variants.map(read))
  const records = new Map(found.flatMap(({ results }) => results).map(record => [record.id, record]))
  return [...records.values()].sort((a, b) => a.id - b.id).slice(0, limit)
}

export type Bearing = { encoded?: string; relations?: { character: string; relationship: string }[] }

// What a few records say of Unicode: the character a record is encoded as, and the encoded characters it
// is related to, by relationship. One read of their claims by record.
export async function bearings(db: D1Database, ids: number[]): Promise<Map<number, Bearing>> {
  const found = new Map<number, Bearing>()
  if (!ids.length) return found
  const { results } = await db.prepare(`SELECT entry_id, kind, value, data FROM claims WHERE entry_id IN (${ids.map(() => '?').join(',')}) AND kind IN ('encoding', 'relation') ORDER BY entry_id, position`)
    .bind(...ids).all<{ entry_id: number; kind: string; value: string; data: string | null }>()
  for (const row of results) {
    const data = (() => { try { return JSON.parse(row.data ?? 'null') } catch { return null } })()
    const bearing = found.get(row.entry_id) ?? {}
    if (row.kind === 'encoding' && data?.charset === 'unicode' && !bearing.encoded) {
      const char = encodedCharacter(row.value)
      if (char) bearing.encoded = char
    } else if (row.kind === 'relation' && typeof data?.relationship === 'string' && isSingleEncoded(row.value)) {
      (bearing.relations ??= []).push({ character: row.value.normalize('NFC'), relationship: data.relationship })
    }
    found.set(row.entry_id, bearing)
  }
  return found
}

export type Revision = { id: number; entry_id: number; sighting_id: number | null; kind: string; rev: number; snapshot: string; summary: string | null; at: string; redacted_at: string | null; by_id: string; by_name: string; by_agent: string | null; by_model: string | null; cover_key?: string | null; ids?: string | null; sighting_rev?: number | null }

export const HISTORY_PAGE = 60
const REVISION_COLUMNS = 'r.id, r.entry_id, r.sighting_id, r.kind, r.rev, r.snapshot, r.summary, r.at, r.redacted_at'

// A page of one record's journal. Each row carries a whole snapshot, so the page is kept short.
export const ENTRY_HISTORY_PAGE = 200
export async function history(db: D1Database, entry: number, before?: number | null) {
  const { results } = await db.prepare(`SELECT ${REVISION_COLUMNS}, ${WHO_COLUMNS} FROM revisions r ${WHO('r.actor')} WHERE r.entry_id = ? AND r.id < ? ORDER BY r.id DESC LIMIT ${ENTRY_HISTORY_PAGE + 1}`).bind(entry, before ?? Number.MAX_SAFE_INTEGER).all<Revision>()
  return results
}

const FEED_COLUMNS = `${REVISION_COLUMNS}, ${WHO_COLUMNS}, e.cover_key, e.ids, s.rev AS sighting_rev, (s.removed_by IS NOT NULL OR e.removed_by IS NOT NULL) AS removed, ((e.hidden_at IS NULL OR e.removed_by IS NOT NULL AND e.check_id IS NULL) AND e.merged_into IS NULL AND (r.sighting_id IS NULL OR (s.id IS NOT NULL AND (s.hidden_at IS NULL OR s.removed_by IS NOT NULL)))) AS visible`
const FEED_JOINS = `CROSS JOIN entries e ON e.id = r.entry_id LEFT JOIN sightings s ON s.id = r.sighting_id AND s.entry_id = r.entry_id ${WHO('r.actor')}`

/** Whose changes the history lists: everyone's, agents' or people's. */
export type HistoryBy = 'agent' | 'person' | null
export const historyBy = (value: string | null): HistoryBy | undefined => value === null ? null : value === 'agent' || value === 'person' ? value : undefined

export function globalHistoryStatement(db: D1Database, before?: number | null, by: HistoryBy = null) {
  // Range over at most HISTORY_PAGE + 1 revisions, even when every target is private. A list by kind of
  // actor walks `revisions_by_agents` or `revisions_by_people`, whose condition is written out as theirs is.
  const kind = by === 'agent' ? 'r.agent = 1 AND ' : by === 'person' ? 'r.agent = 0 AND ' : ''
  return db.prepare(`SELECT ${FEED_COLUMNS} FROM revisions r ${FEED_JOINS} WHERE ${kind}r.id < ? ORDER BY r.id DESC LIMIT ?`)
    .bind(before ?? Number.MAX_SAFE_INTEGER, HISTORY_PAGE + 1)
}

export async function globalHistory(db: D1Database, before?: number | null, by: HistoryBy = null) {
  const { results } = await globalHistoryStatement(db, before, by).all<Revision & { visible: number }>()
  const rows = results.slice(0, HISTORY_PAGE).filter(row => row.visible).map(({ visible, ...row }) => row)
  return { rows, next: results.length > HISTORY_PAGE ? results[HISTORY_PAGE - 1].id : null }
}

export function personRevisionsStatement(db: D1Database, id: string, before?: number | null) {
  // The account and the anonymous people merged into it share one list. The subquery keeps the
  // revision range on the actor index rather than reading the journal from its newest row.
  return db.prepare(`SELECT ${FEED_COLUMNS} FROM revisions r ${FEED_JOINS} WHERE r.actor IN (SELECT id FROM people WHERE id = ? OR merged_into = ?) AND r.id < ? ORDER BY r.id DESC LIMIT ?`)
    .bind(id, id, before ?? Number.MAX_SAFE_INTEGER, HISTORY_PAGE + 1)
}

export const personRecord = (db: D1Database, id: string) => db.prepare('SELECT id, name, atlas_sub, created_at, merged_into, banned_at FROM people WHERE id = ?').bind(id).first<{ id: string; name: string; atlas_sub: string | null; created_at: string; merged_into: string | null; banned_at: string | null }>()

export async function ofPerson(db: D1Database, id: string, before?: number | null) {
  const person = await personRecord(db, id)
  if (!person) return null
  const { results } = await personRevisionsStatement(db, id, before).all<Revision & { visible: number }>()
  const rows = results.slice(0, HISTORY_PAGE).filter(row => row.visible).map(({ visible, ...row }) => row)
  return { person, rows, next: results.length > HISTORY_PAGE ? results[HISTORY_PAGE - 1].id : null }
}

// The history as people read it: a run of changes one writer made in quick succession is one item, opened to
// see its changes. A page is made from a bounded scan of light rows, and only the changes shown singly are
// read whole.
export const HISTORY_SCAN = 600
/** The fewest changes shown as one run, and the longest pause inside one. */
export const RUN_MIN = 4
export const RUN_PAUSE = 2 * 60 * 1000
/** The most changes a run lists when opened. */
export const RUN_LINES = 200

export type FeedLine = { id: number; entry_id: number; sighting_id: number | null; kind: string; summary: string | null; at: string; ids: string | null; removed: number }
export type FeedRun = { run: number; count: number; from: string; to: string; by_id: string; by_name: string; by_agent: string | null; by_model: string | null; kinds: [string, number][]; summary: string | null; lines: FeedLine[] }
type Scanned = FeedLine & { actor: string; by_id: string; by_name: string; by_agent: string | null; by_model: string | null; visible: number }
export type FeedScope = { where: string; binds: (string | number)[] }
export type FeedCursor = { before?: number | null; after?: number | null; flat?: boolean }

const LINE_COLUMNS = `r.id, r.entry_id, r.sighting_id, CASE WHEN r.kind IN ('hide', 'unhide') AND json_extract(r.snapshot, '$.removed') THEN CASE WHEN r.sighting_id IS NULL THEN CASE r.kind WHEN 'hide' THEN 'remove_record' ELSE 'put_back_record' END ELSE CASE r.kind WHEN 'hide' THEN 'remove' ELSE 'put_back' END END ELSE r.kind END AS kind, CASE WHEN r.redacted_at IS NULL THEN r.summary END AS summary, r.at, r.actor, ${WHO_COLUMNS}, e.ids, (s.removed_by IS NOT NULL OR e.removed_by IS NOT NULL) AS removed, ((e.hidden_at IS NULL OR e.removed_by IS NOT NULL AND e.check_id IS NULL) AND e.merged_into IS NULL AND (r.sighting_id IS NULL OR (s.id IS NOT NULL AND (s.hidden_at IS NULL OR s.removed_by IS NOT NULL)))) AS visible`

export const globalScope = (by: HistoryBy = null): FeedScope => ({ where: by === 'agent' ? 'r.agent = 1 AND ' : by === 'person' ? 'r.agent = 0 AND ' : '', binds: [] })
export const personScope = (id: string): FeedScope => ({ where: 'r.actor IN (SELECT id FROM people WHERE id = ? OR merged_into = ?) AND ', binds: [id, id] })

/** The light rows on one side of a cursor: older than `before`, or newer than `after` and nearest it first. */
export function feedLinesStatement(db: D1Database, scope: FeedScope, cursor: FeedCursor = {}) {
  const range = cursor.after != null ? 'r.id > ? ORDER BY r.id ASC' : 'r.id < ? ORDER BY r.id DESC'
  return db.prepare(`SELECT ${LINE_COLUMNS} FROM revisions r ${FEED_JOINS} WHERE ${scope.where}${range} LIMIT ?`)
    .bind(...scope.binds, cursor.after ?? cursor.before ?? Number.MAX_SAFE_INTEGER, HISTORY_SCAN + 1)
}

export function feedRowsStatement(db: D1Database, ids: number[]) {
  return db.prepare(`SELECT ${FEED_COLUMNS} FROM revisions r ${FEED_JOINS} WHERE r.id IN (${ids.map(() => '?').join(',')}) ORDER BY r.id DESC`).bind(...ids)
}

function runOf(lines: Scanned[]): FeedRun {
  const [newest] = lines, oldest = lines[lines.length - 1]
  const kinds = new Map<string, number>()
  for (const line of lines) kinds.set(line.kind, (kinds.get(line.kind) ?? 0) + 1)
  const summaries = new Set(lines.map(line => line.summary ?? ''))
  return {
    run: newest.id, count: lines.length, from: oldest.at, to: newest.at,
    by_id: newest.by_id, by_name: newest.by_name, by_agent: newest.by_agent, by_model: newest.by_model,
    kinds: [...kinds].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    summary: summaries.size === 1 ? newest.summary : null,
    lines: lines.slice(0, RUN_LINES).map(({ id, entry_id, sighting_id, kind, summary, at, ids, removed }) => ({ id, entry_id, sighting_id, kind, summary, at, ids, removed })),
  }
}

/** A page of the history, newest first, with the cursors of the pages beside it. */
export async function historyFeed(db: D1Database, scope: FeedScope, cursor: FeedCursor = {}) {
  const forward = cursor.after != null
  const { results } = await feedLinesStatement(db, scope, cursor).all<Scanned>()
  const more = results.length > HISTORY_SCAN
  const scanned = results.slice(0, HISTORY_SCAN)
  if (forward) scanned.reverse()
  const clusters: Scanned[][] = []
  for (const line of scanned) {
    if (!line.visible) continue
    const cluster = clusters[clusters.length - 1], last = cluster?.[cluster.length - 1]
    if (last && last.actor === line.actor && Date.parse(last.at) - Date.parse(line.at) <= RUN_PAUSE) cluster.push(line)
    else clusters.push([line])
  }
  // Asked for every change, each stands alone.
  const least = cursor.flat ? Infinity : RUN_MIN
  const all = clusters.flatMap(cluster => cluster.length >= least ? [cluster] : cluster.map(line => [line]))
  const shown = forward ? all.slice(-HISTORY_PAGE) : all.slice(0, HISTORY_PAGE)
  const cut = shown.length < all.length
  // The cursors are the ends of what the page took from the scan: all of it, unless items were left for the
  // next page, so that a stretch of hidden changes is passed over and not read again.
  const taken = (end: 'newest' | 'oldest') => {
    const whole = end === 'newest' ? scanned[0] : scanned[scanned.length - 1]
    const item = end === 'newest' ? shown[0]?.[0] : shown[shown.length - 1]?.at(-1)
    return (cut && (end === 'newest') === forward ? item : whole)?.id ?? null
  }
  const newestId = taken('newest'), oldestId = taken('oldest')
  const singles = shown.filter(cluster => cluster.length < least).map(cluster => cluster[0].id)
  const whole = new Map<number, Revision>()
  if (singles.length) for (const { visible: _, ...row } of (await feedRowsStatement(db, singles).all<Revision & { visible: number }>()).results) whole.set(row.id, row)
  const items = shown.flatMap((cluster): (Revision | FeedRun)[] => cluster.length >= least ? [runOf(cluster)] : whole.has(cluster[0].id) ? [whole.get(cluster[0].id)!] : [])
  return {
    items,
    older: forward ? oldestId : cut || more ? oldestId : null,
    newer: forward ? (cut || more ? newestId : null) : cursor.before != null ? newestId : null,
  }
}

export const REPORT_PAGE = 100

export async function openReports(db: D1Database, after = 0) {
  const { results } = await db.prepare(`SELECT x.id, x.entry_id, x.sighting_id, x.reason, x.at, x.removal, x.merge_with, x.put_back, ${WHO_COLUMNS}, e.cover_key, e.ids, e.hidden_at, e.merged_into, CASE WHEN x.sighting_id IS NULL THEN CASE WHEN e.removed_by IS NULL THEN e.hidden_at END WHEN s.removed_by IS NULL THEN s.hidden_at END AS target_hidden_at FROM reports x ${WHO('x.reporter')} JOIN entries e ON e.id = x.entry_id LEFT JOIN sightings s ON s.id = x.sighting_id AND s.entry_id = x.entry_id WHERE x.resolved_at IS NULL AND x.id > ? ORDER BY x.id LIMIT ?`).bind(after, REPORT_PAGE + 1).all<{ id: number; entry_id: number; sighting_id: number | null; reason: string; at: string; removal: RetireReason | null; merge_with: number | null; put_back: number; by_id: string; by_name: string; by_agent: string | null; by_model: string | null; cover_key: string | null; ids: string | null; hidden_at: string | null; merged_into: number | null; target_hidden_at: string | null }>()
  return { reports: results.slice(0, REPORT_PAGE), next: results.length > REPORT_PAGE ? results[REPORT_PAGE - 1].id : null }
}

// A page counts evidence rows (or one row for an entry without evidence).
// Entries with many sightings continue with their metadata repeated.
export const EXPORT_PAGE_MAX = 200
const EXPORT_SIGHTING_COLUMNS = ['id', 'entry_id', 'first_entry', 'rev', 'source_id', ...OCCURRENCE_FIELDS, 'hidden_at', 'created_by', 'created_at', 'updated_at'] as const
const EXPORT_MEDIA = `(SELECT json_group_array(json_object(${IMAGE_FIELDS.map(field => `'${field}', x.${field}`).join(', ')})) FROM (SELECT * FROM sighting_media WHERE sighting_id = s.id ORDER BY position) x)`
const EXPORT_VIAS = `(SELECT json_group_array(CASE x.pictures WHEN '[]' THEN json_object('id', x.id, 'quote', x.quote, ${CITATION_FIELDS.map(field => `'${field}', x.${field}`).join(', ')}) ELSE json_object('id', x.id, 'quote', x.quote, ${CITATION_FIELDS.map(field => `'${field}', x.${field}`).join(', ')}, 'pictures', json(x.pictures)) END) FROM (SELECT c.*, v.quote, ${VIA_PICTURES} AS pictures FROM sighting_vias v JOIN sources c ON c.id = v.source_id WHERE v.sighting_id = s.id ORDER BY v.position) x)`
const EXPORT_CITES = `(SELECT json_group_array(json_object(
  'kind', x.kind,
  'status', x.status,
  'sighting', x.sighting,
  'entry_id', x.target_entry_id,
  'source_id', x.resolved_source_id,
  'quote', x.quote,
  'note', x.note,
  ${CITATION_FIELDS.map(field => `'${field}', x.${field}`).join(', ')}
)) FROM (
  SELECT sc.kind, sc.quote, sc.note,
    CASE
      WHEN cs.id IS NOT NULL AND cs.hidden_at IS NULL AND ce.hidden_at IS NULL AND ce.merged_into IS NULL THEN 'witness'
      WHEN sc.source_id IS NOT NULL THEN 'unseen'
      ELSE 'removed'
    END AS status,
    CASE
      WHEN cs.id IS NOT NULL AND cs.hidden_at IS NULL AND ce.hidden_at IS NULL AND ce.merged_into IS NULL THEN sc.cited_id
      WHEN sc.source_id IS NOT NULL THEN NULL
      ELSE sc.cited_id
    END AS sighting,
    CASE
      WHEN cs.id IS NOT NULL AND ce.hidden_at IS NULL AND ce.merged_into IS NULL AND (cs.hidden_at IS NULL OR (sc.source_id IS NULL AND cs.removed_by IS NOT NULL)) THEN cs.entry_id
      ELSE NULL
    END AS target_entry_id,
    CASE
      WHEN cs.id IS NOT NULL AND cs.hidden_at IS NULL AND ce.hidden_at IS NULL AND ce.merged_into IS NULL THEN COALESCE(sc.source_id, cs.source_id)
      WHEN sc.source_id IS NOT NULL THEN sc.source_id
      ELSE cs.source_id
    END AS resolved_source_id,
    ${CITATION_FIELDS.map(field => `CASE WHEN (cs.id IS NOT NULL AND cs.hidden_at IS NULL AND ce.hidden_at IS NULL AND ce.merged_into IS NULL) THEN COALESCE(ns.${field}, csrc.${field}) WHEN sc.source_id IS NOT NULL THEN ns.${field} ELSE csrc.${field} END AS ${field}`).join(', ')}
  FROM sighting_cites sc
  LEFT JOIN sources ns ON ns.id = sc.source_id
  LEFT JOIN sightings cs ON cs.id = sc.cited_id
  LEFT JOIN entries ce ON ce.id = cs.entry_id
  LEFT JOIN sources csrc ON csrc.id = cs.source_id
  WHERE sc.sighting_id = s.id
    AND (
      (cs.id IS NOT NULL AND cs.hidden_at IS NULL AND ce.hidden_at IS NULL AND ce.merged_into IS NULL)
      OR sc.source_id IS NOT NULL
      OR (cs.id IS NOT NULL AND cs.hidden_at IS NOT NULL AND cs.removed_by IS NOT NULL AND ce.hidden_at IS NULL AND ce.merged_into IS NULL)
    )
  ORDER BY sc.position
) x)`
const EXPORT_EVIDENCE = `CASE WHEN s.id IS NULL THEN NULL ELSE json_object(${EXPORT_SIGHTING_COLUMNS.map(column => `'${column}', s.${column}`).join(', ')}, ${CITATION_FIELDS.map(field => `'${field}', c.${field}`).join(', ')}, 'vias', json(${EXPORT_VIAS}), 'cites', json(${EXPORT_CITES}), 'media', json(${EXPORT_MEDIA}), 'by_id', COALESCE(m.id, p.id), 'by_name', COALESCE(m.name, p.name), 'by_agent', CASE WHEN p.agent = 1 THEN p.name END, 'by_model', CASE WHEN p.agent = 1 THEN NULLIF(p.agent_model, '') END) END AS evidence_json`
// The name a record is credited to, after the anonymous people merged into an account take its name,
// together with the agent and model names when created by an agent.
const EXPORT_AUTHOR = `(SELECT COALESCE(am.name, ap.name) FROM people ap LEFT JOIN people am ON am.id = ap.merged_into WHERE ap.id = e.created_by) AS created_by_name, (SELECT CASE WHEN ap.agent = 1 THEN ap.name END FROM people ap WHERE ap.id = e.created_by) AS created_by_agent, (SELECT CASE WHEN ap.agent = 1 THEN NULLIF(ap.agent_model, '') END FROM people ap WHERE ap.id = e.created_by) AS created_by_model`
type ExportRow = Entry & { evidence_json: string | null; created_by_name: string | null; created_by_agent: string | null; created_by_model: string | null }
type ReviewState = 'check_id' | 'import_id' | 'reviewed_at' | 'reviewed_by' | 'review_rev' | 'postponed_at' | 'postponed_by' | 'postponed_reason' | 'postponed_note'
export type ExportEntry = Omit<Entry, ReviewState> & { claims: Claim[]; evidence: Sighting[]; created_by_name: string | null; created_by_agent: string | null; created_by_model: string | null }
export async function exportPage(db: D1Database, after: number, limit: number, sightingAfter: number | null = null) {
  const rows: ExportRow[] = []
  if (sightingAfter !== null) {
    const continuation = await db.prepare(`SELECT e.*, ${EXPORT_AUTHOR}, ${EXPORT_EVIDENCE} FROM entries e JOIN sightings s INDEXED BY sightings_visible_export ON s.entry_id = e.id AND s.hidden_at IS NULL ${CITATION} ${WHO('s.created_by')} WHERE e.id = ? AND e.merged_into IS NULL AND e.hidden_at IS NULL AND s.id > ? ORDER BY s.id LIMIT ?`).bind(after, sightingAfter, limit + 1).all<ExportRow>()
    rows.push(...continuation.results)
  }
  if (rows.length <= limit) {
    const following = await db.prepare(`SELECT e.*, ${EXPORT_AUTHOR}, ${EXPORT_EVIDENCE} FROM entries e INDEXED BY entries_live_export LEFT JOIN sightings s INDEXED BY sightings_visible_export ON s.entry_id = e.id AND s.hidden_at IS NULL ${CITATION} ${WHO('s.created_by')} WHERE e.id > ? AND e.merged_into IS NULL AND e.hidden_at IS NULL ORDER BY e.id, s.id LIMIT ?`).bind(after, limit + 1 - rows.length).all<ExportRow>()
    rows.push(...following.results)
  }
  const page: ExportEntry[] = []
  let lastSighting: number | null = null
  // The review of an import is work in progress on the site and stays out of the dataset.
  for (const { evidence_json, check_id, import_id, reviewed_at, reviewed_by, review_rev, postponed_at, postponed_by, postponed_reason, postponed_note, ...entry } of rows.slice(0, limit)) {
    let item = page.at(-1)
    if (!item || item.id !== entry.id) page.push(item = { ...entry, claims: [], evidence: [] })
    const sighting = evidence_json === null ? null : JSON.parse(evidence_json) as Sighting
    if (sighting) item.evidence.push(sighting)
    lastSighting = sighting?.id ?? null
  }
  if (page.length) {
    const { results } = await db.prepare(`SELECT entry_id, ${CLAIM_COLUMNS.join(', ')} FROM claims WHERE entry_id IN (SELECT value FROM json_each(?)) ORDER BY entry_id, position`).bind(JSON.stringify(page.map(entry => entry.id))).all<ClaimRow & { entry_id: number }>()
    const found = new Map(page.map(entry => [entry.id, entry.claims]))
    for (const row of results) found.get(row.entry_id)?.push(toClaim(row))
  }
  return { entries: page, next: rows.length > limit ? page.at(-1)!.id : null, next_sighting: rows.length > limit ? lastSighting : null }
}

export type IndexEntry = {
  id: number
  ids: string | null
  cover_key: string | null
  status: string | null
  description: string | null
  radical: string | null
  strokes: number | null
  first_year: string | null
  first_closeness: string | null
  sightings: number
  claims: Claim[]
}

/** One page of live entries and their claims without evidence rows, for lightweight index consumers. */
export async function exportIndexPage(db: D1Database, after: number, limit: number) {
  const { results: entries } = await db.prepare(
    `SELECT id, ids, cover_key, status, description, radical, strokes, first_year, (SELECT f.closeness FROM sightings f WHERE f.id = first_sighting) AS first_closeness, sightings
     FROM entries INDEXED BY entries_live_export
     WHERE id > ? AND merged_into IS NULL AND hidden_at IS NULL
     ORDER BY id LIMIT ?`,
  ).bind(after, limit + 1).all<Omit<IndexEntry, 'claims'>>()
  const page: IndexEntry[] = entries.slice(0, limit).map(entry => ({ ...entry, claims: [] }))
  if (page.length) {
    // Leave per-entry claim ordering to JS so the IN-list lookup walks `claims_by_entry` without a temp B-tree.
    const { results } = await db.prepare(
      `SELECT entry_id, position, ${CLAIM_COLUMNS.join(', ')}
       FROM claims INDEXED BY claims_by_entry
       WHERE entry_id IN (SELECT value FROM json_each(?))`,
    ).bind(JSON.stringify(page.map(entry => entry.id))).all<ClaimRow & { entry_id: number; position: number }>()
    const found = new Map(page.map(entry => [entry.id, entry.claims]))
    for (const row of [...results].sort((a, b) => a.entry_id - b.entry_id || a.position - b.position)) {
      found.get(row.entry_id)?.push(toClaim(row))
    }
  }
  return { entries: page, next: entries.length > limit ? page.at(-1)!.id : null }
}

/** The script tags a record carries, in the order stated, for labels such as social cards. */
export const entryScriptTagsStatement = (db: D1Database, id: number) => db.prepare(
  `SELECT t.label, t.names
   FROM claims c INDEXED BY claims_by_entry
   JOIN tags t ON t.name = COALESCE((SELECT a.tag FROM tag_aliases a WHERE a.alias = c.value), c.value)
   WHERE c.entry_id = ? AND c.kind = 'tag' AND t.type = 'script'
   ORDER BY c.position LIMIT 4`,
).bind(id)

export async function entryScriptTags(db: D1Database, id: number) {
  const { results } = await entryScriptTagsStatement(db, id).all<{ label: string; names: string }>()
  return results.map(({ label, names }) => {
    try {
      const parsed: unknown = JSON.parse(names || '{}')
      return { label, names: parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, string> : {} }
    } catch { return { label, names: {} } }
  })
}

export const STEMMA_HOPS_MAX = 4
export const STEMMA_NODES_MAX = STEMMA_NODES_LIMIT

/**
 * Multi-hop provenance stemma centered on `entryId`, walking up to 4 hops and 60 nodes across records
 * with one batched pair of indexed queries per hop (starting from hop 1 after seeding hop 0 from `sightingRows`).
 * Returns immediately on merged records so callers can redirect without walking the graph.
 */
export async function entryStemma(db: D1Database, entryId: number): Promise<{ entry: Entry; graph: StemmaGraph; dates: DateBook } | null> {
  const entry = await getEntryRow(db, entryId)
  if (!entry || entry.hidden_at) return null
  if (entry.merged_into) {
    return { entry, dates: new Map(), graph: { entryId, nodes: [], edges: [], unlinkedCount: 0, truncated: false } }
  }
  const own = await sightingRows(db, entryId)
  const visibleOwn = own.filter(sighting => !sighting.hidden_at)
  const seeded = buildEntryStemma(entryId, visibleOwn, undefined, STEMMA_NODES_MAX)
  if (!seeded) {
    return { entry, dates: new Map(), graph: { entryId, nodes: [], edges: [], unlinkedCount: visibleOwn.length, truncated: false } }
  }

  const nodes = new Map<string, StemmaNode>(seeded.nodes.map(node => [node.id, { ...node }]))
  const edges: StemmaEdge[] = [...seeded.edges]
  const edgeKeys = new Set<string>(edges.map(edge => `${edge.from}\u0000${edge.to}\u0000${edge.kind}`))
  const expanded = new Set<number>(visibleOwn.map(sighting => sighting.id))
  const linkedOwn = new Set<number>(seeded.nodes.filter(node => node.kind === 'witness' && node.entryId === entryId && node.sightingId !== null).map(node => node.sightingId!))
  let truncated = Boolean(seeded.truncated)

  // Seed hop 1 frontier with newly discovered 1-hop cross-record witnesses (hop 0 was already loaded by `sightingRows`).
  let frontier = [...new Set(seeded.nodes.filter(node => node.kind === 'witness' && node.sightingId !== null && !expanded.has(node.sightingId)).map(node => node.sightingId!))]

  const putNode = (node: StemmaNode): boolean => {
    const existing = nodes.get(node.id)
    if (existing) {
      if (!existing.thumbKey && node.thumbKey) existing.thumbKey = node.thumbKey
      if (!existing.title && node.title) existing.title = node.title
      if (!existing.date && node.date) existing.date = node.date
      if (!existing.originalDate && node.originalDate) existing.originalDate = node.originalDate
      if (!existing.reportDate && node.reportDate) existing.reportDate = node.reportDate
      return true
    }
    if (nodes.size >= STEMMA_NODES_MAX) {
      truncated = true
      return false
    }
    nodes.set(node.id, node)
    return true
  }

  const addEdge = (edge: StemmaEdge) => {
    if (edge.from === edge.to || !nodes.has(edge.from) || !nodes.has(edge.to)) return
    const key = `${edge.from}\u0000${edge.to}\u0000${edge.kind}`
    if (edgeKeys.has(key)) return
    edgeKeys.add(key)
    edges.push(edge)
  }

  const inLimit = STEMMA_NODES_MAX * 2
  // Hop 0 was loaded by `sightingRows`; walk remaining hops (1 .. STEMMA_HOPS_MAX - 1).
  for (let hop = 1; hop < STEMMA_HOPS_MAX && frontier.length; hop++) {
    const batchIds = frontier.filter(id => !expanded.has(id)).slice(0, 80)
    if (!batchIds.length) break
    for (const id of batchIds) expanded.add(id)
    const placeholders = batchIds.map(() => '?').join(', ')
    const [outRes, inRes] = await db.batch<unknown>([
      db.prepare(`SELECT ${CITE_ROW_COLUMNS} FROM sighting_cites sc ${CITE_JOINS} WHERE sc.sighting_id IN (${placeholders})`).bind(...batchIds),
      db.prepare(`SELECT ${CITED_BY_COLUMNS} FROM sighting_cites sc INDEXED BY sighting_cites_by_cited JOIN sightings s ON s.id = sc.sighting_id JOIN entries e ON e.id = s.entry_id LEFT JOIN sources c ON c.id = s.source_id WHERE sc.cited_id IN (${placeholders}) AND s.hidden_at IS NULL AND ${LIVE} LIMIT ${inLimit + 1}`).bind(...batchIds),
    ])
    const outRows = (await fillRemovedBy(db, outRes.results as CiteQueryRow[])).sort((a, b) => a.sighting_id - b.sighting_id || a.position - b.position)
    const rawIn = inRes.results as CitedByRow[]
    if (rawIn.length > inLimit) truncated = true
    const inRows = rawIn.slice(0, inLimit).sort((a, b) => a.target_id - b.target_id || a.sighting_id - b.sighting_id || a.position - b.position)
    const nextFrontier = new Set<number>()

    for (const row of outRows) {
      const resolved = resolveCiteRow(row)
      if (!resolved) continue
      const toId = witnessNodeId(row.sighting_id)
      if (resolved.status === 'witness' && resolved.target) {
        const fromId = witnessNodeId(resolved.target.id)
        if (putNode({
          id: fromId,
          kind: 'witness',
          sightingId: resolved.target.id,
          entryId: resolved.target.entry_id,
          sourceId: resolved.source_id,
          title: resolved.target.title || resolved.title,
          place: resolved.target.place,
          date: resolved.target.original_date ?? resolved.target.report_date,
          originalDate: resolved.target.original_date,
          reportDate: resolved.target.report_date,
          year: null,
          thumbKey: resolved.target.thumb_key,
        })) {
          if (resolved.target.entry_id === entryId) linkedOwn.add(resolved.target.id)
          addEdge({ from: fromId, to: toId, kind: resolved.kind })
          if (!expanded.has(resolved.target.id)) nextFrontier.add(resolved.target.id)
        }
      } else if (resolved.status === 'unseen' && resolved.source_id !== null) {
        const fromId = unseenNodeId(resolved.source_id)
        if (putNode({
          id: fromId,
          kind: 'unseen',
          sightingId: null,
          entryId: null,
          sourceId: resolved.source_id,
          title: resolved.title || resolved.author || resolved.url,
          place: '',
          date: resolved.report_date,
          originalDate: null,
          reportDate: resolved.report_date,
          year: null,
          thumbKey: null,
        })) {
          addEdge({ from: fromId, to: toId, kind: resolved.kind })
        }
      } else if (resolved.status === 'removed' && resolved.target) {
        const fromId = removedNodeId(resolved.target.id)
        if (putNode({
          id: fromId,
          kind: 'removed',
          sightingId: resolved.target.id,
          entryId: resolved.target.entry_id,
          sourceId: null,
          title: resolved.title || resolved.target.title,
          place: resolved.target.place,
          date: resolved.target.original_date ?? resolved.target.report_date,
          originalDate: resolved.target.original_date,
          reportDate: resolved.target.report_date,
          year: null,
          thumbKey: null,
        })) {
          addEdge({ from: fromId, to: toId, kind: resolved.kind })
        }
      }
    }

    for (const row of inRows) {
      const fromId = witnessNodeId(row.target_id)
      const toId = witnessNodeId(row.sighting_id)
      if (putNode({
        id: toId,
        kind: 'witness',
        sightingId: row.sighting_id,
        entryId: row.entry_id,
        sourceId: null,
        title: row.title,
        place: row.place,
        date: row.original_date ?? row.report_date,
        originalDate: row.original_date,
        reportDate: row.report_date,
        year: null,
        thumbKey: row.thumb_key,
      })) {
        if (row.entry_id === entryId) linkedOwn.add(row.sighting_id)
        addEdge({ from: fromId, to: toId, kind: row.kind })
        if (!expanded.has(row.sighting_id)) nextFrontier.add(row.sighting_id)
      }
    }

    frontier = [...nextFrontier]
  }

  // Probe leftover frontier at hop STEMMA_HOPS_MAX only if not already truncated, avoiding false truncation hints when a chain naturally terminates.
  if (!truncated && frontier.length) {
    const leftover = frontier.filter(id => !expanded.has(id)).slice(0, 80)
    if (leftover.length) {
      const placeholders = leftover.map(() => '?').join(', ')
      const [moreOut, moreIn] = await db.batch<unknown>([
        db.prepare(`SELECT sc.sighting_id, sc.cited_id, sc.source_id FROM sighting_cites sc LEFT JOIN sightings cs ON cs.id = sc.cited_id LEFT JOIN entries ce ON ce.id = cs.entry_id WHERE sc.sighting_id IN (${placeholders}) AND ((cs.id IS NOT NULL AND cs.hidden_at IS NULL AND ce.hidden_at IS NULL AND ce.merged_into IS NULL) OR sc.source_id IS NOT NULL)`).bind(...leftover),
        db.prepare(`SELECT sc.sighting_id, sc.cited_id FROM sighting_cites sc INDEXED BY sighting_cites_by_cited JOIN sightings s ON s.id = sc.sighting_id JOIN entries e ON e.id = s.entry_id WHERE sc.cited_id IN (${placeholders}) AND s.hidden_at IS NULL AND ${LIVE}`).bind(...leftover),
      ])
      for (const row of moreOut.results as { sighting_id: number; cited_id: number | null; source_id: number | null }[]) {
        if (row.cited_id !== null && !nodes.has(witnessNodeId(row.cited_id))) { truncated = true; break }
        if (row.cited_id === null && row.source_id !== null && !nodes.has(unseenNodeId(row.source_id))) { truncated = true; break }
      }
      if (!truncated) {
        for (const row of moreIn.results as { sighting_id: number; cited_id: number }[]) {
          if (!nodes.has(witnessNodeId(row.sighting_id))) { truncated = true; break }
        }
      }
    }
  }

  const allDates = [...nodes.values()].flatMap(node => [node.originalDate, node.reportDate, node.date]).filter((value): value is string => Boolean(value))
  const dates = await readDates(db, allDates)
  const resolvedNodes = [...nodes.values()].map(node => ({ ...node, year: yearFor(node.originalDate, node.reportDate ?? node.date, dates) }))
  const unlinkedCount = Math.max(0, visibleOwn.length - linkedOwn.size)

  return {
    entry,
    dates,
    graph: { entryId, nodes: resolvedNodes, edges, unlinkedCount, truncated },
  }
}

export type ShapeCandidate = {
  id: number
  recordCode: string
  code: string
  exact: boolean
  ids: string | null
  layout: string | null
  glyph: string | null
  cover_key: string | null
  sightings: number
  description: string | null
}

/** Bounded prefix search over `entry_shape_codes` for interactive shape-code input (exact matches first, index-ordered). */
export async function searchByShapeCode(db: D1Database, method: ShapeMethod, prefix: string, limit = 60): Promise<ShapeCandidate[]> {
  prefix = normalizeShapeInput(method, prefix)
  if (!prefix) return []
  const cap = Number.isFinite(limit) ? Math.max(1, Math.min(Math.trunc(limit), 120)) : 60
  const upper = nextPrefix(prefix)
  type Row = { id: number; code: string; ids: string | null; layout: string | null; glyph: string | null; cover_key: string | null; sightings: number; description: string | null }
  const [exactRes, prefixRes] = await db.batch<Row>([
    db.prepare(`
      SELECT sc.entry_id AS id, sc.code, e.ids, e.layout, e.glyph, e.cover_key, e.sightings, e.description
      FROM (
        SELECT entry_id, code FROM entry_shape_codes
        WHERE method = ? AND code = ?
        ORDER BY entry_id
        LIMIT ?
      ) sc
      CROSS JOIN entries e ON e.id = sc.entry_id
      WHERE e.hidden_at IS NULL AND e.merged_into IS NULL
    `).bind(method, prefix, cap * 2),
    db.prepare(`
      SELECT sc.entry_id AS id, sc.code, e.ids, e.layout, e.glyph, e.cover_key, e.sightings, e.description
      FROM (
        SELECT entry_id, code FROM entry_shape_codes
        WHERE method = ? AND code > ? AND code < ?
        ORDER BY code, entry_id
        LIMIT ?
      ) sc
      CROSS JOIN entries e ON e.id = sc.entry_id
      WHERE e.hidden_at IS NULL AND e.merged_into IS NULL
    `).bind(method, prefix, upper, cap * 2),
  ])
  const seen = new Set<number>()
  const out: ShapeCandidate[] = []
  // Rank and deduplicate only the capped pools; repeated codes must not consume the result limit.
  const rows = [...exactRes.results, ...prefixRes.results].sort((a, b) =>
    Number(b.code === prefix) - Number(a.code === prefix)
    || a.code.length - b.code.length || b.sightings - a.sightings
    || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0) || a.id - b.id)
  for (const row of rows) {
    if (seen.has(row.id)) continue
    seen.add(row.id)
    out.push({
      ...row,
      recordCode: recordCode(row.id),
      exact: row.code === prefix,
    })
    if (out.length >= cap) break
  }
  return out
}
