export const STATUSES = ['encoded', 'unifiable', 'homograph', 'variant'] as const
export type Status = (typeof STATUSES)[number]

// The most vias a sighting's chain holds.
export const VIAS_MAX = 4
// The most older works a sighting cites, re-sets, or derives from.
export const CITES_MAX = 8
export const CITE_KINDS = ['quotes', 'edition', 'derived'] as const
export type CiteKind = (typeof CITE_KINDS)[number]
export const isCiteKind = (value: unknown): value is CiteKind => typeof value === 'string' && (CITE_KINDS as readonly string[]).includes(value)
// How a character appears in a source. One page can show it several ways, as in both the title and the text.
export const CONTEXTS = ['running_text', 'heading', 'logo', 'handwriting', 'other'] as const
export type Context = (typeof CONTEXTS)[number]
export const STYLES = ['regular', 'semi_cursive', 'seal', 'clerical', 'other'] as const

// What one source provides: it may mention a character as a topic, attest it in running text, describe its
// shape, give a meaning or a reading, or relate it to another character. A dictionary entry often does
// several at once.
export const SIGHTING_TYPES = ['mention', 'attestation', 'description', 'definition', 'reading', 'relation'] as const
export type SightingType = (typeof SIGHTING_TYPES)[number]

// A source nobody else can look up: a letter, a private message, a conversation. Other sources have no kind.
export const SOURCE_KINDS = ['personal'] as const
export type SourceKind = (typeof SOURCE_KINDS)[number]
export const sourceKind = (raw: string | null | undefined): SourceKind | null => SOURCE_KINDS.find(kind => kind === raw) ?? null

// The kind of publication a citation names. A publisher is filed under the kinds of the sources that cite it.
export const PUBLICATION_KINDS = ['book', 'journal', 'newspaper', 'audiovisual', 'electronic', 'website', 'other'] as const
export type PublicationKind = (typeof PUBLICATION_KINDS)[number]
export const publicationKind = (raw: string | null | undefined): PublicationKind | null => PUBLICATION_KINDS.find(kind => kind === raw) ?? null

// How close a sighting stands to the original: the work itself or a direct reproduction of it (a photo, a scan, a
// rubbing, a tracing, a line drawing); a compilation, a dictionary or a typeset transcription that names its own
// source, or one that names none; or a form given from memory. One work can hold entries of either secondary kind.
export const CLOSENESS = ['primary', 'secondary_cited', 'secondary_uncited', 'memory'] as const
export type Closeness = (typeof CLOSENESS)[number]
export const closenessOf = (raw: string | null | undefined): Closeness | null => CLOSENESS.find(kind => kind === raw) ?? null
// Evidence is read closest first: primary, then evidence nobody has judged, then the secondary kinds and memory.
const CLOSENESS_RANK: Record<Closeness, number> = { primary: 0, secondary_cited: 2, secondary_uncited: 3, memory: 4 }
export const closenessRank = (raw: string | null | undefined) => { const kind = closenessOf(raw); return kind ? CLOSENESS_RANK[kind] : 1 }
// A compilation, a dictionary or a memory reports a form at second hand. Evidence nobody has judged is not called so.
export const secondhand = (raw: string | null | undefined) => closenessRank(raw) > 1
// Only a primary sighting, or one nobody has judged, dates the work it reproduces; a second-hand report is dated by itself.
export const datesOriginal = (raw: string | null | undefined) => !secondhand(raw)
// The same rule in SQL: a sighting's original date where it dates the sighting, else null.
export const datingOriginal = (alias: string) => `CASE WHEN ${alias}.closeness IS NULL OR ${alias}.closeness = 'primary' THEN ${alias}.original_date END`

// A sighting stores the options chosen from a list as a JSON array in the order of the list, or null for none.
function parseChosen<T extends string>(options: readonly T[], raw: string | null | undefined): T[] {
  try {
    const value: unknown = JSON.parse(raw || '[]')
    return Array.isArray(value) ? options.filter(option => value.includes(option)) : []
  } catch { return [] }
}
function isStoredChosen(options: readonly string[], raw: string | null): boolean {
  if (raw === null) return true
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) && value.length <= options.length && value.every(item => options.includes(item))
  } catch { return false }
}
export const storeChosen = (options: readonly string[], chosen: ReadonlySet<string>) => {
  const kept = options.filter(option => chosen.has(option))
  return kept.length ? JSON.stringify(kept) : null
}
export const parseSightingTypes = (raw: string | null | undefined) => parseChosen(SIGHTING_TYPES, raw)
export const isStoredSightingTypes = (raw: string | null) => isStoredChosen(SIGHTING_TYPES, raw)
export const parseContexts = (raw: string | null | undefined) => parseChosen(CONTEXTS, raw)
export const isStoredContexts = (raw: string | null) => isStoredChosen(CONTEXTS, raw)

// A form that holds several sightings opens each of them with this field, so the fields after it, up to
// the next one, are read as that sighting's.
export const SIGHTING_START = 'sighting_start'

export const NEEDS = ['image', 'ids', 'source', 'unseen', 'derived', 'review'] as const
export type Need = (typeof NEEDS)[number]

/** The tag of a character its author made up. Its evidence says where it was published and who took it up. */
export const SELF_MADE_TAG = '自造字'
