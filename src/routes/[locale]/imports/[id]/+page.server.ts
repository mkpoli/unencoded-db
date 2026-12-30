import { error, fail, redirect } from '@sveltejs/kit'
import { retireReason } from '$lib/retire'
import { getEntryRow, retiredAt } from '$lib/server/entries'
import { tileGlyphs } from '$lib/server/glyphs'
import { env, guardWrite, ipHash } from '$lib/server/guard'
import { getImport, importEntries, refuseImportEntry, rejectedImportCount, rejectedImportEntries, restoreImportEntry, setEntryReviewed } from '$lib/server/imports'
import { notifyIndexNow } from '$lib/server/indexnow'
import { writer } from '$lib/server/people'
import { mayPutBack, retiring } from '$lib/server/retire'
import { positiveId } from '../../../_submission.server'
import type { Actions, PageServerLoad } from './$types'

type ImportView = 'pending' | 'all' | 'rejected'

export const load: PageServerLoad = async (event) => {
  const id = positiveId(event.params.id)
  if (!id) error(404)
  const rawView = event.url.searchParams.get('view')
  if (rawView !== null && rawView !== 'pending' && rawView !== 'all' && rawView !== 'rejected') error(404)
  const view: ImportView = rawView === 'all' ? 'all' : rawView === 'rejected' ? 'rejected' : 'pending'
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
    return { batch, view, entries: [], rejected, rejectedCount, canRefuse: standing.may, next: page.next, glyphs }
  }
  const page = await importEntries(DB, id, { pendingOnly: view === 'pending', after })
  const glyphs = await tileGlyphs(event.platform, event.url.origin, page.entries, event.locals.glyphStyle)
  return { batch, view, entries: page.entries, rejected: [], rejectedCount, canRefuse: standing.may, next: page.next, glyphs }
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
    const view = form.get('view') === 'all' ? '?view=all' : ''
    const { DB } = env(event)
    const person = await writer(event, DB)
    const result = await setEntryReviewed(DB, entryId, reviewed, { actor: person.id, ip: await ipHash(event) }, id)
    if (!result.ok) error(404)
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
    const view = form.get('view') === 'all' ? '?view=all' : ''
    if (!reason || (reason === 'other' && !note)) {
      return fail(400, { error: 'reason', entry: entryId, reason: reason ?? 'other', note: note ?? '' })
    }
    const person = await writer(event, DB)
    const result = await refuseImportEntry(DB, id, entryId, rev, { actor: person.id, ip: await ipHash(event) }, reason, note)
    if (result === 'reason') return fail(400, { error: 'reason', entry: entryId, reason, note: note ?? '' })
    if (result === 'conflict') return fail(409, { error: 'conflict', entry: entryId, reason, note: note ?? '' })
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
