import { error, fail, redirect } from '@sveltejs/kit'
import { parseSightingRef } from '$lib/cites'
import { recordCode } from '$lib/code'
import type { LinkBoardDraft, LinkEdgeDraft } from '$lib/entry-links'
import { isCiteKind, type CiteKind } from '$lib/scripts'
import { readDates } from '$lib/server/date-readings'
import { CITATION_FIELDS, getEntry, saveEntryLinks, type Cite, type EntryLinkEdit } from '$lib/server/entries'
import { chargeWrites, env, guardWrite, ipHash } from '$lib/server/guard'
import { notifyIndexNow } from '$lib/server/indexnow'
import { writer } from '$lib/server/people'
import { positiveId, recordIdParam } from '../../../_submission.server'
import type { Actions, PageServerLoad } from './$types'

const cleanText = (raw: FormDataEntryValue | null, max: number): string | null => {
  if (typeof raw !== 'string') return null
  const value = raw.normalize('NFC').trim()
  return value ? value.slice(0, max) : null
}

export const load: PageServerLoad = async (event) => {
  const id = recordIdParam(event.params.code)
  if (!id) error(404)
  const { DB } = env(event)
  const found = await getEntry(DB, id)
  if (!found || found.entry.hidden_at) error(404)
  if (found.entry.merged_into) redirect(302, `/${event.params.locale}/${recordCode(found.entry.merged_into)}/links`)
  const sightings = found.sightings.filter(sighting => !sighting.hidden_at)
  const dates = await readDates(DB, [
    ...sightings.flatMap(sighting => [
      sighting.report_date,
      sighting.original_date,
      ...sighting.cites.flatMap(cite => [cite.report_date, cite.target?.report_date ?? null, cite.target?.original_date ?? null]),
    ]),
  ])
  return { id, entry: found.entry, sightings, dates }
}

