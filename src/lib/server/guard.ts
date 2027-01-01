import { error, type RequestEvent } from '@sveltejs/kit'
import { parseRecordUrlCode } from '$lib/code'
import { addressHeld, holdOf, maySource } from './hold'
import { hashHex } from './image'

const address = (event: RequestEvent) => { try { return event.getClientAddress() } catch { return 'local' } }

export function env(event: RequestEvent) {
  const found = event.platform?.env
  if (!found) error(500, 'No platform bindings')
  return found
}

type WriteLimit = 'ADDS' | 'EDITS'
const checked = new WeakMap<RequestEvent, Set<WriteLimit>>()

// Match the first named action exactly as SvelteKit does. Keep this in step with
// the guarded actions so their rate and ban checks run before reading the body.
export function writeLimitFor(event: RequestEvent): WriteLimit | null {
  if (event.request.method !== 'POST') return null
  let action = 'default'
  for (const [key] of event.url.searchParams) {
    if (key.startsWith('/')) { action = key.slice(1); break }
  }
  switch (event.route?.id) {
    case '/[locale]/new':
    case '/[locale]/batch': return action === 'default' ? 'ADDS' : null
    case '/[locale]/[code=recordCode]': return ['edit', 'comment', 'hideComment', 'unhideComment', 'putBack', 'review'].includes(action) ? 'EDITS' : null
    case '/[locale]/imports/[id]': return ['review', 'batchReview', 'postpone', 'unpostpone', 'refuse', 'restore'].includes(action) ? 'EDITS' : null
    case '/[locale]/imports/checks/[id]': return action === 'pass' || action === 'refuse' ? 'EDITS' : null
    case '/[locale]/[code=recordCode]/sighting/[sighting]/split':
    case '/[locale]/[code=recordCode]/sighting/new': return action === 'default' ? 'ADDS' : null
    case '/[locale]/source/[id]': return ['addAlias', 'removeAlias', 'addArchive', 'removeArchive', 'archiveNow', 'editCitation'].includes(action) ? 'EDITS' : null
    case '/api/tags': return action === 'default' ? 'EDITS' : null
    case '/oauth/register':
    case '/oauth/token':
    case '/oauth/revoke':
    case '/[locale]/oauth/authorize':
    case '/[locale]/me':
    case '/[locale]/notifications':
    case '/api/favourites':
    case '/api/report':
    case '/api/pdf-page':
    case '/api/sightings/[id]/marks':
    case '/[locale]/[code=recordCode]/report':
    case '/[locale]/[code=recordCode]/remove':
    case '/[locale]/[code=recordCode]/links':
    case '/[locale]/[code=recordCode]/sighting/[sighting]/remove':
    case '/[locale]/[code=recordCode]/sighting/[sighting]/move':
    case '/[locale]/[code=recordCode]/sighting/[sighting]/edit': return action === 'default' ? 'EDITS' : null
    case '/[locale]/[code=recordCode]/duplicate': return action === 'merge' || action === 'apart' ? 'EDITS' : null
    case '/[locale]/[code=recordCode]/history': return ['restore', 'redact', 'thank', 'putBack', 'unmerge'].includes(action) ? 'EDITS' : null
    case '/[locale]/u/[id]': return ['merge', 'warn', 'hold', 'endHold', 'check', 'endCheck'].includes(action) ? 'EDITS' : null
    case '/[locale]/moderate': return ['restoreEntry', 'restoreSighting', 'hide', 'unhide', 'resolve'].includes(action) ? 'EDITS' : null
    default: return null
  }
}

// The actions only a moderator takes. Keep this in step with the actions that guard themselves as moderation.
export function moderationAction(event: RequestEvent) {
  if (event.route?.id === '/[locale]/moderate' || event.route?.id === '/[locale]/imports/checks/[id]') return true
  const route = event.route?.id
  if (route !== '/[locale]/[code=recordCode]' && route !== '/[locale]/u/[id]') return false
  for (const [key] of event.url.searchParams) if (key.startsWith('/')) return route === '/[locale]/u/[id]' ? ['/merge', '/warn', '/hold', '/endHold', '/check', '/endCheck'].includes(key) : key === '/hideComment' || key === '/unhideComment'
  return false
}

// Moderation writes remain available during a freeze, subject to authorization and limits.
// `holds` is false for the check before a page is resolved, so that the refusal of a held person shows in the page itself.
export async function guardWrite(event: RequestEvent, limit: WriteLimit, moderation = false, holds = true) {
  const bindings = env(event)
  if (moderation && (!event.locals.person?.moderator || event.locals.person.banned)) error(403)
  if (bindings.WRITES_PAUSED === '1' && !moderation) error(503, 'paused')
  if (event.locals.person?.banned) error(403, 'banned')
  if (checked.get(event)?.has(limit)) return holds && !moderation && changesRecords(event) ? guardHold(event, sourcedBy(event)) : undefined
  const limiter = bindings[limit]
  if (limiter && !(await limiter.limit({ key: address(event) })).success) error(429, 'slow')
  const limits = checked.get(event) ?? new Set<WriteLimit>()
  limits.add(limit)
  checked.set(event, limits)
  if (holds && !moderation && changesRecords(event)) await guardHold(event, sourcedBy(event))
}

// What a person who is held may still do: answer, report, thank, and look after their own page. The agent endpoint
// says for itself which of its tools change records.
const STAYS_OPEN = new Set(['/mcp', '/oauth/register', '/oauth/token', '/oauth/revoke', '/[locale]/oauth/authorize', '/[locale]/me', '/[locale]/notifications', '/api/favourites', '/api/report', '/api/pdf-page', '/[locale]/[code=recordCode]/report'])
function changesRecords(event: RequestEvent) {
  const route = event.route?.id ?? ''
  if (STAYS_OPEN.has(route)) return false
  const action = [...event.url.searchParams.keys()].find(key => key.startsWith('/'))
  return !(route === '/[locale]/[code=recordCode]' && action === '/comment') && !(route === '/[locale]/[code=recordCode]/history' && action === '/thank')
}

const sourcedBy = (event: RequestEvent) => event.route?.id === '/[locale]/[code=recordCode]/sighting/new' ? parseRecordUrlCode(event.params.code ?? '') : null

/** Refuses a person whose adding and editing is paused or stopped, and asks a new visitor at the address of one without
 * an account to sign in. `sourcing` is the record that evidence is added to: a paused person may add it to those the
 * pause names. */
export async function guardHold(event: RequestEvent, sourcing: number | null = null) {
  const db = env(event).DB, person = event.locals.person
  if (person?.moderator) return
  const hold = await holdOf(db, person)
  if (hold && sourcing !== null && maySource(hold, sourcing)) return
  if (hold) error(403, hold.kind === 'stop' ? 'stopped' : 'held')
  if (!person?.atlas && await addressHeld(db, await ipHash(event), person)) error(403, 'signin')
}

// Takes `extra` more of the limiter's allowance for a request that saves several records. The request itself
// has paid for one in `guardWrite`. A false answer means the allowance is spent: nothing should be written.
export async function chargeWrites(event: RequestEvent, limit: WriteLimit, extra: number) {
  const limiter = env(event)[limit]
  if (!limiter) return true
  for (let i = 0; i < extra; i++) if (!(await limiter.limit({ key: address(event) })).success) return false
  return true
}

// Kept with a write so that a moderator can see that two writes share an address, without keeping the address.
export async function ipHash(event: RequestEvent) {
  const salt = env(event).IP_SALT
  return salt ? (await hashHex(salt + address(event))).slice(0, 24) : null
}
