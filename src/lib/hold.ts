/** Days a pause of adding and editing lasts: the first one, and every later one. */
export const PAUSE_DAYS = [7, 30] as const
export const HOLD_KINDS = ['pause', 'stop'] as const
export type HoldKind = (typeof HOLD_KINDS)[number]
export type Hold = { id: number; kind: HoldKind; at: string; until: string | null; note: string; records: number[]; sourced: number[] }
/** How a record a pause names stands for the person paused: its source may be added, it waits for a moderator, it has one, or neither applies. */
export type NamedRecord = { id: number; state: 'open' | 'proposed' | 'sourced' | 'closed' }
/** A hold as moderators see it. */
export type GivenHold = Hold & { person: string; name: string; by_name: string; ended_at: string | null; ended_by_name: string | null }
/** Records passed one after the other that end a check. */
export const CHECK_PASSES = 5
/** A check: the person's new records are shown once a moderator has passed them. */
export type Check = { id: number; at: string; note: string; streak: number }
/** A check as moderators see it. */
export type GivenCheck = Check & { person: string; name: string; by_name: string; ended_at: string | null; ended_by_name: string | null; waiting: number }
