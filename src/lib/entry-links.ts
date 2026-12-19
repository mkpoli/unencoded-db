// Pure helpers for the batch provenance wiring form (`/[code]/links`):
// chronological ordering, in-memory batch cycle detection, and live Stemma Strip preview synthesis.
import { parseSightingRef, parseYear } from './cites'
import type { DateReading } from './dates'
import { datesOriginal, type CiteKind } from './scripts'
import type { ResolvedCite, Sighting } from './server/entries'

export type LinkEdgeDraft = {
  kind: CiteKind
  note: string
}

export type LinkRowDraft = {
  edges: Record<number, LinkEdgeDraft>
  cross: string
  crossKind: CiteKind
  crossNote: string
}

export type LinkBoardDraft = Record<number, LinkRowDraft>

function witnessYear(
  sighting: { original_date: string | null; report_date: string | null; closeness?: string | null },
  dates?: ReadonlyMap<string, DateReading | null>,
): number | null {
  const original = datesOriginal(sighting.closeness) ? parseYear(sighting.original_date, dates) : null
  const report = parseYear(sighting.report_date, dates)
  if (original !== null && report !== null) return Math.min(original, report)
  return original ?? report
}

/** Sorts sightings earliest-dated first, undated last, tie-broken by sighting id. */
export function sortSightingsChronologically<
  T extends { id: number; original_date: string | null; report_date: string | null; closeness?: string | null },
>(sightings: readonly T[], dates?: ReadonlyMap<string, DateReading | null>): T[] {
  return [...sightings].sort((a, b) => {
    const ya = witnessYear(a, dates)
    const yb = witnessYear(b, dates)
    if (ya !== null && yb !== null && ya !== yb) return ya - yb
    if (ya !== null) return -1
    if (yb !== null) return 1
    return a.id - b.id
  })
}

/** Returns true if the directed graph `node -> citedTargets` contains any cycle (including self-loops). */
export function detectBatchCycles(adjacency: ReadonlyMap<number, readonly number[]>): boolean {
  // 0 = unvisited, 1 = visiting, 2 = done
  const state = new Map<number, 1 | 2>()
  const dfs = (node: number): boolean => {
    state.set(node, 1)
    for (const next of adjacency.get(node) ?? []) {
      const s = state.get(next)
      if (s === 1) return true
      if (s === undefined && dfs(next)) return true
    }
    state.set(node, 2)
    return false
  }
  for (const node of adjacency.keys()) {
    if (state.get(node) === undefined && dfs(node)) return true
  }
  return false
}

/** Builds the initial interactive wiring state from a record's loaded sightings. */
export function initialLinkDraft(sightings: readonly Sighting[]): LinkBoardDraft {
  const draft: LinkBoardDraft = {}
  for (const sighting of sightings) {
    const edges: Record<number, LinkEdgeDraft> = {}
    for (const cite of sighting.cites) {
      if (cite.status === 'witness' && cite.sighting !== null) {
        edges[cite.sighting] = { kind: cite.kind, note: cite.note ?? '' }
      }
    }
    draft[sighting.id] = { edges, cross: '', crossKind: 'quotes', crossNote: '' }
  }
  return draft
}

/**
 * Applies a live working `LinkBoardDraft` onto loaded sightings so `buildEntryStemma` renders an
 * instant preview of the updated graph while keeping unseen stubs and removed fallbacks intact.
 */
export function applyDraftToSightings(sightings: readonly Sighting[], draft: LinkBoardDraft): Sighting[] {
  const byId = new Map(sightings.map(sighting => [sighting.id, sighting]))
  const existingCrossTarget = new Map<number, NonNullable<ResolvedCite['target']>>()
  for (const sighting of sightings) {
    for (const cite of sighting.cites) {
      if (cite.status === 'witness' && cite.target && !byId.has(cite.target.id)) {
        existingCrossTarget.set(cite.target.id, cite.target)
      }
    }
  }

  return sightings.map(sighting => {
    const row = draft[sighting.id]
    if (!row) return sighting
    const preserved = sighting.cites.filter(cite => cite.status !== 'witness')
    const existingByTarget = new Map<number, ResolvedCite>()
    for (const cite of sighting.cites) {
      if (cite.status === 'witness' && cite.sighting !== null) existingByTarget.set(cite.sighting, cite)
    }

    const nextWitnessCites: ResolvedCite[] = []
    const addedTargets = new Set<number>()

    const pushTarget = (targetId: number, kind: CiteKind, note: string) => {
      if (targetId === sighting.id || addedTargets.has(targetId)) return
      addedTargets.add(targetId)
      const prev = existingByTarget.get(targetId)
      if (prev) {
        nextWitnessCites.push({
          ...prev,
          kind,
          quote: kind === 'edition' ? null : prev.quote,
          note: kind === 'derived' ? (note.trim() || prev.note) : (kind === 'edition' ? null : prev.note),
        })
        return
      }
      const local = byId.get(targetId)
      const target = local
        ? {
            id: local.id,
            entry_id: local.entry_id,
            title: local.title,
            place: local.place,
            author: local.author,
            report_date: local.report_date,
            original_date: local.original_date,
            thumb_key: local.media[0]?.thumb_key ?? null,
          }
        : existingCrossTarget.get(targetId) ?? null
      if (!target) return
      nextWitnessCites.push({
        kind,
        sighting: targetId,
        url: null,
        title: null,
        author: null,
        publisher: null,
        report_date: null,
        container: null,
        source_kind: null,
        publication_kind: null,
        volume: null,
        number: null,
        quote: null,
        note: kind === 'derived' ? (note.trim() || null) : null,
        source_id: null,
        status: 'witness',
        target,
      })
    }

    for (const [rawId, edge] of Object.entries(row.edges)) {
      const targetId = Number(rawId)
      if (Number.isSafeInteger(targetId) && targetId > 0) pushTarget(targetId, edge.kind, edge.note)
    }
    const crossId = parseSightingRef(row.cross)
    if (crossId !== null) pushTarget(crossId, row.crossKind, row.crossNote)

    return {
      ...sighting,
      cites: [...preserved, ...nextWitnessCites],
    }
  })
}
