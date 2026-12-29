/** The site warns a person once this many of their characters were retired or refused for want of a source within so many days. */
export const WARN_AT = 3
export const WARN_DAYS = 7
/** The reasons of a retired number that count towards a warning. */
export const SOURCELESS = ['none', 'self', 'invalid'] as const
export const isSourceless = (reason: string) => SOURCELESS.some(item => item === reason)
export const WARNING_NOTE_MAX = 500

/** A record by its id, with its description when it is read for the person warned, or the description of a new one the
 * site refused. */
export type WarnedRecord = { id: number; ids?: string | null } | { id?: undefined; ids: string }
export type Warning = { id: number; at: string; note: string | null; records: WarnedRecord[] }

/** The errors that refuse a new record for want of a source. */
const UNSOURCED = ['evidence', 'compositionLink', 'ownLink']
export const isUnsourced = (error: string) => UNSOURCED.includes(error)
