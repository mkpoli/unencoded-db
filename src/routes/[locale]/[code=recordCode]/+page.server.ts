import { quotedWork } from '$lib/cites'
import { recordCode } from '$lib/code'
import { readDates, sightingDates } from '$lib/server/date-readings'
import { prepareTag, taxonomy } from '$lib/server/tags'
import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit'
import { addComment, cleanComment, commentsOf, setCommentHidden } from '$lib/server/comments'
import { isDescription } from 'ids-input'
import { cleanIds, encodedCharacter } from '$lib/ids'
import { closenessOf } from '$lib/scripts'
import { earliestSighting, editEntry, evidenceOrder, getEntry, putBackEntry, radicalCounts, readEntryFields, retiredAt, tagsUnproven } from '$lib/server/entries'
import { readNewTag } from '$lib/tags'
import { encodingsOf, newClaim, shapeCodeClaimsOf, valuesOf } from '$lib/claims'
import { resolveShapeCodes, type ResolvedShapeCode } from '$lib/server/shape-codes'
import { filedUnder, radicalPath } from '$lib/radicals'
import { env, guardWrite, ipHash } from '$lib/server/guard'
import { setEntryReviewed } from '$lib/server/imports'
import { notifyIndexNow } from '$lib/server/indexnow'
import { proposedBack } from '$lib/server/restore'
import { writer } from '$lib/server/people'
import { relatedRecords } from '$lib/server/related-records'
import { mayPutBack, retirementOf, retiring, returning } from '$lib/server/retire'
import { getCheck, versionOf } from '$lib/server/checks'
import { closedTo, isWaiting, mayRead, unseenBy } from '$lib/server/waiting'
import { archivesOfSources } from '$lib/server/source-archives'
import { irgSourcesFor } from '$lib/server/unihan'
import { positiveId, recordIdParam } from '../../_submission.server'
import { isSourceless } from '$lib/warning'
import type { Actions, PageServerLoad } from './$types'

// What the page of a number says of a record that was never shown: that there is one.
const outline = (entry: FullEntry) => ({ ...Object.fromEntries(Object.keys(entry).map(key => [key, null])), id: entry.id, rev: entry.rev, hidden_at: entry.hidden_at, removed_by: entry.removed_by, created_at: entry.created_at, updated_at: entry.updated_at }) as FullEntry
type FullEntry = NonNullable<Awaited<ReturnType<typeof getEntry>>>['entry']

