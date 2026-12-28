/** An account retires a record's number, by removing or merging it, once it has saved more than this many changes. */
export const RETIRE_OVER = 100

/** Why a number is retired. `other` says why in words; the rest may add some. */
export const RETIRE_REASONS = ['none', 'self', 'invalid', 'meaningless', 'other'] as const
export type RetireReason = (typeof RETIRE_REASONS)[number]
export const retireReason = (value: unknown): RetireReason | null => RETIRE_REASONS.find(reason => reason === value) ?? null

export const RETIRED_KINDS = ['removed', 'merged'] as const
export type RetiredKind = (typeof RETIRED_KINDS)[number]
