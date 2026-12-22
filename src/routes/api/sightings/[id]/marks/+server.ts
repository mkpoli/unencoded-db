import { json } from '@sveltejs/kit'
import { editSighting, getEntryRow, getSighting, rawCitesOfSighting, readBoxes, SIGHTING_FIELDS, type SightingFields } from '$lib/server/entries'
import { env, guardWrite, ipHash } from '$lib/server/guard'
import { MAX_THUMB, prepareImage, storeImage } from '$lib/server/image'
import { citedBy, notifyIndexNow } from '$lib/server/indexnow'
import { writer } from '$lib/server/people'
import { positiveId } from '../../../../_submission.server'
import type { RequestHandler } from './$types'

const PRIVATE = { 'cache-control': 'private, no-store' }

export const POST: RequestHandler = async (event) => {
  const origin = event.request.headers.get('origin')
  if (origin && origin !== event.url.origin) {
    return json({ error: 'forbidden' }, { status: 403, headers: PRIVATE })
  }
  await guardWrite(event, 'EDITS')
  const id = positiveId(event.params.id)
  if (!id) return json({ error: 'missing' }, { status: 404, headers: PRIVATE })

  const { DB, MEDIA } = env(event)
  const sighting = await getSighting(DB, id)
  const entry = sighting && !sighting.hidden_at ? await getEntryRow(DB, sighting.entry_id) : null
  if (!sighting || sighting.hidden_at || !entry || entry.hidden_at || entry.merged_into) {
    return json({ error: 'missing' }, { status: 404, headers: PRIVATE })
  }

  let form: FormData
  try {
    form = await event.request.formData()
  } catch {
    return json({ error: 'image' }, { status: 400, headers: PRIVATE })
  }

  const rev = positiveId(String(form.get('rev') ?? ''))
  if (!rev || rev !== sighting.rev) {
    return json({ error: 'conflict' }, { status: 409, headers: PRIVATE })
  }

  const rawPos = String(form.get('position') ?? '')
  if (!/^\d+$/.test(rawPos)) {
    return json({ error: 'image' }, { status: 400, headers: PRIVATE })
  }
  const position = Number(rawPos)
  const picture = sighting.media[position]
  const imageKey = String(form.get('image_key') ?? '')
  if (!picture || (imageKey && picture.image_key !== imageKey)) {
    return json({ error: 'conflict' }, { status: 409, headers: PRIVATE })
  }

  const rawBox = String(form.get('box') ?? '')
  const box = rawBox ? readBoxes(rawBox, picture.image_w, picture.image_h) : null
  if (rawBox && !box) {
    return json({ error: 'image' }, { status: 400, headers: PRIVATE })
  }

  if (box === picture.box) {
    return json({ ok: true, rev: sighting.rev, picture }, { headers: PRIVATE })
  }

  const thumbFile = form.get('thumb')
  const thumb = thumbFile instanceof File && thumbFile.size > 0 && thumbFile.size <= MAX_THUMB
    ? await prepareImage(thumbFile, MAX_THUMB)
    : null
  if (!thumb) {
    return json({ error: 'image' }, { status: 400, headers: PRIVATE })
  }

  await storeImage(MEDIA, thumb)
  const updatedPicture = { ...picture, box, thumb_key: thumb.key }
  const media = sighting.media.map((item, idx) => (idx === position ? updatedPicture : item))

  const rawCites = await rawCitesOfSighting(DB, sighting.id)
  const fields = {
    ...Object.fromEntries(SIGHTING_FIELDS.map(field => [field, sighting[field]])),
    vias: sighting.vias.map(({ id: _, ...via }) => via),
    cites: rawCites,
  } as SightingFields

  const person = await writer(event, DB)
  const who = { actor: person.id, ip: await ipHash(event) }
  const result = await editSighting(DB, sighting.id, rev, fields, media, who, null, sighting.entry_id)
  if (!result.ok) {
    const status = result.code === 'conflict' ? 409 : result.code === 'missing' || result.code === 'merged' ? 404 : 400
    return json({ error: result.code }, { status, headers: PRIVATE })
  }

  notifyIndexNow(event, { entries: [sighting.entry_id], sources: citedBy(sighting) })
  return json({ ok: true, rev: result.rev, picture: updatedPicture }, { headers: PRIVATE })
}
