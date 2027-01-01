import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit'
import { personRecord, personScope } from '$lib/server/entries'
import { env, guardWrite } from '$lib/server/guard'
import { agentsOf, cleanAgentName, joinPerson, PERSON_ID } from '$lib/server/people'
import { tagList } from '$lib/server/tags'
import { checksPage, endCheck, startCheck, type CheckRefusal } from '$lib/server/checks'
import { endHold, hold, holdsPage, type HoldRefusal } from '$lib/server/hold'
import { feedCursor, feedPage } from '$lib/server/revisions'
import { warn, warningsPage } from '$lib/server/warning'
import { WARNING_NOTE_MAX } from '$lib/warning'
import { recordNamed } from '../../../_submission.server'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const id = event.params.id
  if (!PERSON_ID.test(id)) error(404)
  const cursor = feedCursor(event.url)
  if (!cursor) error(404)
  const db = env(event).DB
  const person = await personRecord(db, id)
  if (!person) error(404)
  if (person.merged_into) redirect(302, `/${event.params.locale}/u/${person.merged_into}`)
  const [page, tags, agents, warned, held, checked] = await Promise.all([feedPage(db, personScope(id), cursor), tagList(db), agentsOf(db, id), moderating(event) ? warningsPage(db, { person: id }) : null, moderating(event) ? holdsPage(db, { person: id }) : null, moderating(event) ? checksPage(db, { person: id }) : null])
  return {
    person: { id: person.id, name: person.name, created_at: person.created_at },
    agents,
    // For moderators: the warnings this person has had, and the form that sends one.
    warnings: warned?.warnings ?? null,
    // The pauses and stops, and whether the reader may stop a person without an end.
    holds: held?.holds ?? null,
    // The checks: the person's new records are shown once a moderator has passed them.
    checks: checked?.checks ?? null,
    admin: Boolean(event.locals.person?.admin),
    // Only a person who never signed in can join another.
    mergeable: moderating(event) && !person.atlas_sub && !person.banned_at,
    ...page,
    tags: tags.map(({ name, label, type }) => ({ name, label, type })),
  }
}

const moderating = (event: RequestEvent) => Boolean(event.locals.person?.moderator && !event.locals.person.banned)

/** The person a field names, by their id or the address of their page. */
function named(value: FormDataEntryValue | null) {
  if (typeof value !== 'string') return null
  const text = value.trim()
  let path = text
  try { path = new URL(text).pathname } catch { /* an id */ }
  const id = /(?:^|\/u\/)([^/]+)\/?$/.exec(path)?.[1]?.toLowerCase() ?? ''
  return PERSON_ID.test(id) ? id : null
}

