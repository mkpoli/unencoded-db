// The planned CJK Unified Ideographs Extension K: the active candidates of IRG Working Set 2024.
//
// The IRG lists WS2024 as "Version 6.0 in preparation" with its block "TBD"
// (https://www.unicode.org/irg/, IRG N2946 Recommendation M67.05, 2026-10-15), and neither the
// Plane 3 roadmap (https://www.unicode.org/roadmaps/tip/) nor the Pipeline
// (https://www.unicode.org/alloc/Pipeline.html) allocates an Extension K yet. Each earlier working set
// became the next lettered block (WS2015 → G, WS2017 → H, WS2021 → J), so "Extension K" names the
// expected block; its size and code points are unknown and nothing here assigns any.
//
// A record is planned for Extension K when it has no status (it names no encoded character) and holds a
// WS2024 serial that is active in the dated snapshot `ws2024-active.json`. Postponed (pending), unified
// and withdrawn serials are left out, and so is any serial the snapshot does not list.
import type { Claim } from './claims'
import { parseWorkingSetCode } from './irg-ws'
import type { IrgWsEntry } from './irg-ws-candidates'
import type { Status } from './scripts'
import snapshot from './data/ws2024-active.json'

export const EXT_K = 'ext-k' as const

export type ActiveSnapshot = { readonly fetched: string; readonly ranges: readonly (readonly [number, number])[] }

export const WS2024_ACTIVE: ActiveSnapshot = { fetched: snapshot.fetched, ranges: snapshot.ranges.map(([from, to]) => [from, to] as const) }

/** Collapses sorted serial numbers into inclusive `[from, to]` runs. */
export function serialRuns(serials: readonly number[]): [number, number][] {
  const runs: [number, number][] = []
  for (const serial of [...serials].sort((a, b) => a - b)) {
    const last = runs.at(-1)
    if (last && serial <= last[1] + 1) last[1] = Math.max(last[1], serial)
    else runs.push([serial, serial])
  }
  return runs
}

/** The active-serial snapshot of parsed WS2024 entries, as `ws2024-active.json` stores it. */
export function activeSnapshotOf(entries: readonly Pick<IrgWsEntry, 'serial' | 'status'>[], fetched: string): ActiveSnapshot {
  return { fetched, ranges: serialRuns(entries.filter(entry => entry.status === 'active').map(entry => Number(entry.serial))) }
}

/** Whether a WS2024 serial number is active in a snapshot. */
export function activeSerial(serial: number, active: ActiveSnapshot = WS2024_ACTIVE): boolean {
  let low = 0, high = active.ranges.length - 1
  while (low <= high) {
    const mid = (low + high) >> 1
    const [from, to] = active.ranges[mid]
    if (serial < from) high = mid - 1
    else if (serial > to) low = mid + 1
    else return true
  }
  return false
}

/** The active WS2024 codes (`WS2024-00001`) a record's claims name. */
export function activeWs2024Codes(claims: readonly Pick<Claim, 'kind' | 'value' | 'data'>[], active: ActiveSnapshot = WS2024_ACTIVE): string[] {
  const codes = new Set<string>()
  for (const claim of claims) {
    if (claim.kind !== 'encoding' || claim.data?.charset !== 'irg-ws') continue
    const parsed = parseWorkingSetCode(claim.value)
    if (parsed?.ws === 'ws2024' && activeSerial(Number(parsed.serial), active)) codes.add(`WS2024-${parsed.serial}`)
  }
  return [...codes].sort()
}

/** Whether a record is planned for Extension K: it has no status and names an active WS2024 serial. */
export function plannedForExtK(status: Status | null, claims: readonly Pick<Claim, 'kind' | 'value' | 'data'>[], active: ActiveSnapshot = WS2024_ACTIVE): boolean {
  return status === null && activeWs2024Codes(claims, active).length > 0
}
