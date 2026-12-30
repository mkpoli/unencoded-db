import { fail, redirect } from '@sveltejs/kit'
import { valuesOf } from '$lib/claims'
import { recordCode } from '$lib/code'
import { BATCH_ROWS_MAX } from '$lib/limits'
import { addSighting, citesEvidence, createEntry, evidenceError, getEntry, readBoxes, readEntryFields, readSightingFields, sightingError, SightingLimitError, SIGHTINGS_MAX, tagSelfMade, validateCiteTargets, type StoredImage } from '$lib/server/entries'
import { SELF_MADE_TAG } from '$lib/scripts'
import { chargeWrites, env, guardWrite, ipHash } from '$lib/server/guard'
import { archiveCited } from '$lib/server/archive'
import { MAX_IMAGE, MAX_THUMB, prepareImage, storeImage } from '$lib/server/image'
import { cleanImportName, findOrCreateImport } from '$lib/server/imports'
import { notifyIndexNow } from '$lib/server/indexnow'
import { writer } from '$lib/server/people'
import { taxonomy } from '$lib/server/tags'
import { loadBatchSightingSeed, loadSourceSeed, readImages, readViaPictures, recordNamed, storeImages, type ReadImage } from '../../_submission.server'
import { forgetRefusals, heed, openWarning, recordRefusal } from '$lib/server/warning'
import { isUnsourced, type Warning } from '$lib/warning'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const { DB } = env(event)
  const [{ tags, groups }, seed, sourceSeed, warning] = await Promise.all([
    taxonomy(DB),
    loadBatchSightingSeed(DB, event.url.searchParams.get('sighting')),
    loadSourceSeed(DB, event.url.searchParams.get('source')),
    openWarning(DB, event.locals.person),
  ])
  return { tags, groups, seed, sourceSeed: seed ? null : sourceSeed, warning }
}

// Row 0 names no row.
const reject = <Values>(status: 400 | 429, error: string, values: Values, row = 0, warning: Warning | null = null) => fail(status, { error, row, warning, values })
const filled = (value: FormDataEntryValue | null | undefined) => value instanceof File && value.size > 0
type Prepared = NonNullable<Awaited<ReturnType<typeof prepareImage>>>

