import { error, fail, redirect } from '@sveltejs/kit'
import { postponeReason } from '$lib/postpone'
import { retireReason } from '$lib/retire'
import { getEntryRow, retiredAt } from '$lib/server/entries'
import { tileGlyphs } from '$lib/server/glyphs'
import { chargeWrites, env, guardWrite, ipHash } from '$lib/server/guard'
import {
  batchSetEntriesReviewed,
  getImport,
  IMPORT_ENTRIES_PAGE,
  importEntries,
  postponedImportEntries,
  refuseImportEntry,
  rejectedImportCount,
  rejectedImportEntries,
  restoreImportEntry,
  setEntryPostponed,
  setEntryReviewed,
} from '$lib/server/imports'
import { notifyIndexNow } from '$lib/server/indexnow'
import { writer } from '$lib/server/people'
import { mayPutBack, retiring } from '$lib/server/retire'
import { positiveId } from '../../../_submission.server'
import type { Actions, PageServerLoad } from './$types'

type ImportView = 'pending' | 'postponed' | 'all' | 'rejected'

const viewQuery = (raw: FormDataEntryValue | null) =>
  raw === 'all' ? '?view=all' : raw === 'postponed' ? '?view=postponed' : raw === 'rejected' ? '?view=rejected' : ''

export const load: PageServerLoad = async (event) => {
  const id = positiveId(event.params.id)
  if (!id) error(404)
  const rawView = event.url.searchParams.get('view')
  if (rawView !== null && rawView !== 'pending' && rawView !== 'postponed' && rawView !== 'all' && rawView !== 'rejected') error(404)
  const view: ImportView = rawView === 'all' ? 'all' : rawView === 'postponed' ? 'postponed' : rawView === 'rejected' ? 'rejected' : 'pending'
  const rawAfter = event.url.searchParams.get('after')
  const after = rawAfter === null ? null : positiveId(rawAfter)
  if (rawAfter !== null && !after) error(404)
  const { DB } = env(event)
  const batch = await getImport(DB, id)
  if (!batch) error(404)
  const [rejectedCount, standing] = await Promise.all([
    rejectedImportCount(DB, id),
    retiring(DB, event.locals.person),
  ])
  // One whose records all wait for a moderator is not public yet.
  if (!batch.total && !rejectedCount) error(404)
  const postponedCount = batch.postponed
  const pendingCount = Math.max(0, batch.pending - postponedCount)
  if (view === 'rejected') {
    const page = await rejectedImportEntries(DB, id, { after })
    const person = event.locals.person
    const canonicalId = person && !person.banned
      ? (await DB.prepare('SELECT COALESCE(merged_into, id) AS id FROM people WHERE id = ?').bind(person.id).first<{ id: string }>())?.id ?? person.id
      : null
    const rejected = page.entries.map(row => ({
      ...row,
      canRestore: standing.may || Boolean(canonicalId && row.retired_by_id === canonicalId),
    }))
    const glyphs = await tileGlyphs(event.platform, event.url.origin, rejected, event.locals.glyphStyle)
    return { batch, view, entries: [], rejected, pendingCount, postponedCount, rejectedCount, canRefuse: standing.may, next: page.next, glyphs }
  }
  const page = view === 'postponed'
    ? await postponedImportEntries(DB, id, { after })
    : await importEntries(DB, id, { pendingOnly: view === 'pending', after })
  const glyphs = await tileGlyphs(event.platform, event.url.origin, page.entries, event.locals.glyphStyle)
  return { batch, view, entries: page.entries, rejected: [], pendingCount, postponedCount, rejectedCount, canRefuse: standing.may, next: page.next, glyphs }
}

