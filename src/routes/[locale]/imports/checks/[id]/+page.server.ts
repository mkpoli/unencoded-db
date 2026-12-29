import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit'
import { recordCode } from '$lib/code'
import { retireReason } from '$lib/retire'
import { getCheck, mayRead, passWaiting, refuseWaiting, waitingEntries } from '$lib/server/checks'
import { tileGlyphs } from '$lib/server/glyphs'
import { env, guardWrite, ipHash } from '$lib/server/guard'
import { notifyIndexNow } from '$lib/server/indexnow'
import { positiveId } from '../../../../_submission.server'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const id = positiveId(event.params.id), rawAfter = event.url.searchParams.get('after')
  const after = rawAfter === null ? null : positiveId(rawAfter)
  if (!id || (rawAfter !== null && !after)) error(404)
  const { DB } = env(event)
  if (!await mayRead(DB, id, event.locals.person)) error(404)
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
  if (!check || !entry) error(404)
  return { form, check, entry, db: env(event).DB, who: { actor: event.locals.person!.id, ip: await ipHash(event) } }
}

export const actions: Actions = {
  pass: async event => {
    const { check, entry, db, who } = await named(event)
    if (await passWaiting(db, entry, check, who) !== 'done') error(404)
    notifyIndexNow(event, { entries: [entry] })
    redirect(303, `/${event.params.locale}/imports/checks/${check}`)
  },
  refuse: async event => {
    const { form, check, entry, db, who } = await named(event)
    const reason = retireReason(form.get('reason')), note = String(form.get('summary') ?? '').trim().slice(0, 500)
    if (!reason || (reason === 'other' && !note)) return fail(400, { error: 'reason' as const, entry, code: recordCode(entry), reason, summary: note })
    if (await refuseWaiting(db, entry, check, who, reason, note || null) !== 'done') error(404)
    redirect(303, `/${event.params.locale}/imports/checks/${check}`)
  },
}