export const load: PageServerLoad = async (event) => {
  const id = recordIdParam(event.params.code)
  if (!id) error(404)
  const db = env(event).DB
  let found = await getEntry(db, id)
  if (!found) error(404)
  const check = isWaiting(found.entry) ? found.entry.check_id : null
  if (check === null ? found.entry.hidden_at && !found.entry.removed_by : !await mayRead(db, check, event.locals.person?.id)) error(404)
  const waiting = check === null ? null : await getCheck(db, check)
  // The version is read before what is shown of it, so that a change in between makes it an old one.
  const seen = check === null ? null : await versionOf(db, id)
  if (check !== null) found = (await getEntry(db, id))!
  if (check === null && (found.entry.merged_into || found.entry.hidden_at)) {
    const removal = await retirementOf(db, id)
    if (!removal) error(404)
    const standing = removal.kind === 'merged' ? await retiring(db, event.locals.person, removal.by_id) : await returning(db, event.locals.person, found.entry)
    return {
      removed: true,
      waiting: null,
      removal,
      standing,
      mayPutBack: mayPutBack(standing),
      // Whether a source brings the number back, and whether one was added and waits for a moderator.
      lacksSource: removal.kind === 'removed' && Boolean(removal.reason && isSourceless(removal.reason)) && !await unseenBy(db, found.entry, event.locals.person?.id),
      proposedBack: await proposedBack(db, id),
      // What was added since the number was retired: for the moderators who decide on it.
      added: event.locals.person?.moderator && !event.locals.person.banned && removal.kind === 'removed'
        ? found.sightings.filter(s => !s.hidden_at && s.created_at > found.entry.hidden_at!).map(s => ({
          id: s.id,
          cited: [
            { text: [s.author, s.title, s.place, s.publisher, s.report_date, s.page, s.note].filter(Boolean).join(' · '), url: s.url },
            ...s.vias.map(via => ({ text: [via.author, via.title, via.publisher, via.report_date].filter(Boolean).join(' · '), url: via.url })),
          ],
          pictures: [...s.media, ...s.vias.flatMap(via => via.pictures ?? [])].map(picture => ({ image: picture.image_key, thumb: picture.thumb_key })),
        }))
        : [],
      dates: new Map<string, never>(),
      archives: new Map<number, never>(),
      idsAdd: null,
      related: [],
      about: null,
      comments: [],
      irgSources: {} as Record<string, string[]>,
      entry: { ...(found.entry.check_id === null ? found.entry : outline(found.entry)), description: null, glyph: null, cover_key: null, cover_place: null },
      claims: [],
      sightings: [],
      filed: [],
      tags: [],
      groups: [],
      derivedShapeCodes: [] as ResolvedShapeCode[],
      earliest: null,
    }
  }
  // The radicals the record is filed under, from the Kangxi radical down to the branch that holds it.
  const path = radicalPath(found.entry.ids, found.entry.radical)
  const held = path ? await radicalCounts(env(event).DB, path[0]) : null
  const filed = path && held ? filedUnder(path, held.counts, held.stated).map(({ path, radical }) => ({ path, radical })) : []
  const shown = found.sightings.filter(s => !s.hidden_at)
  // The archived copies of every source the evidence cites, as a work or a go-between.
  const cited = shown.flatMap(sighting => [sighting.source_id, ...sighting.vias.map(via => via.id)]).filter(id => id !== null)
  const [dates, archives] = await Promise.all([readDates(env(event).DB, sightingDates(shown)), archivesOfSources(env(event).DB, cited)])
  const sightings = evidenceOrder(shown, dates)
  // The record's earliest attestation, and which piece of evidence holds it.
  const earliest = earliestSighting(sightings, dates)
  // A description another page proposes to add, ?ids_add=: one, and only a whole one. It is added to the form, not saved.
  const proposed = cleanIds(event.url.searchParams.get('ids_add') ?? '')
  const idsAdd = isDescription(proposed) ? proposed : null
  // The evidence a comment is to be about, ?about=: one of the record's own.
  const asked = positiveId(event.url.searchParams.get('about') ?? '')
  const about = asked && sightings.some(sighting => sighting.id === asked) ? asked : null
  const unicodeChars = encodingsOf(found.claims)
    .filter(encoding => encoding.charset === 'unicode')
    .map(encoding => encodedCharacter(encoding.code))
    .filter(Boolean)
  const [comments, related, irgSources, standing] = await Promise.all([
    commentsOf(env(event).DB, id, Boolean(event.locals.person?.moderator)),
    relatedRecords(env(event).DB, id, found.claims),
    irgSourcesFor(unicodeChars, {
      assets: event.platform?.env?.ASSETS,
      fetch: event.fetch,
      origin: event.url.origin,
    }),
    retiring(db, event.locals.person),
  ])
  const derivedShapeCodes = resolveShapeCodes(valuesOf(found.claims, 'ids'), shapeCodeClaimsOf(found.claims))
  return { removed: false, waiting: waiting && { check: waiting.id, person: waiting.person, name: waiting.name, ...seen! }, removal: null, standing, mayPutBack: false, lacksSource: false, proposedBack: false, added: [], dates, archives, idsAdd, related, about, comments, irgSources, derivedShapeCodes, entry: found.entry, claims: found.claims, sightings, filed, ...(await taxonomy(env(event).DB)), earliest: earliest && { year: earliest.text, kind: earliest.kind, sighting: earliest.sighting.id, closeness: closenessOf(earliest.sighting.closeness), quoted: quotedWork(closenessOf(earliest.sighting.closeness), Number(earliest.text), earliest.sighting.cites, dates) } }
}

async function commentVisibility(event: RequestEvent, hidden: boolean) {
  await guardWrite(event, 'EDITS', true)
  const id = recordIdParam(event.params.code)
  const comment = positiveId(String((await event.request.formData()).get('comment') ?? ''))
  if (!id || !comment || !await setCommentHidden(env(event).DB, id, comment, hidden, event.locals.person!.id)) error(404)
  redirect(303, `/${event.params.locale}/${recordCode(id)}#comment-${comment}`)
}