export const actions: Actions = {
  default: async (event) => {
    await guardWrite(event, 'EDITS')
    const id = recordIdParam(event.params.code)
    if (!id) error(404)
    const { DB } = env(event)
    const found = await getEntry(DB, id)
    if (!found || found.entry.hidden_at || found.entry.merged_into) error(404)
    const sightings = found.sightings.filter(sighting => !sighting.hidden_at)
    const form = await event.request.formData()
    const summary = cleanText(form.get('summary'), 500)

    const draft: LinkBoardDraft = {}
    const edits: EntryLinkEdit[] = []
    let invalidCross = false

    for (const sighting of sightings) {
      const submittedRev = positiveId(String(form.get(`rev_${sighting.id}`) ?? ''))
      const baseRev = submittedRev ?? sighting.rev
      const existingByTarget = new Map<number, typeof sighting.cites[number]>()
      const preservedNonWitness: Cite[] = []
      for (const cite of sighting.cites) {
        if (cite.status === 'witness' && cite.sighting !== null) {
          existingByTarget.set(cite.sighting, cite)
        } else if (cite.status === 'unseen' || cite.status === 'removed') {
          preservedNonWitness.push({
            kind: cite.kind,
            sighting: cite.sighting,
            url: cite.url,
            title: cite.title,
            author: cite.author,
            publisher: cite.publisher,
            report_date: cite.report_date,
            container: cite.container,
            source_kind: cite.source_kind,
            publication_kind: cite.publication_kind,
            volume: cite.volume,
            number: cite.number,
            quote: cite.quote,
            note: cite.note,
          })
        }
      }

      const rawChecked = form.getAll(`cite_${sighting.id}`)
      const checkedIds: number[] = []
      const seenTargets = new Set<number>()
      const edges: Record<number, LinkEdgeDraft> = {}

      for (const entry of rawChecked) {
        const targetId = positiveId(String(entry))
        if (!targetId || seenTargets.has(targetId)) continue
        seenTargets.add(targetId)
        checkedIds.push(targetId)
      }

      const rawCross = String(form.get(`cross_${sighting.id}`) ?? '').trim()
      const rawCrossKind = String(form.get(`cross_kind_${sighting.id}`) ?? '')
      const crossKind: CiteKind = isCiteKind(rawCrossKind) ? rawCrossKind : 'quotes'
      const crossNote = String(form.get(`cross_note_${sighting.id}`) ?? '').normalize('NFC').trim().slice(0, 5000)

      const nextWitnessCites: Cite[] = []
      const makeWitnessCite = (targetId: number, kind: CiteKind, note: string | null): Cite => {
        const prev = existingByTarget.get(targetId)
        const baseCitation = prev
          ? Object.fromEntries(CITATION_FIELDS.map(field => [field, prev[field]])) as Pick<Cite, (typeof CITATION_FIELDS)[number]>
          : { url: null, title: null, author: null, publisher: null, report_date: null, container: null, source_kind: null, publication_kind: null, volume: null, number: null }
        return {
          kind,
          sighting: targetId,
          ...baseCitation,
          quote: kind === 'edition' ? null : (prev?.quote ?? null),
          note: kind === 'derived' ? note : (kind === 'edition' ? null : (prev?.note ?? null)),
        }
      }

      for (const targetId of checkedIds) {
        const rawKind = String(form.get(`kind_${sighting.id}_${targetId}`) ?? '')
        const kind: CiteKind = isCiteKind(rawKind) ? rawKind : (existingByTarget.get(targetId)?.kind ?? 'quotes')
        const rawNote = form.get(`note_${sighting.id}_${targetId}`)
        const note = rawNote !== null ? cleanText(rawNote, 5000) : (existingByTarget.get(targetId)?.note ?? null)
        edges[targetId] = { kind, note: note ?? '' }
        nextWitnessCites.push(makeWitnessCite(targetId, kind, note))
      }

      if (rawCross) {
        const crossTargetId = parseSightingRef(rawCross)
        if (!crossTargetId) {
          invalidCross = true
        } else if (!seenTargets.has(crossTargetId)) {
          seenTargets.add(crossTargetId)
          nextWitnessCites.push(makeWitnessCite(crossTargetId, crossKind, crossNote || null))
        }
      }

      draft[sighting.id] = { edges, cross: rawCross, crossKind, crossNote }
      edits.push({
        sightingId: sighting.id,
        baseRev,
        cites: [...preservedNonWitness, ...nextWitnessCites],
      })
    }

    if (invalidCross) return fail(400, { error: 'citeMissing', draft, summary })

    // Charge extra write tokens when more than one sighting's cites actually change.
    const changedCount = edits.filter(edit => {
      const current = sightings.find(s => s.id === edit.sightingId)
      if (!current) return false
      const prevWitness = current.cites
        .filter(c => c.status === 'witness' && c.sighting !== null)
        .map(c => `${c.sighting}:${c.kind}:${c.note ?? ''}`).sort().join('|')
      const nextWitness = edit.cites
        .filter(c => c.sighting !== null && current.cites.every(old => !(old.status === 'removed' && old.sighting === c.sighting)))
        .map(c => `${c.sighting}:${c.kind}:${c.note ?? ''}`).sort().join('|')
      return prevWitness !== nextWitness
    }).length

    if (changedCount > 1 && !(await chargeWrites(event, 'EDITS', changedCount - 1))) {
      return fail(429, { error: 'slow', draft, summary })
    }

    const person = await writer(event, DB)
    const result = await saveEntryLinks(DB, id, edits, { actor: person.id, ip: await ipHash(event) }, summary)
    if (!result.ok) {
      const status = result.code === 'conflict' ? 409 : 400
      return fail(status, { error: result.code, draft, summary })
    }
    if (result.updated > 0) notifyIndexNow(event, { entries: [id] })
    redirect(303, `/${event.params.locale}/${recordCode(id)}`)
  },
}
