/** Why an imported record is postponed during bulk-import review. `other` requires a note. */
export const POSTPONE_REASONS = ['ids_wrong', 'unclear_evidence', 'data_wrong', 'other'] as const
export type PostponeReason = (typeof POSTPONE_REASONS)[number]
export const postponeReason = (value: unknown): PostponeReason | null => POSTPONE_REASONS.find(reason => reason === value) ?? null