export const actions: Actions = {
  comment: async (event) => {
    await guardWrite(event, 'EDITS')
    const id = recordIdParam(event.params.code)
    if (!id) error(404)
    const { DB } = env(event)
    const found = await getEntry(DB, id)
    if (!found || found.entry.hidden_at || found.entry.merged_into) error(404)
    const form = await event.request.formData()
    const asked = String(form.get('about') ?? '')
    const about = asked ? positiveId(asked) : null
    if (asked && !found.sightings.some(sighting => sighting.id === about && !sighting.hidden_at)) error(404)
    const body = cleanComment(form.get('body'))
    if (!body) return fail(400, { error: 'comment', comment: String(form.get('body') ?? '').slice(0, 20000), about })
    const person = await writer(event, DB)
    const comment = await addComment(DB, { entry: id, sighting: about }, body, { actor: person.id, ip: await ipHash(event) })
    redirect(303, `/${event.params.locale}/${recordCode(id)}#comment-${comment}`)
  },
  hideComment: event => commentVisibility(event, true),
  unhideComment: event => commentVisibility(event, false),
  putBack: async (event) => {
    await guardWrite(event, 'EDITS')
    const id = recordIdParam(event.params.code)
    if (!id) error(404)
    const { DB } = env(event)
    const retired = await retiredAt(DB, id)
    const found = await getEntry(DB, id)
    if (!found || !found.entry.hidden_at || !found.entry.removed_by || found.entry.merged_into) error(404)
    if (!mayPutBack(await returning(DB, event.locals.person, found.entry))) error(403)
    const person = await writer(event, DB)
    if (await putBackEntry(DB, id, { actor: person.id, ip: await ipHash(event) }, retired) !== 'done') error(409)
    notifyIndexNow(event, { entries: [id] })
    redirect(303, `/${event.params.locale}/${recordCode(id)}`)
  },
  edit: async (event) => {
    await guardWrite(event, 'EDITS')
    const id = recordIdParam(event.params.code)
    if (!id) error(404)
    const { DB } = env(event)
    const found = await getEntry(DB, id)
    if (!found || found.entry.merged_into || await closedTo(DB, found.entry, event.locals.person?.id)) error(404)
    const form = await event.request.formData()
    const { tags, groups } = await taxonomy(DB)
    const { fields: read, error: claimError } = readEntryFields(form, tags, { ...found.entry, claims: found.claims })
    // A tag typed into the form without scripts is made with the edit and attached.
    const fresh = readNewTag(form, tags)
    const named = fresh && fresh !== 'invalid' ? fresh.name : null
    const values = named && !read.claims.some(claim => claim.kind === 'tag' && claim.value === named) ? { ...read, claims: [...read.claims, newClaim('tag', named)] } : read
    if (claimError) return fail(400, { error: claimError, values })
    if (fresh === 'invalid') return fail(400, { error: 'tag', values })
    const rev = positiveId(String(form.get('rev') ?? ''))
    if (!rev || rev !== found.entry.rev) return fail(409, { error: 'conflict', values })
    if (tagsUnproven(found.claims, values.claims, found.sightings)) return fail(400, { error: 'selfMade', values })
    const person = await writer(event, DB)
    const summary = String(form.get('summary') ?? '').trim().slice(0, 500) || null
    const who = { actor: person.id, ip: await ipHash(event) }
    // The tags of a record that waits are made when it is passed.
    const tag = fresh ? prepareTag(DB, tags, fresh, who, groups) : null
    if (tag && !tag.ok) return fail(400, { error: 'tag', values })
    const result = await editEntry(DB, id, rev, values, who, summary, 'edit', null, tag?.make)
    if (!result.ok) return fail(result.code === 'conflict' ? 409 : 404, { error: result.code, values })
    notifyIndexNow(event, { entries: [id] })
    redirect(303, `/${event.params.locale}/${recordCode(id)}`)
  },
  review: async (event) => {
    await guardWrite(event, 'EDITS')
    const id = recordIdParam(event.params.code)
    if (!id) error(404)
    const { DB } = env(event)
    const form = await event.request.formData()
    const reviewed = form.get('reviewed') !== '0'
    const person = await writer(event, DB)
    const result = await setEntryReviewed(DB, id, reviewed, { actor: person.id, ip: await ipHash(event) })
    if (!result.ok) error(result.code === 'notImported' ? 400 : 404)
    redirect(303, `/${event.params.locale}/${recordCode(id)}`)
  },
}
