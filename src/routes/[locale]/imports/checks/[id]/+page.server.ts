import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit'
import { recordCode } from '$lib/code'
import { retireReason } from '$lib/retire'
import { getCheck, passWaiting, refuseWaiting, waitingEntries } from '$lib/server/checks'
import { tileGlyphs } from '$lib/server/glyphs'
import { env, guardWrite, ipHash } from '$lib/server/guard'
import { notifyIndexNow } from '$lib/server/indexnow'
import { mayRead } from '$lib/server/waiting'
import { positiveId } from '../../../../_submission.server'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const id = positiveId(event.params.id), rawAfter = event.url.searchParams.get('after')
  const after = rawAfter === null ? null : positiveId(rawAfter)
  if (!id || (rawAfter !== null && !after)) error(404)
  const { DB } = env(event)
  if (!await mayRead(DB, id, event.locals.person?.id)) error(404)
  const check = await getCheck(DB, id)
  if (!check) error(404)
  const page = await waitingEntries(DB, id, after ?? 0)
  const glyphs = await tileGlyphs(event.platform, event.url.origin, page.entries, event.locals.glyphStyle)
  return { check, entries: page.entries, next: page.next, glyphs, moderator: Boolean(event.locals.person?.moderator) }
}

async function named(event: RequestEvent) {
  await guardWrite(event, 'EDITS', true)
  const form = await event.request.formData()
  const check = positiveId(event.params.id ?? ''), entry = positiveId(String(form.get('entry') ?? ''))
  const version = positiveId(String(form.get('version') ?? ''))
  if (!check || !entry || !version) error(404)
  return { form, check, entry, version, db: env(event).DB, who: { actor: event.locals.person!.id, ip: await ipHash(event) } }
}

// The contributor changed the record after the moderator looked at it.
const stale = (entry: number) => ({ error: 'stale' as const, entry, version: 0, code: recordCode(entry), reason: null, summary: '' })

export const actions: Actions = {
  pass: async event => {
    const { check, entry, version, db, who } = await named(event)
    const result = await passWaiting(db, entry, check, version, who)
    if (result === 'conflict') return fail(409, stale(entry))
    if (result !== 'done') error(404)
    notifyIndexNow(event, { entries: [entry] })
    redirect(303, `/${event.params.locale}/imports/checks/${check}`)
  },
  refuse: async event => {
    const { form, check, entry, version, db, who } = await named(event)
    const reason = retireReason(form.get('reason')), note = String(form.get('summary') ?? '').trim().slice(0, 500)
    if (!reason || (reason === 'other' && !note)) return fail(400, { error: 'reason' as const, entry, version, code: recordCode(entry), reason, summary: note })
    const result = await refuseWaiting(db, entry, check, version, who, reason, note || null)
    if (result === 'conflict') return fail(409, stale(entry))
    if (result !== 'done') error(404)
    redirect(303, `/${event.params.locale}/imports/checks/${check}`)
  },
}