// The records a moderator's form names, each of which has to exist, or null.
async function recordsNamed(db: D1Database, typed: string) {
  const names = typed.split(/[\s,，、]+/u).filter(Boolean), records = names.map(recordNamed)
  if (!names.length || names.length > 100 || records.some(id => id === null)) return null
  const known = new Set((await db.prepare('SELECT id FROM entries WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(records)).all<{ id: number }>()).results.map(row => row.id))
  return records.every(id => known.has(id!)) ? [...new Set(records as number[])] : null
}

export const actions: Actions = {
  // A moderator pauses the adding and editing of this person; an admin may stop it without an end.
  hold: async event => {
    await guardWrite(event, 'EDITS', true)
    const form = await event.request.formData()
    const typed = String(form.get('records') ?? ''), note = String(form.get('note') ?? '').trim().slice(0, WARNING_NOTE_MAX), kind = form.get('kind') === 'stop' ? 'stop' : 'pause'
    const by = event.locals.person!
    if (kind === 'stop' && !by.admin) error(403)
    const db = env(event).DB, again = (hold: 'records' | 'note' | HoldRefusal) => fail(400, { hold, records: typed, note })
    // Somebody whose records were all refused has none to name.
    const records = typed.trim() ? await recordsNamed(db, typed) : []
    if (!records) return again('records')
    if (!note) return again('note')
    const done = await hold(db, event.params.id, by, kind, note, records)
    if (done === 'missing') error(404)
    if (done !== 'done') return again(done)
    redirect(303, `/${event.params.locale}/u/${event.params.id}`)
  },
  endHold: async event => {
    await guardWrite(event, 'EDITS', true)
    const id = Number((await event.request.formData()).get('hold'))
    if (!Number.isSafeInteger(id) || !await endHold(env(event).DB, id, event.params.id, event.locals.person!, Boolean(event.locals.person!.admin))) error(404)
    redirect(303, `/${event.params.locale}/u/${event.params.id}`)
  },
  // A moderator has the new records of this person wait until one has passed them.
  check: async event => {
    await guardWrite(event, 'EDITS', true)
    const note = String((await event.request.formData()).get('note') ?? '').trim().slice(0, WARNING_NOTE_MAX)
    const again = (check: 'note' | CheckRefusal) => fail(400, { check, note })
    if (!note) return again('note')
    const done = await startCheck(env(event).DB, event.params.id, event.locals.person!, note)
    if (done === 'missing') error(404)
    if (done !== 'done') return again(done)
    redirect(303, `/${event.params.locale}/u/${event.params.id}`)
  },
  endCheck: async event => {
    await guardWrite(event, 'EDITS', true)
    const id = Number((await event.request.formData()).get('check'))
    if (!Number.isSafeInteger(id) || !await endCheck(env(event).DB, id, event.params.id, event.locals.person!)) error(404)
    redirect(303, `/${event.params.locale}/u/${event.params.id}`)
  },
  // A moderator warns the person of this page, naming the records it is about.
  warn: async event => {
    await guardWrite(event, 'EDITS', true)
    const form = await event.request.formData()
    const typed = String(form.get('records') ?? ''), note = String(form.get('note') ?? '').trim().slice(0, WARNING_NOTE_MAX)
    const db = env(event).DB
    const person = await personRecord(db, event.params.id)
    if (!person || person.merged_into) error(404)
    const records = await recordsNamed(db, typed)
    if (!records) return fail(400, { warn: 'records' as const, records: typed, note })
    await warn(db, person.id, event.locals.person!, note || null, records)
    redirect(303, `/${event.params.locale}/u/${person.id}`)
  },
  // A moderator names who this person is, and is shown that person before joining them.
  merge: async event => {
    await guardWrite(event, 'EDITS', true)
    const form = await event.request.formData()
    const rawInto = String(form.get('into') ?? '')
    const rawAgent = String(form.get('agent') ?? '').trim()
    const rawModel = String(form.get('model') ?? '').trim()
    const agent = rawAgent ? cleanAgentName(rawAgent) : null
    if (rawAgent && !agent) return fail(400, { merge: 'agent' as const, into: rawInto, agent: rawAgent, model: rawModel })
    const model = rawModel ? cleanAgentName(rawModel) : null
    if (rawModel && (!model || !agent)) return fail(400, { merge: 'model' as const, into: rawInto, agent: agent ?? '', model: rawModel })
    const into = named(form.get('into'))
    if (!into) return fail(400, { merge: 'missing' as const, into: rawInto, agent: agent ?? '', model: model ?? '' })
    const db = env(event).DB
    if (into === event.params.id) return fail(400, { merge: 'self' as const, into, agent: agent ?? '', model: model ?? '' })
    const confirmAgent = String(form.get('confirm_agent') ?? '')
    const confirmModel = String(form.get('confirm_model') ?? '')
    if (form.get('confirm') !== into || confirmAgent !== (agent ?? '') || confirmModel !== (model ?? '')) {
      const target = await db.prepare('SELECT id, name, changes, banned_at FROM people WHERE id = ? AND merged_into IS NULL').bind(into).first<{ id: string; name: string; changes: number; banned_at: string | null }>()
      if (!target) return fail(400, { merge: 'missing' as const, into, agent: agent ?? '', model: model ?? '' })
      if (target.banned_at) return fail(400, { merge: 'banned' as const, into, agent: agent ?? '', model: model ?? '' })
      return { target: { id: target.id, name: target.name, changes: target.changes }, into, agent: agent ?? '', model: model ?? '' }
    }
    const refused = await joinPerson(db, event.params.id, into, { agent, model, stops: Boolean(event.locals.person!.admin) })
    if (refused) return fail(400, { merge: refused, into, agent: agent ?? '', model: model ?? '' })
    redirect(303, `/${event.params.locale}/u/${into}`)
  },
}
