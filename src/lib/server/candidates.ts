// Records that may describe the same character as a description being typed, found through the part rows of
// `entry_tags`: a `p:<part>` row for each distinct part of each description a record states. The client tiers
// what comes back.
import { assimilationEquivalents } from 'han-compose/assimilation-forms'
import { idsAtLevel, isDescription } from 'ids-input'
import { groupMates } from '$lib/similar'
import { radicalEquivalent } from '$lib/radicals'
import { abstractPart, assimilationStructures } from '$lib/structure'
import { ftsOrTerms } from '$lib/fts'
import { partsOf, sameIds } from './entries'

export const CANDIDATES_MAX = 40
export const SPELLINGS_MAX = 12
export const PER_SPELLING = 200
export const SAME_MAX = 6
/** Characters the typed parts make, at most, and records read for each that name it. */
export const MADE_MAX = 4
export const PER_MADE = 8

/** `descriptions` are every `ids` claim of the record, and `exact` says one is the typed text. */
export type Candidate = { id: number; ids: string | null; layout: string | null; cover_key: string | null; descriptions: string[]; exact: boolean; named?: boolean }

/**
 * The part and abstract-structure rows to read: each distinct part of the query as written, its abstract
 * whole structure (`p:` and `p:s:`), folded base parts (`p:` when changed), IWDS mates, cross-script
 * assimilation structures/parts, and remaining abstract part rows (`p:s:`), up to `SPELLINGS_MAX`.
 */
export function spellings(ids: string, expansion: readonly string[] = []) {
  const own = [...new Set([...partsOf(ids), ...expansion.map(radicalEquivalent)])]
  const assimilatedWhole = assimilationStructures(ids).map(key => `p:${key}`)
  const assimilatedParts = own.flatMap(part => assimilationEquivalents(part).map(mate => `p:${radicalEquivalent(mate)}`))
  const structure = idsAtLevel(ids, 'structure')
  const whole = isDescription(structure) ? [`p:${structure}`, `p:s:${structure}`] : []
  const foldedBases = own.flatMap(part => { const base = abstractPart(part); return base !== part ? [`p:${base}`] : [] })
  const mates = own.flatMap(groupMates).map(part => `p:${part}`)
  const abstractParts = own.map(part => `p:s:${abstractPart(part)}`)
  return [...new Set([...own.map(part => `p:${part}`), ...whole, ...foldedBases, ...mates, ...assimilatedWhole, ...assimilatedParts, ...abstractParts])].slice(0, SPELLINGS_MAX)
}

export const spellingStatement = (db: D1Database, tag: string) =>
  db.prepare('SELECT entry_id FROM entry_tags WHERE tag = ? ORDER BY entry_id DESC LIMIT ?').bind(tag, PER_SPELLING)

/** The newest records whose own text or evidence has this full-text term, comments left out. */
export const namingStatement = (db: D1Database, term: string) =>
  db.prepare('SELECT rowid AS entry_id FROM entry_fts WHERE entry_fts MATCH ? ORDER BY rowid DESC LIMIT ?').bind(`{description claims sources mentions} : ${term}`, PER_MADE)

/** The descriptions of these records, in the order they state them. */
export const descriptionsStatement = (db: D1Database, ids: readonly number[]) =>
  db.prepare(`SELECT entry_id, value FROM claims WHERE entry_id IN (${ids.map(() => '?').join(',')}) AND +kind = 'ids' ORDER BY entry_id, position`).bind(...ids)

export const loadStatement = (db: D1Database, ids: readonly number[]) =>
  db.prepare(`SELECT id, ids, layout, cover_key FROM entries WHERE id IN (${ids.map(() => '?').join(',')}) AND merged_into IS NULL AND hidden_at IS NULL`).bind(...ids)

/** Up to `CANDIDATES_MAX` visible records, never `exclude` (the record being edited): those described by exactly this sequence, then those sharing the most distinct parts with it, newest first among equals. */
export async function candidates(db: D1Database, ids: string, expansion: readonly string[] = [], exclude: number | null = null, made: readonly string[] = []): Promise<Candidate[]> {
  const exact = (await sameIds(db, ids, SAME_MAX + 1)).filter(record => record.id !== exclude).slice(0, SAME_MAX)
  const tags = spellings(ids, expansion)
  // A record that names a character the parts make, as a related character, a code or a word, is read by its text.
  const words = [...new Set(made)].slice(0, MADE_MAX).flatMap(char => ftsOrTerms([char]) ?? [])
  const hits = new Map<number, number>(), naming = new Set<number>()
  if (tags.length || words.length) {
    const read = await db.batch([...tags.map(tag => spellingStatement(db, tag)), ...words.map(word => namingStatement(db, word))]) as { results: { entry_id: number }[] }[]
    for (const { results } of read.slice(0, tags.length)) for (const { entry_id } of results) hits.set(entry_id, (hits.get(entry_id) ?? 0) + 1)
    for (const { results } of read.slice(tags.length)) for (const { entry_id } of results) naming.add(entry_id)
    if (exclude !== null) { hits.delete(exclude); naming.delete(exclude) }
  }
  const exactIds = new Set(exact.map(record => record.id))
  const shared = [...hits].filter(([id]) => !exactIds.has(id)).sort((a, b) => b[1] - a[1] || b[0] - a[0]).slice(0, CANDIDATES_MAX - exact.length).map(([id]) => id)
  const top = [...new Set([...shared, ...[...naming].filter(id => !exactIds.has(id))])]
  const rows = top.length ? (await loadStatement(db, top).all<Omit<Candidate, 'descriptions' | 'exact'>>()).results : []
  const byId = new Map(rows.map(row => [row.id, row]))
  const records: Omit<Candidate, 'descriptions'>[] = [...exact.map(record => ({ ...record, exact: true })), ...top.flatMap(id => byId.get(id) ?? []).map(record => ({ ...record, exact: false, ...(naming.has(record.id) ? { named: true } : {}) }))]
  if (!records.length) return []
  const held = new Map<number, string[]>()
  for (const { entry_id, value } of (await descriptionsStatement(db, records.map(record => record.id)).all<{ entry_id: number; value: string }>()).results) held.set(entry_id, [...(held.get(entry_id) ?? []), value])
  return records.map(record => ({ ...record, descriptions: held.get(record.id) ?? [] }))
}
