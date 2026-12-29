import { createTag, taxonomy } from '$lib/server/tags'
import { fail, redirect } from '@sveltejs/kit'
import { mapSightings, newClaim, valuesOf } from '$lib/claims'
import { recordCode } from '$lib/code'
import { readNewTag } from '$lib/tags'
import { ADD_SIGHTINGS_MAX } from '$lib/limits'
import { citesEvidence, type Cite, type SightingFields, createEntry, evidenceError, readEntryFields, readSightingFields, validateBatchCites, validateCiteTargets } from '$lib/server/entries'
import { checkOf } from '$lib/server/checks'
import { SELF_MADE_TAG } from '$lib/scripts'
import { chargeWrites, env, guardWrite, ipHash } from '$lib/server/guard'
import { archiveCited } from '$lib/server/archive'
import { loadAtlasPrefill } from '$lib/server/atlas-prefill'
import { notifyIndexNow } from '$lib/server/indexnow'
import { writer } from '$lib/server/people'
import { forgetRefusals, heed, openWarning, recordRefusal } from '$lib/server/warning'
import { isUnsourced, type Warning } from '$lib/warning'
import { loadSightingSeed, readImages, readViaPictures, sightingForms, storeImages, type ReadImage } from '../../_submission.server'
import type { Actions, PageServerLoad } from './$types'

// `?sighting=` starts the form from a visible sighting: its citation, where it was found and its pictures,
// for another character seen in the same place.
export const load: PageServerLoad = async (event) => {
  const bindings = env(event)
  const { DB } = bindings
  const [{ tags, groups }, seed, warning] = await Promise.all([taxonomy(DB), loadSightingSeed(DB, event.url.searchParams.get('sighting')), openWarning(DB, event.locals.person)])
  const atlasPrefill = seed
    ? null
    : await loadAtlasPrefill(DB, bindings, {
      ids: event.url.searchParams.get('atlas_ids'),
      crop: event.url.searchParams.get('atlas_crop'),
      grapheme: event.url.searchParams.get('atlas_grapheme'),
    })
  return { seed, atlasPrefill, tags, groups, warning }
}

const filled = (form: FormData, fields: SightingFields) => Object.values({ ...fields, vias: fields.vias.length, cites: fields.cites?.length ?? 0 }).some(Boolean) || [...form.getAll('image'), ...form.getAll('via_image')].some(file => file instanceof File && file.size > 0)

