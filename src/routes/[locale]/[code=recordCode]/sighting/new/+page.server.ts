import { error, fail, redirect } from '@sveltejs/kit'
import { recordCode } from '$lib/code'
import { archiveCited } from '$lib/server/archive'
import { addSighting, citesEvidence, CiteValidationError, getEntry, loadFulfillTarget, readSightingFields, sightingError, SightingLimitError, SIGHTINGS_MAX, tagSelfMade, validateCiteTargets } from '$lib/server/entries'
import { env, guardWrite, ipHash } from '$lib/server/guard'
import { holdOf } from '$lib/server/hold'
import { notifyIndexNow } from '$lib/server/indexnow'
import { lacksSource, restore, sourceError } from '$lib/server/restore'
import { writer } from '$lib/server/people'
import { closedTo, unseenBy } from '$lib/server/waiting'
import { loadSightingSeed, positiveId, readViaPictures, recordIdParam, storeImages, uploadedImages } from '../../../../_submission.server'
import type { Actions, PageServerLoad } from './$types'

// `?sighting=` starts the form from a visible sighting: its citation, where it was found and its pictures,
// so evidence from another record can be attached here.
// `?fulfills=` prefills from an unseen cited source named in this record and links the new witness atomically.
export const load: PageServerLoad = async (event) => {
  const id = recordIdParam(event.params.code)
  if (!id) error(404)
  const { DB } = env(event)
  const found = await getEntry(DB, id)
  if (!found || found.entry.merged_into) error(404)
  // What a retired record holds is not shown here either.
  const retired = await closedTo(DB, found.entry, event.locals.person?.id)
  if (retired && (await unseenBy(DB, found.entry, event.locals.person?.id) || await lacksSource(DB, found.entry) === null)) error(404)
  const fulfillId = retired ? null : positiveId(event.url.searchParams.get('fulfills'))
  const [loaded, fulfill] = await Promise.all([
    loadSightingSeed(DB, event.url.searchParams.get('sighting')),
    fulfillId ? loadFulfillTarget(DB, id, fulfillId) : Promise.resolve(null),
  ])
  const seed = loaded && loaded.entry !== id ? loaded : null
  const siblings = found.sightings.filter(s => !s.hidden_at && !retired).map(({ id, title, place, report_date, original_date }) => ({ id, title, place, report_date, original_date }))
  return { id, ids: found.entry.ids, seed, fulfill, siblings }
}

export const actions: Actions = {
  default: async (event) => {
    await guardWrite(event, 'ADDS')
    const id = recordIdParam(event.params.code)
    if (!id) error(404)
    const { DB, MEDIA } = env(event)
    const found = await getEntry(DB, id)
    if (!found || found.entry.merged_into) error(404)
    // A number retired for want of a source takes one, and comes back with it.
    const retired = await closedTo(DB, found.entry, event.locals.person?.id)
    const mark = retired ? await lacksSource(DB, found.entry) : null
    if (retired && (mark === null || await unseenBy(DB, found.entry, event.locals.person?.id))) error(404)
    // Whoever is paused adds a source, not merely one more place.
    const strict = retired || Boolean(event.locals.person && !event.locals.person.moderator && await holdOf(DB, event.locals.person))
    const form = await event.request.formData()
    // The pictures of the chain of the sighting the form started from may be kept, while it can be seen.
    const seed = await loadSightingSeed(DB, String(form.get('seed') ?? ''))
    const shots = await readViaPictures(form, seed?.values.vias)
    const values = readSightingFields(form, shots.kept)
    const fulfillsSource = positiveId(String(form.get('fulfills_source') ?? ''))
    const fulfillChecked = fulfillsSource !== null && form.get('fulfill') !== null
    const fulfillSourceId = fulfillChecked ? fulfillsSource : null
    if (found.sightings.length >= SIGHTINGS_MAX) return fail(400, { error: 'sightingLimit', values, fulfillChecked })
    if (shots.error) return fail(400, { error: shots.error, values, fulfillChecked })
    const fields = readSightingFields(form, shots.all)
    const badCite = await validateCiteTargets(DB, fields.cites)
    if (badCite) return fail(400, { error: badCite, values, fulfillChecked })
    const media = await uploadedImages(form, MEDIA)
    if (media === 'invalid') return fail(400, { error: 'image', values, fulfillChecked })
    if (!media.length && !citesEvidence(fields)) return fail(400, { error: 'evidence', values, fulfillChecked })
    const made = form.has('self_made')
    const refused = (strict ? sourceError(fields, media.length > 0 || fields.vias.some(via => via.pictures?.length), media.length > 0) : null) ?? sightingError(fields, media.length > 0, found, undefined, made)
    if (refused) return fail(400, { error: refused, values, fulfillChecked })
    await storeImages(MEDIA, shots.files)
    const person = await writer(event, DB)
    const who = { actor: person.id, ip: await ipHash(event) }
    let sighting: number | null
    try {
      sighting = await addSighting(DB, id, fields, media, who, { fulfillSourceId, toRetired: retired })
    } catch (cause) {
      if (cause instanceof SightingLimitError) return fail(400, { error: 'sightingLimit', values, fulfillChecked })
      if (cause instanceof CiteValidationError) return fail(400, { error: cause.code, values, fulfillChecked })
      throw cause
    }
    if (!sighting) return fail(404, { error: 'missing', values, fulfillChecked })
    const back = mark === null || await restore(DB, found.entry, person, who, mark) === 'back'
    if (made && back) await tagSelfMade(DB, id, who)
    if (back) notifyIndexNow(event, { entries: [id], ...(fulfillSourceId ? { sources: [fulfillSourceId] } : {}) })
    archiveCited(event, person.id, [fields])
    redirect(303, `/${event.params.locale}/${recordCode(id)}`)
  },
}