export const actions: Actions = {
  // One source, optional shared evidence image, and shared tags, with a row for each character.
  // Each row either creates a new record (`ids`, with an optional `row_related_character` and its
  // `row_related_relationship`) or attaches evidence to an existing record (`row_record`),
  // with its own crop mark (`row_shared_box` / `row_shared_thumb`) on the shared image, or its own picture
  // (`image` / `thumb` / `box`) when no shared image is used.
  default: async (event) => {
    await guardWrite(event, 'ADDS')
    const { DB, MEDIA } = env(event)
    const form = await event.request.formData()
    const { tags } = await taxonomy(DB)
    const sharedFiling = new FormData()
    for (const name of ['tags_present', 'tag', 'tags', 'genres_present', 'genre', 'collections_present', 'collection']) {
      for (const value of form.getAll(name)) sharedFiling.append(name, value)
    }
    const seed = await loadBatchSightingSeed(DB, String(form.get('seed') ?? ''))
    const { fields: base, error: baseError } = readEntryFields(sharedFiling, tags), shared = readSightingFields(form)
    const rawImportName = String(form.get('import_name') ?? ''), importName = cleanImportName(rawImportName)
    const ids = form.getAll('ids').map(String)
    const records = form.getAll('row_record').map(String)
    const notes = form.getAll('row_note').map(String)
    const related = form.getAll('row_related_character').map(String), relationships = form.getAll('row_related_relationship').map(String)
    const sharedBoxes = form.getAll('row_shared_box').map(String)
    const sharedThumbs = form.getAll('row_shared_thumb')
    const files = form.getAll('image'), thumbs = form.getAll('thumb'), boxes = form.getAll('box')
    const count = Math.max(ids.length, records.length, notes.length, related.length, relationships.length, files.length, sharedBoxes.length)
    const typed = Array.from({ length: Math.min(count, BATCH_ROWS_MAX) }, (_, i) => ({
      ids: ids[i] ?? '',
      record: records[i] ?? '',
      note: notes[i] ?? '',
      related: related[i] ?? '',
      relationship: relationships[i] ?? 'uncertain',
    }))
    const sharedTags = [...new Set([...valuesOf(base.claims, 'tag'), ...(form.has('self_made') ? [SELF_MADE_TAG] : [])])]
    const sharedCollections = valuesOf(base.claims, 'collection')
    const values = { tags: sharedTags, collections: sharedCollections, import_name: rawImportName, ...shared, rows: typed }
    if (baseError) return reject(400, baseError, values)
    const shots = await readViaPictures(form, seed?.values.vias)
    if (shots.error) return reject(400, shots.error, values)
    const cited = readSightingFields(form, shots.all)
    if (count > BATCH_ROWS_MAX) return reject(400, 'batchTooMany', values)
    // A row's related character is found by its place, so a form that sends any sends one for every row.
    if ((related.length || relationships.length) && (related.length !== count || relationships.length !== count)) return reject(400, 'relatedCharacters', values)

    // Optional shared image: either uploaded once (`shared_image`) or kept from the seed sighting (`seed_media_key`).
    const sharedFile = form.get('shared_image')
    const sharedThumbFile = form.get('shared_thumb')
    const seedMediaKey = String(form.get('seed_media_key') ?? '').trim()
    let uploadedShared: { image: Prepared; thumb: Prepared } | null = null
    let seededShared: StoredImage | null = null

    if (filled(sharedFile)) {
      if ((sharedFile as File).size > MAX_IMAGE) return reject(400, 'image', values)
      const image = await prepareImage(sharedFile as File, MAX_IMAGE)
      if (!image) return reject(400, 'image', values)
      let thumb = image
      if (filled(sharedThumbFile)) {
        if ((sharedThumbFile as File).size > MAX_THUMB) return reject(400, 'image', values)
        const preparedThumb = await prepareImage(sharedThumbFile as File, MAX_THUMB)
        if (!preparedThumb) return reject(400, 'image', values)
        thumb = preparedThumb
      }
      uploadedShared = { image, thumb }
    } else if (seedMediaKey) {
      const matched = seed?.media.find(picture => picture.image_key === seedMediaKey) ?? null
      if (!matched) return reject(400, 'image', values)
      seededShared = matched
    }

    const hasSharedPicture = Boolean(uploadedShared || seededShared)
    const sharedWidth = uploadedShared?.image.width ?? seededShared?.image_w ?? 0
    const sharedHeight = uploadedShared?.image.height ?? seededShared?.image_h ?? 0

    // A row with nothing in it is skipped, so a spare row costs nothing.
    const chosen = typed
      .map((row, index) => ({
        ...row,
        index,
        picture: filled(files[index]),
        sharedBox: (sharedBoxes[index] ?? '').trim(),
      }))
      .filter(row => row.ids.trim() || row.record.trim() || row.note.trim() || row.related.trim() || row.picture || (hasSharedPicture && row.sharedBox))
    if (!chosen.length) return reject(400, 'batchRows', values)

    type PlannedRow = {
      index: number
      note: string
      targetId: number | null
      fields: ReturnType<typeof readEntryFields>['fields'] | null
      sharedBox: string | null
      sharedThumb: Prepared | null
      ownPictures: ReadImage[]
    }

    // Marked as self-made, the shared evidence tags the records the rows add to as well.
    const made = form.has('self_made')
    const idsOf = (fields: NonNullable<PlannedRow['fields']>) => valuesOf(fields.claims, 'ids')
    const unsourcedAt = async (error: string, index: number, fields: PlannedRow['fields']) => {
      if (fields && isUnsourced(error)) await recordRefusal(DB, await writer(event, DB), idsOf(fields), await ipHash(event))
      return reject(400, error, values, index + 1, await openWarning(DB, event.locals.person))
    }
    const rows: PlannedRow[] = []
    const targetCounts = new Map<number, number>()
    for (const row of chosen) {
      const targetText = row.record.trim()
      let targetId: number | null = null
      let fields: PlannedRow['fields'] = null

      if (targetText) {
        if (row.related.trim()) return reject(400, 'relatedCharacters', values, row.index + 1)
        targetId = recordNamed(targetText)
        if (!targetId) return reject(400, 'batchRecord', values, row.index + 1)
        const found = await getEntry(DB, targetId)
        const existing = found?.entry
        if (!found || !existing || existing.hidden_at || existing.merged_into) return reject(400, 'batchRecord', values, row.index + 1)
        const nextCount = (targetCounts.get(targetId) ?? existing.sightings) + 1
        if (nextCount > SIGHTINGS_MAX) return reject(400, 'sightingLimit', values, row.index + 1)
        targetCounts.set(targetId, nextCount)
        const refused = sightingError(cited, hasSharedPicture || row.picture, found, undefined, made)
        if (refused) return reject(400, refused, values, row.index + 1)
      } else {
        const entry = new FormData()
        entry.set('ids', row.ids)
        if (row.related.trim()) {
          entry.set('related_characters_present', '1')
          entry.set('related_character', row.related)
          entry.set('related_relationship', row.relationship)
          entry.set('related_difference', '')
          entry.set('related_evidence', '')
        }
        for (const tag of sharedTags) entry.append('tag', tag)
        if (sharedCollections.length) {
          entry.set('collections_present', '1')
          for (const collection of sharedCollections) entry.append('collection', collection)
        }
        const read = readEntryFields(entry, tags)
        if (read.error) return reject(400, read.error, values, row.index + 1)
        fields = read.fields
      }

      if (!hasSharedPicture && !row.picture && !citesEvidence(cited)) return unsourcedAt('evidence', row.index, fields)
      const unsourced = fields && evidenceError([cited], [hasSharedPicture || Boolean(row.picture)], fields.claims)
      if (unsourced) return unsourcedAt(unsourced.error, row.index, fields)

      let sharedBox: string | null = null
      let sharedThumb: Prepared | null = null
      if (hasSharedPicture) {
        if (row.sharedBox) {
          sharedBox = readBoxes(row.sharedBox, sharedWidth, sharedHeight)
          if (!sharedBox) return reject(400, 'image', values, row.index + 1)
        }
        const rowThumb = sharedThumbs[row.index]
        if (filled(rowThumb)) {
          if ((rowThumb as File).size > MAX_THUMB) return reject(400, 'image', values, row.index + 1)
          const prepared = await prepareImage(rowThumb as File, MAX_THUMB)
          if (!prepared) return reject(400, 'image', values, row.index + 1)
          sharedThumb = prepared
        }
      }

      let ownPictures: ReadImage[] = []
      if (!hasSharedPicture && row.picture) {
        const own = new FormData()
        own.set('image', files[row.index])
        if (thumbs.length === files.length) own.set('thumb', thumbs[row.index])
        if (boxes.length === files.length) own.set('box', boxes[row.index])
        const read = await readImages(own)
        if (read === 'invalid') return reject(400, 'image', values, row.index + 1)
        ownPictures = read
      }

      rows.push({ index: row.index, note: row.note, targetId, fields, sharedBox, sharedThumb, ownPictures })
    }

    const added = rows.flatMap(row => row.fields ? [idsOf(row.fields)] : [])
    const warning = added.length ? await heed(DB, event.locals.person, form.get('warning'), added) : null
    if (warning) return reject(400, 'warning', values, 0, warning)
    if (!(await chargeWrites(event, 'ADDS', rows.length - 1))) return reject(429, 'slow', values)

    const badCite = await validateCiteTargets(DB, cited.cites)
    if (badCite) return reject(400, badCite, values)

    // Store shared image once (if uploaded) and per-row thumbnails/pictures.
    // For a seeded image, clear both box and thumb_key so unmarked rows use the uncropped image rather than the seed character's crop.
    let baseShared: StoredImage | null = seededShared ? { ...seededShared, box: null, thumb_key: seededShared.image_key } : null
    if (uploadedShared) {
      await storeImage(MEDIA, uploadedShared.image)
      if (uploadedShared.thumb.key !== uploadedShared.image.key) await storeImage(MEDIA, uploadedShared.thumb)
      baseShared = {
        image_key: uploadedShared.image.key,
        image_type: uploadedShared.image.type,
        image_w: uploadedShared.image.width,
        image_h: uploadedShared.image.height,
        thumb_key: uploadedShared.thumb.key,
        box: null,
      }
    }

    const rowMedia: StoredImage[][] = []
    for (const row of rows) {
      if (baseShared) {
        let thumbKey = baseShared.thumb_key
        if (row.sharedThumb) {
          await storeImage(MEDIA, row.sharedThumb)
          thumbKey = row.sharedThumb.key
        } else if (row.sharedBox) {
          thumbKey = baseShared.image_key
        }
        rowMedia.push([{ ...baseShared, thumb_key: thumbKey, box: row.sharedBox }])
      } else {
        rowMedia.push(await storeImages(MEDIA, row.ownPictures))
      }
    }

    await storeImages(MEDIA, shots.files)
    const person = await writer(event, DB)
    const who = { actor: person.id, ip: await ipHash(event) }
    // The import holds the records this batch makes, so a batch that only adds evidence names none.
    const batchImport = importName && rows.some(row => row.targetId === null) ? await findOrCreateImport(DB, importName, who) : null
    let first = 0
    const touched: number[] = []
    const failed: { row: number; error: 'batchRecord' | 'sightingLimit'; input: (typeof typed)[number] }[] = []
    for (const [i, row] of rows.entries()) {
      const sightingFields = { ...cited, note: row.note.trim() || cited.note }
      if (row.targetId !== null) {
        try {
          const added = await addSighting(DB, row.targetId, sightingFields, rowMedia[i], who)
          if (!added) {
            failed.push({ row: row.index + 1, error: 'batchRecord', input: typed[row.index] })
            continue
          }
        } catch (cause) {
          if (cause instanceof SightingLimitError) {
            failed.push({ row: row.index + 1, error: 'sightingLimit', input: typed[row.index] })
            continue
          }
          throw cause
        }
        if (made) await tagSelfMade(DB, row.targetId, who)
        first ||= row.targetId
        touched.push(row.targetId)
      } else {
        const id = await createEntry(DB, row.fields!, sightingFields, rowMedia[i], who, [], batchImport?.id ?? null)
        first ||= id
        touched.push(id)
      }
    }
    await forgetRefusals(DB, person, added)
    if (!touched.length && failed.length) return reject(400, failed[0].error, values, failed[0].row)
    notifyIndexNow(event, { entries: [...new Set(touched)] })
    archiveCited(event, person.id, [cited])
    if (failed.length) {
      return fail(409, {
        error: null as string | null,
        row: 0,
        partial: {
          saved: [...new Set(touched)].map(id => ({ id, code: recordCode(id) })),
          failed: failed.map(({ row, error }) => ({ row, error })),
        },
        values: { ...values, rows: failed.map(item => item.input) },
      })
    }
    // An import holds nothing to show while its records wait.
    const savedIds = [...new Set(touched)]
    const waiting = batchImport && savedIds.length
      ? await DB.prepare(`SELECT check_id FROM entries WHERE id IN (${savedIds.map(() => '?').join(', ')}) AND import_id = ? AND check_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM entries WHERE import_id = ? AND check_id IS NULL AND hidden_at IS NULL AND merged_into IS NULL) ORDER BY id DESC LIMIT 1`).bind(...savedIds, batchImport.id, batchImport.id).first<{ check_id: number }>()
      : null
    redirect(303, `/${event.params.locale}/${waiting ? `imports/checks/${waiting.check_id}` : batchImport ? `imports/${batchImport.id}` : recordCode(first)}`)
  },
}