export const actions: Actions = {
  review: async (event) => {
    await guardWrite(event, 'EDITS')
    const id = positiveId(event.params.id)
    if (!id) error(404)
    const form = await event.request.formData()
    const entryId = positiveId(String(form.get('entry') ?? ''))
    if (!entryId) error(400)
    const reviewed = form.get('reviewed') !== '0'
    const view = viewQuery(form.get('view'))
    const { DB } = env(event)
    const person = await writer(event, DB)
    const result = await setEntryReviewed(DB, entryId, reviewed, { actor: person.id, ip: await ipHash(event) }, id)
    if (!result.ok) error(404)
    redirect(303, `/${event.params.locale}/imports/${id}${view}`)
  },
  batchReview: async (event) => {
    await guardWrite(event, 'EDITS')
    const id = positiveId(event.params.id)
    if (!id) error(404)
    const form = await event.request.formData()
    const entryIds = [...new Set(
      form.getAll('entry')
        .map(raw => positiveId(String(raw ?? '')))
        .filter((entryId): entryId is number => entryId !== null),
    )].slice(0, IMPORT_ENTRIES_PAGE)
    if (!entryIds.length) error(400)
    // Charge 1 EDITS token per 4 reviewed entries so a full 60-row "select all on page" (15 tokens)
    // stays within the 30/60s EDITS allowance while still throttling repeated bulk writes.
    const extraTokens = Math.ceil(entryIds.length / 4) - 1
    if (extraTokens > 0 && !(await chargeWrites(event, 'EDITS', extraTokens))) error(429, 'slow')
    const view = viewQuery(form.get('view'))
    const { DB } = env(event)
    const person = await writer(event, DB)
    await batchSetEntriesReviewed(DB, id, entryIds, { actor: person.id, ip: await ipHash(event) })
    redirect(303, `/${event.params.locale}/imports/${id}${view}`)
  },
  postpone: async (event) => {
    await guardWrite(event, 'EDITS')
    const id = positiveId(event.params.id)
    if (!id) error(404)
    const form = await event.request.formData()
    const entryId = positiveId(String(form.get('entry') ?? ''))
    if (!entryId) error(400)
    const reason = postponeReason(form.get('reason'))
    const note = String(form.get('note') ?? '').trim().slice(0, 500) || null
    const view = viewQuery(form.get('view'))
    if (!reason || (reason === 'other' && !note)) {
      return fail(400, { error: 'reason', action: 'postpone' as const, entry: entryId, reason: reason ?? 'other', note: note ?? '' })
    }
    const { DB } = env(event)
    const person = await writer(event, DB)
    const result = await setEntryPostponed(DB, entryId, true, { actor: person.id, ip: await ipHash(event) }, id, reason, note)
    if (!result.ok) {
      if (result.code === 'reason') return fail(400, { error: 'reason', action: 'postpone' as const, entry: entryId, reason, note: note ?? '' })
      if (result.code === 'reviewed') return fail(409, { error: 'conflict', action: 'postpone' as const, entry: entryId, reason, note: note ?? '' })
      error(404)
    }
    redirect(303, `/${event.params.locale}/imports/${id}${view}`)
  },
  unpostpone: async (event) => {
    await guardWrite(event, 'EDITS')
    const id = positiveId(event.params.id)
    if (!id) error(404)
    const form = await event.request.formData()
    const entryId = positiveId(String(form.get('entry') ?? ''))
    if (!entryId) error(400)
    const view = viewQuery(form.get('view'))
    const { DB } = env(event)
    const person = await writer(event, DB)
    const result = await setEntryPostponed(DB, entryId, false, { actor: person.id, ip: await ipHash(event) }, id, null, null)
    if (!result.ok) {
      if (result.code === 'reviewed') return fail(409, { error: 'conflict', entry: entryId })
      error(404)
    }
    redirect(303, `/${event.params.locale}/imports/${id}${view}`)
  },
  refuse: async (event) => {
    await guardWrite(event, 'EDITS')
    const id = positiveId(event.params.id)
    if (!id) error(404)
    const { DB } = env(event)
    const standing = await retiring(DB, event.locals.person)
    if (!standing.may) error(403)
    const form = await event.request.formData()
    const entryId = positiveId(String(form.get('entry') ?? ''))
    const rev = positiveId(String(form.get('rev') ?? ''))
    if (!entryId || !rev) error(400)
    const reason = retireReason(form.get('reason'))
    const note = String(form.get('note') ?? '').trim().slice(0, 500) || null
    const view = viewQuery(form.get('view'))
    if (!reason || (reason === 'other' && !note)) {
      return fail(400, { error: 'reason', action: 'refuse' as const, entry: entryId, reason: reason ?? 'other', note: note ?? '' })
    }
    const person = await writer(event, DB)
    const result = await refuseImportEntry(DB, id, entryId, rev, { actor: person.id, ip: await ipHash(event) }, reason, note)
    if (result === 'reason') return fail(400, { error: 'reason', action: 'refuse' as const, entry: entryId, reason, note: note ?? '' })
    if (result === 'conflict') return fail(409, { error: 'conflict', action: 'refuse' as const, entry: entryId, reason, note: note ?? '' })
    if (result !== 'done') error(404)
    notifyIndexNow(event, { entries: [entryId] })
    redirect(303, `/${event.params.locale}/imports/${id}${view}`)
  },
  restore: async (event) => {
    await guardWrite(event, 'EDITS')
    const id = positiveId(event.params.id)
    if (!id) error(404)
    const form = await event.request.formData()
    const entryId = positiveId(String(form.get('entry') ?? ''))
    if (!entryId) error(400)
    const { DB } = env(event)
    const retired = await retiredAt(DB, entryId)
    const entry = await getEntryRow(DB, entryId)
    if (!entry || entry.import_id !== id || !entry.hidden_at || !entry.removed_by || retired === null) error(404)
    const standing = await retiring(DB, event.locals.person, entry.removed_by)
    if (!mayPutBack(standing)) error(403)
    const person = await writer(event, DB)
    const result = await restoreImportEntry(DB, id, entryId, { actor: person.id, ip: await ipHash(event) }, retired)
    if (result === 'conflict') return fail(409, { error: 'conflict', entry: entryId })
    if (result !== 'done') error(404)
    notifyIndexNow(event, { entries: [entryId] })
    redirect(303, `/${event.params.locale}/imports/${id}?view=rejected`)
  },
}