export const actions: Actions = {
  // A record and the sightings it starts with. Each sighting needs a picture or a link, and one of them has to be more than a link to the composition
  // page of an IDS site. All of them are read and checked before a picture is stored or a row written; the record
  // and its sightings are then saved together by `createEntry`, which gives each claim the ids of the
  // sightings it names. A sighting left empty is passed over.
  //
  // The request has paid for one add in `guardWrite`. Every sighting after the first is charged to the
  // same allowance, as it would be when added to the record afterwards, so a long form never gets past
  // the rate limit. The pictures of all the sightings share one request body (`MAX_PICTURES_BODY`).
  default: async (event) => {
    await guardWrite(event, 'ADDS')
    const form = await event.request.formData()
    const { DB, MEDIA } = env(event)
    const { tags, groups } = await taxonomy(DB)
    const { fields: read, error: claimError } = readEntryFields(form, tags)
    // A form started from a sighting may keep the pictures of its chain, while that sighting can be seen. A refused
    // form shows the ones kept again.
    const seed = (await loadSightingSeed(DB, String(form.get('seed') ?? '')))?.values.vias ?? []
    const all = await Promise.all(sightingForms(form).map(async section => {
      const shots = await readViaPictures(section, seed)
      return { form: section, shots, fields: readSightingFields(section, shots.kept) }
    }))
    const sections = all.filter(section => filled(section.form, section.fields))
    // A claim names the sightings behind it by their place on the page, from 1. A sighting left empty is
    // passed over, so each name becomes the place among the ones that are kept.
    // A tag typed into the form without scripts is made with the record and attached.
    const fresh = readNewTag(form, tags)
    const claims = mapSightings(read.claims, place => sections.indexOf(all[place - 1]) + 1 || null)
    if (fresh && fresh !== 'invalid' && !claims.some(claim => claim.kind === 'tag' && claim.value === fresh.name)) claims.push(newClaim('tag', fresh.name))
    if (form.has('self_made') && !claims.some(claim => claim.kind === 'tag' && claim.value === SELF_MADE_TAG)) claims.push(newClaim('tag', SELF_MADE_TAG))
    const entry = { ...read, claims }
    const remapDraftCite = (cite: Cite): Cite => {
      if (cite.draft == null) return cite
      const mapped = sections.indexOf(all[cite.draft - 1]) + 1
      // Keep an out-of-range sentinel (sections.length + 1) when pointing at an empty/dropped section so validation rejects it cleanly.
      return { ...cite, draft: mapped > 0 ? mapped : sections.length + 1 }
    }
    const remapSightingDrafts = (fields: SightingFields): SightingFields =>
      fields.cites?.some(cite => cite.draft != null) ? { ...fields, cites: fields.cites.map(remapDraftCite) } : fields
    const sightings = sections.map(section => remapSightingDrafts(section.fields))
    // `sighting` numbers the one an error is about; 0 names none.
    const reject = (status: 400 | 429, error: string, sighting = 0, warning: Warning | null = null) => fail(status, { error, sighting, warning, values: { ...entry, sightings } })
    const ids = valuesOf(claims, 'ids')
    // Refused for want of a source: kept, since a third one within days brings a warning.
    const unsourcedAt = async (error: string, sighting: number) => {
      if (isUnsourced(error)) await recordRefusal(DB, await writer(event, DB), ids, await ipHash(event))
      return reject(400, error, sighting, await openWarning(DB, event.locals.person))
    }
    if (claimError) return reject(400, claimError)
    if (fresh === 'invalid' || (fresh && fresh.group !== null && !groups.some(group => group.id === fresh.group))) return reject(400, 'tag')
    if (!sections.length) return unsourcedAt('evidence', 1)
    if (sections.length > ADD_SIGHTINGS_MAX) return reject(400, 'sightingsMax')
    const badBatchCite = validateBatchCites(sightings)
    if (badBatchCite) return reject(400, badBatchCite.error, badBatchCite.sighting)

    const pictures: ReadImage[][] = [], cited: { fields: SightingFields; files: ReadImage[] }[] = []
    for (const [index, section] of sections.entries()) {
      const { shots } = section
      if (shots.error) return reject(400, shots.error, index + 1)
      const fields = remapSightingDrafts(readSightingFields(section.form, shots.all))
      const badCite = await validateCiteTargets(DB, fields.cites, null, new Set(), true)
      if (badCite) return reject(400, badCite, index + 1)
      const images = await readImages(section.form)
      if (images === 'invalid') return reject(400, 'image', index + 1)
      if (!images.length && !citesEvidence(fields)) return unsourcedAt('evidence', index + 1)
      cited.push({ fields, files: shots.files })
      pictures.push(images)
    }
    const unsourced = evidenceError(cited.map(({ fields }) => fields), pictures.map(images => images.length > 0), entry.claims)
    if (unsourced) return unsourcedAt(unsourced.error, unsourced.sighting)
    const warning = await heed(DB, event.locals.person, form.get('warning'), [ids])
    if (warning) return reject(400, 'warning', 0, warning)
    if (!(await chargeWrites(event, 'ADDS', sections.length - 1))) return reject(429, 'slow')

    const drafts = []
    for (const [index, { fields, files }] of cited.entries()) {
      await storeImages(MEDIA, files)
      drafts.push({ fields, media: await storeImages(MEDIA, pictures[index]) })
    }
    const person = await writer(event, DB)
    const who = { actor: person.id, ip: await ipHash(event) }
    // The tags of a record that waits are made when it is passed.
    if (fresh && !await checkOf(DB, person) && !(await createTag(DB, tags, fresh, who, groups)).ok) return reject(400, 'tag')
    const id = await createEntry(DB, entry, drafts[0].fields, drafts[0].media, who, drafts.slice(1))
    await forgetRefusals(DB, person, [ids])
    notifyIndexNow(event, { entries: [id] })
    archiveCited(event, person.id, drafts.map(draft => draft.fields))
    redirect(303, `/${event.params.locale}/${recordCode(id)}`)
  },
}
