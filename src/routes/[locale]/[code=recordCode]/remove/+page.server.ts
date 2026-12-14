import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit'
import { recordCode } from '$lib/code'
import { getEntryRow, removeEntry, revisionMark } from '$lib/server/entries'
import { env, guardWrite, ipHash } from '$lib/server/guard'
import { notifyIndexNow } from '$lib/server/indexnow'
import { writer } from '$lib/server/people'
import { positiveId, recordIdParam } from '../../../_submission.server'
import type { Actions, PageServerLoad } from './$types'

async function target(event: RequestEvent) {
  const id = recordIdParam(event.params.code)
  if (!id) error(404)
  const db = env(event).DB
  const mark = await revisionMark(db, id)
  const entry = await getEntryRow(db, id)
  if (!entry || entry.hidden_at || entry.merged_into) error(404)
  return { id, entry, mark }
}

export const load: PageServerLoad = async (event) => {
  const { id, entry, mark } = await target(event)
  return {
    id,
    rev: entry.rev,
    mark,
    ids: entry.ids,
    sightings: entry.sightings,
    cover: entry.cover_key,
  }
}

export const actions: Actions = {
  default: async (event) => {
    await guardWrite(event, 'EDITS')
    const { id } = await target(event)
    const form = await event.request.formData()
    const summary = String(form.get('summary') ?? '').trim().slice(0, 500)
    const rev = positiveId(String(form.get('rev') ?? ''))
    const mark = positiveId(String(form.get('mark') ?? ''))
    if (!rev || !mark) return fail(409, { error: 'conflict', summary })
    const { DB } = env(event)
    const person = await writer(event, DB)
    const result = await removeEntry(DB, id, rev, { actor: person.id, ip: await ipHash(event) }, summary || null, mark)
    if (result !== 'done') return fail(result === 'missing' || result === 'merged' ? 404 : 409, { error: result, summary })
    notifyIndexNow(event, { entries: [id] })
    redirect(303, `/${event.params.locale}/${recordCode(id)}/history`)
  },
}
