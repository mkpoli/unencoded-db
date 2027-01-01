import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit'
import { recordCode } from '$lib/code'
import { archiveCited } from '$lib/server/archive'
import { citesEvidence, editSighting, getEntry, getSighting, linkedSightings, preserveHiddenCites, rawCitesOfSighting, readSightingFields, sightingError, tagSelfMade, SIGHTING_FIELDS, sightingSiblings, syncLinkedSightings, validateCiteTargets, type Entry, type SightingFields } from '$lib/server/entries'
import { chargeWrites, env, guardWrite, ipHash } from '$lib/server/guard'
import { citedBy, notifyIndexNow } from '$lib/server/indexnow'
import { writer } from '$lib/server/people'
import { closedTo } from '$lib/server/waiting'
import { MEDIA_MAX } from '$lib/limits'
import { keptPictures, positiveId, readMarks, readViaPictures, recordIdParam, storeImages, uploadedImages } from '../../../../../_submission.server'
import type { Actions, PageServerLoad } from './$types'

async function target(event: RequestEvent) {
  const id = recordIdParam(event.params.code), sightingId = positiveId(event.params.sighting)
  if (!id || !sightingId) error(404)
  const db = env(event).DB
  const entry = await db.prepare('SELECT hidden_at, merged_into, removed_by, check_id FROM entries WHERE id = ?').bind(id).first<Pick<Entry, 'hidden_at' | 'merged_into' | 'removed_by' | 'check_id'>>()
  if (!entry || entry.merged_into || await closedTo(db, entry, event.locals.person?.id)) error(404)
  const sighting = await getSighting(db, sightingId)
  if (!sighting || sighting.entry_id !== id || sighting.hidden_at) error(404)
  return { id, sighting }
}

export const load: PageServerLoad = async (event) => {
  const { id, sighting } = await target(event)
  const db = env(event).DB
  const [siblings, linked] = await Promise.all([sightingSiblings(db, id, sighting.id), linkedSightings(db, sighting)])
  return { id, sighting, siblings, linked }
}

export const actions: Actions = {
  default: async (event) => {
    await guardWrite(event, 'EDITS')
    const { id, sighting } = await target(event)
    const { DB, MEDIA } = env(event)
    const rawCites = await rawCitesOfSighting(DB, sighting.id)
    const form = await event.request.formData()
    const shots = await readViaPictures(form, sighting.vias)
    const values = readSightingFields(form, shots.kept)
    if (!form.has('quote_text')) values.quotes = sighting.quotes
    const citesSubmitted = form.has('cites_present') || form.has('cite_kind')
    const citesToSave = citesSubmitted ? preserveHiddenCites(values.cites ?? [], rawCites, sighting.cites) : rawCites
    if (!citesSubmitted) values.cites = sighting.cites
    const summary = String(form.get('summary') ?? '').trim().slice(0, 500)
    const syncLinked = form.get('sync_linked') === '1'
    // The positions of the pictures the form takes away; new ones follow those that stay.
    const removed = new Set(form.getAll('remove_media').map(String))
    const removeMedia = [...removed]
    // The marks drawn on the stored pictures come back with a refused form, to be drawn again.
    const marks = form.getAll('media_box').map(String)
    const rev = positiveId(String(form.get('rev') ?? ''))
    if (!rev || rev !== sighting.rev) return fail(409, { error: 'conflict', values, summary, removeMedia, marks: null, syncLinked })
    if (shots.error) return fail(400, { error: shots.error, values, summary, removeMedia, marks, syncLinked })
    const heldTargets = new Set(rawCites.map(cite => cite.sighting).filter((target): target is number => target !== null))
    const badCite = await validateCiteTargets(DB, citesToSave, sighting.id, heldTargets)
    if (badCite) return fail(400, { error: badCite, values, summary, removeMedia, marks, syncLinked })
    const fields = { ...values, cites: citesToSave, vias: readSightingFields(form, shots.all).vias }
    const read = await readMarks(form, sighting.media)
    const gone = new Set(sighting.media.map((_, position) => position).filter(position => removed.has(String(position))))
    const keptCount = sighting.media.length - gone.size
    if (read === 'invalid') return fail(400, { error: 'image', values, summary, removeMedia, marks, syncLinked })
    const added = await uploadedImages(form, MEDIA)
    if (added === 'invalid' || keptCount + added.length > MEDIA_MAX) return fail(400, { error: 'image', values, summary, removeMedia, marks, syncLinked })
    if (!keptCount && !added.length && !citesEvidence(fields) && !values.place) return fail(400, { error: 'evidence', values, summary, removeMedia, marks, syncLinked })
    const made = form.has('self_made')
    const record = await getEntry(DB, id)
    if (!record) error(404)
    const refused = sightingError(fields, keptCount + added.length > 0, record, sighting, made)
    if (refused) return fail(400, { error: refused, values, summary, removeMedia, marks, syncLinked })
    const linkedTargets = syncLinked ? (await linkedSightings(DB, sighting)).items : []
    if (linkedTargets.length && !(await chargeWrites(event, 'EDITS', linkedTargets.length))) {
      return fail(429, { error: 'slow', values, summary, removeMedia, marks, syncLinked })
    }
    const kept = await keptPictures(MEDIA, sighting.media, read, gone)
    const media = read || added.length || kept.length !== sighting.media.length ? [...kept, ...added] : null
    await storeImages(MEDIA, shots.files)
    const person = await writer(event, DB)
    const who = { actor: person.id, ip: await ipHash(event) }
    const result = await editSighting(DB, sighting.id, rev, fields, media, who, summary || null, id)
    if (!result.ok) return fail(result.code === 'conflict' ? 409 : result.code === 'missing' || result.code === 'merged' ? 404 : 400, { error: result.code, values, summary, removeMedia, marks: null, syncLinked })
    if (made) await tagSelfMade(DB, id, who)
    let syncedEntries: number[] = []
    if (linkedTargets.length) {
      const prevFields = {
        ...Object.fromEntries(SIGHTING_FIELDS.map(field => [field, sighting[field]])),
        vias: sighting.vias.map(({ id: _, ...via }) => via),
        cites: rawCites,
      } as SightingFields
      const synced = await syncLinkedSightings(DB, sighting, prevFields, fields, who, summary || null, linkedTargets.map(item => item.id))
      syncedEntries = synced.updated.map(item => item.entry_id)
    }
    notifyIndexNow(event, { entries: [...new Set([id, ...syncedEntries])], sources: citedBy(sighting) })
    archiveCited(event, person.id, [fields])
    redirect(303, `/${event.params.locale}/${recordCode(id)}`)
  },
}
