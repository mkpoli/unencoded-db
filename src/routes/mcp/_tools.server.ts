import { quotations, QUOTATIONS_MAX } from '$lib/quotations'
import { readDates, sightingDates } from '$lib/server/date-readings'
// The tools an agent calls at /mcp. A write is put into the form the site's own pages send and goes through
// the same readers, limits and store, so a record an agent adds is checked exactly as one typed into /new.
// The tool names, schemas and result shapes follow the Model Context Protocol, revision 2025-11-25
// (https://modelcontextprotocol.io/specification/2025-11-25/server/tools).
import { Buffer } from 'node:buffer'
import { isHttpError, type RequestEvent } from '@sveltejs/kit'
import { idsLevels, isDescription } from 'ids-input'
import { creatorKey, newClaimKey, primaryIdsOf, type Claim, type ClaimKind, valuesOf } from '$lib/claims'
import { composeValue, FORMATIONS, FORMATION_MAX, FUNCTION_MAX, HYBRID_TAG, PART_MAX, PARTS_MAX, ROLES, ROLE_MAX, SCRIPT_MAX } from '$lib/composition'
import { parseRecordCode, recordCode } from '$lib/code'
import { DOCULECTS } from '$lib/doculects'
import { cleanNote, cleanTag, COLLECTIONS, DEFAULT_SCRIPT_TAG, TAG_IMPLIES_MAX, TAG_LENGTH_MAX, TAG_NOTE_MAX, TAG_TYPES, type Tag } from '$lib/tags'
import { isLocale, LOCALES, translate } from '$lib/i18n'
import { cleanIds, composeKeepingShapes, IDS_LENGTH_MAX, primaryIds } from '$lib/ids'
import { ADD_SIGHTINGS_MAX, BOXES_MAX, MEDIA_MAX, PICTURES_BODY_MAX, STROKES_MAX } from '$lib/limits'
import { REGISTRIES } from '$lib/registries'
import { RELATION_KINDS } from '$lib/related'
import { dateOrderWarnings } from '$lib/cites'
import { CITE_KINDS, CITES_MAX, CLOSENESS, CONTEXTS, datingOriginal, parseContexts, parseSightingTypes, PUBLICATION_KINDS, SELF_MADE_TAG, SIGHTING_TYPES, SOURCE_KINDS, STYLES, VIAS_MAX, type CiteKind } from '$lib/scripts'
import { candidates } from '$lib/server/candidates'
import { addComment, cleanComment, commentsOf, setCommentHidden } from '$lib/server/comments'
import { createTag, implyTag, moveTag, noteTag, renameTag, tagList, taxonomy, unimplyTag } from '$lib/server/tags'
import { exactTagMatches, extractHashTags } from '$lib/tag-search'
import { holdOf } from '$lib/server/hold'
import { forgetRefusals, heed, openWarning, recordRefusal } from '$lib/server/warning'
import { isUnsourced, type Warning } from '$lib/warning'
import { addSighting, CITATION_FIELDS, citesEvidence, citesThisSite, CiteValidationError, createEntry, describedBy, editEntry, editSighting, editSource, ENTRY_HISTORY_PAGE, getEntry, getEntryRow, getSighting, sightingError, tagsUnproven, getVisibleSource, heldPictures, history, linkedSightings, linkSightings, list, mediaVisible, mergeEntry, mergedInto, moveSighting, namedVias, openReports, preserveHiddenCites, putBackEntry, putBackSighting, rawCitesOfSighting, readBoxes, readCitationFields, readEntryFields, readSightingFields, redactRevision, removeEntry, removeSighting, resolveReport, restoreSighting, sameIds, SEARCH_LENGTH_MAX, SEARCH_TEXT_TERMS_MAX, setHidden, SHARED_SYNC_MAX, SIGHTING_FIELDS, SightingLimitError, SIGHTINGS_MAX, splitSighting, standsAlone, syncLinkedSightings, unmergeEntry, validateBatchCites, validateCiteTargets, viaKey, viaRows, type Cite, type SightingFields, type StoredImage, type ViaPicture, retiredAt, evidenceError } from '$lib/server/entries'
import { checkOf } from '$lib/server/checks'
import { closedTo, isWaiting, unseenBy } from '$lib/server/waiting'
import { chargeWrites, env, guardHold, guardWrite, ipHash } from '$lib/server/guard'
import { findOrCreateImport, IMPORT_NAME_MAX } from '$lib/server/imports'
import { archiveCited } from '$lib/server/archive'
import { checkInk, checkQuotes, checkReadings, checkRepeats, type MarkedPicture, type View } from '$lib/server/entry-check'
import { citedBy, notifyIndexNow } from '$lib/server/indexnow'
import { IRG_ORT_BATCH_MAX, OrtAttributionError, syncOrtBatch } from '$lib/server/irg-ort-sync'
import { MAX_WRITE_BODY } from '$lib/server/body-limit'
import { MAX_IMAGE, prepareImage, sniff } from '$lib/server/image'
import { pagesOf } from '$lib/pdf-pages'
import { boxesOf } from '$lib/picture'
import { heavyJpx, isPdf, JPX_PIXELS, PDF_SIDE, renderPdfPage } from '$lib/server/pdf'
import { lacksSource, restore, sourceError } from '$lib/server/restore'
import { leadsToHidden, mayPutBack, mayUnmerge, retirementOf, retiring, returning, type Retiring } from '$lib/server/retire'
import { RETIRE_OVER, RETIRE_REASONS, retireReason } from '$lib/retire'
import { AGENT_NAME_MAX, agentWriter, cleanAgentName, type AgentSaid } from '$lib/server/people'
import { entrySnapshot, revisionDates, revisionFields, sightingSnapshot } from '$lib/server/revisions'
import { editSourceAlias } from '$lib/server/source-aliases'
import { described, storeImages, type ReadImage } from '../_submission.server'

type Json = Record<string, unknown>
type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
export type ToolResult = { content: Content[]; isError?: boolean }

/** What a tool answers in place of a result, in words the agent can act on. */
class Refusal extends Error {
  constructor(message: string, readonly views: readonly View[] = []) { super(message) }
}

/** What a tool answers together with views of the places its call marked. */
class Shown {
  constructor(readonly value: Json, readonly views: readonly View[], readonly claims: readonly Claim[]) {}
}
const viewsOf = (views: readonly View[], words: string): Content[] => views.length ? [
  { type: 'text', text: words },
  ...views.flatMap(({ picture, box, png }): Content[] => [{ type: 'text', text: `Newly marked picture ${picture}, box [${box.join(', ')}]:` }, { type: 'image', data: Buffer.from(png).toString('base64'), mimeType: 'image/png' }]),
] : []
function compareWith(claims: readonly Claim[]) {
  const ids = claims.filter(claim => claim.kind === 'ids').map(claim => claim.value).join(', ')
  return `Below is each place you marked, with the box in red. You must compare the character inside the box with the description${ids ? ` ${ids}` : ' of this record'}, component by component. If the box holds a neighbouring character or cuts this one, correct the marks with edit_sighting; if the character differs from the description, correct the description.`
}

const said = (code: string, values?: Record<string, string | number>) => translate('en', `error.${code}`, values)
const record = (value: unknown): Json => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {}
const items = (value: unknown): unknown[] => Array.isArray(value) ? value : value == null ? [] : [value]
const text = (value: unknown) => typeof value === 'string' ? value : typeof value === 'number' ? String(value) : ''

function positiveInt(value: unknown, name: string) {
  if (typeof value === 'number') {
    if (Number.isSafeInteger(value) && value >= 1) return value
    throw new Refusal(`${name} must be a positive integer.`)
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (/^[1-9]\d{0,15}$/.test(trimmed)) {
      const parsed = Number(trimmed)
      if (Number.isSafeInteger(parsed)) return parsed
    }
  }
  throw new Refusal(`${name} must be a positive integer.`)
}

function choice(value: unknown, allowed: readonly string[], name: string) {
  const chosen = text(value).trim()
  if (chosen && !allowed.includes(chosen)) throw new Refusal(`${name} is one of: ${allowed.join(', ')}.`)
  return chosen
}
function link(value: unknown, name: string) {
  const address = text(value).trim()
  if (address && !/^https?:\/\//i.test(address)) throw new Refusal(`${name} must be an http or https address.`)
  return address
}
// The rows a list names by their place in it, from 1.
function places(value: unknown, count: number, name: string) {
  return items(value).map(place => {
    if (!Number.isInteger(place) || (place as number) < 1 || (place as number) > count) throw new Refusal(`${name} names rows by number, from 1 to ${count}.`)
    return place as number
  })
}

/** The id a record is named by: its number, or its code in either spelling. */
function recordId(value: unknown) {
  const named = text(value).trim()
  const id = /^[1-9]\d{0,15}$/.test(named) ? Number(named) : parseRecordCode(named)
  return id && Number.isSafeInteger(id) ? id : null
}
// A record's page without a locale opens in the reader's language.
const shownPicture = (event: RequestEvent, picture: ViaPicture) => ({ url: `${event.url.origin}/media/v2/${picture.image_key}`, width: picture.image_w, height: picture.image_h })
const shown = (event: RequestEvent, id: number) => ({ id, code: recordCode(id), url: `${event.url.origin}/${recordCode(id)}` })

// ---------- Writes ----------

export const isModerator = (event: RequestEvent) => Boolean(event.locals.person?.moderator && !event.locals.person.banned)

// Refuses whoever is paused or stopped, with the reason. `sourcing` is the record a source is added to.
async function refuseHeld(event: RequestEvent, sourcing: number | null = null) {
  try { await guardHold(event, sourcing) } catch (cause) {
    if (!isHttpError(cause)) throw cause
    if (cause.body.message === 'signin') throw new Refusal(said('signin'))
    if (cause.body.message === 'held' || cause.body.message === 'stopped') {
      const hold = await holdOf(env(event).DB, event.locals.person)
      throw new Refusal([said(cause.body.message), hold?.until && `Until ${hold.until}.`, hold?.note, hold?.records.length && `Records: ${hold.records.map(id => recordCode(id)).join(', ')}.`, `The rules: ${event.url.origin}/en/rules`].filter(Boolean).join(' '))
    }
    throw cause
  }
}

async function guard(event: RequestEvent, limit: 'ADDS' | 'EDITS', moderation = false, changes = !moderation) {
  if (moderation && !isModerator(event)) {
    throw new Refusal(event.locals.person?.banned ? said('banned') : 'This action requires moderator permission.')
  }
  if (changes) await refuseHeld(event)
  try { await guardWrite(event, limit, moderation) } catch (cause) {
    if (!isHttpError(cause)) throw cause
    if (cause.status === 403 && moderation && !event.locals.person?.banned) {
      throw new Refusal('This action requires moderator permission.')
    }
    throw new Refusal(cause.status === 403 ? said('banned') : cause.status === 503 ? said('paused') : cause.status === 429 ? said('slow') : cause.body.message)
  }
}

const OWN_PICTURE = /^\/media\/v2\/([a-f0-9]{64}\.(?:jpg|png|webp))$/
const DATA_PICTURE = /^data:image\/(?:jpeg|jpg|png|webp)(?:;[^;,]+)*;base64,([A-Za-z0-9+/=\s]+)$/i
const PICTURE_WAIT = 20_000
const REDIRECTS_MAX = 3
/** The most pictures one call has the site fetch from other sites. */
export const FETCHES_MAX = 10
/** The most PDF pages one call has the site draw; each takes about a second of the request's time. */
export const PDF_PAGES_MAX = 4

// What one call may still take in: bytes held in memory, and fetches from other sites.
/** The last page a range may name; whether the file has the page is known once it is opened. */
const PDF_PAGE_LAST = 99_999
type Budget = { bytes: number; fetches: number; pages?: number; seen?: Map<string, ReadImage['image']> }

// The bytes behind a picture's address, within what the call has left. Inline base64 data URLs are
// decoded directly without network fetches. A picture this site already shows comes from its own store.
// Another site's is fetched, following a few redirects by hand so that each hop is counted and stays a web address.
async function pictureBytes(event: RequestEvent, address: string, budget: Budget) {
  const limit = Math.min(MAX_IMAGE, budget.bytes)
  if (/^data:/i.test(address)) {
    const match = DATA_PICTURE.exec(address)
    if (!match) throw new Refusal('An inline picture must be a base64 JPEG, PNG, or WebP data URL.')
    const b64 = match[1].replace(/\s+/g, '')
    const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0
    if (Math.floor((b64.length * 3) / 4) - pad > limit) throw new Refusal(said('tooLarge'))
    let raw: string
    try { raw = atob(b64) } catch { throw new Refusal('The inline picture is not valid base64.') }
    if (raw.length > limit) throw new Refusal(said('tooLarge'))
    const bytes = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
    return bytes
  }
  let url: URL
  try { url = new URL(link(address, 'A picture')) } catch (cause) {
    if (cause instanceof Refusal) throw cause
    throw new Refusal(`Not a web address: ${address}`)
  }
  const large = new Refusal(`${said('tooLarge')} (${address})`)
  const failed = (status?: number) => new Refusal(`The picture could not be fetched${status ? ` (${status})` : ''}: ${address}`)
  const { DB, MEDIA } = env(event)
  const own = url.origin === event.url.origin ? OWN_PICTURE.exec(url.pathname) : null
  if (own) {
    const object = await mediaVisible(DB, own[1]) ? await MEDIA.get(own[1]) : null
    if (!object) throw new Refusal(`No picture at ${address}`)
    if (object.size > limit) throw large
    return new Uint8Array(await object.arrayBuffer())
  }
  if (budget.fetches < 1) throw new Refusal(`One call fetches up to ${FETCHES_MAX} pictures from other sites.`)
  budget.fetches--
  const signal = AbortSignal.timeout(PICTURE_WAIT)
  // Wikimedia and the National Archives of Japan refuse a request that does not say who sends it.
  const headers = { accept: 'image/jpeg, image/png, image/webp, application/pdf', 'user-agent': `GlyphAtlasRare/1.0 (+${event.url.origin}/mcp)` }
  let response: Response
  try {
    for (let hop = 0; ; hop++) {
      response = await fetch(url, { headers, redirect: 'manual', signal })
      const next = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null
      if (!next) break
      void response.body?.cancel().catch(() => {})
      url = new URL(next, url)
      if (hop >= REDIRECTS_MAX || !/^https?:$/.test(url.protocol)) throw failed(response.status)
    }
  } catch (cause) {
    throw cause instanceof Refusal ? cause : failed()
  }
  if (!response.ok || !response.body) {
    void response.body?.cancel().catch(() => {})
    throw failed(response.status)
  }
  if (Number(response.headers.get('content-length')) > limit) {
    void response.body.cancel().catch(() => {})
    throw large
  }
  // The header may be missing or wrong, so the body is counted as it arrives.
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) { void reader.cancel().catch(() => {}); throw large }
      chunks.push(value)
    }
  } catch (cause) {
    throw cause instanceof Refusal ? cause : failed()
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.byteLength }
  return bytes
}

// A sighting's pictures, fetched and checked and not yet stored. No thumbnail is cut here, so each picture
// is its own cover, as it is for a form sent without scripts.
async function readPictures(event: RequestEvent, value: unknown, budget: Budget): Promise<ReadImage[]> {
  const pictures = pictureItems(value)
  const read: ReadImage[] = []
  for (const picture of pictures) read.push(await readPicture(event, picture, budget))
  return read
}

// The pictures each via sends, as addresses; undefined for a via that sends none. A picture shows a source,
// so a via with pictures needs a citation, and a picture belongs to one via of the chain, which shares one
// allowance. Nothing is fetched here.
function viaPictureItems(vias: readonly Json[], form: FormData) {
  const named = namedVias(form)
  const given = new Set<string>()
  const rows = vias.map((via, index) => {
    if (via.pictures === undefined) return undefined
    const own = new Set<string>()
    for (const item of items(via.pictures)) {
      const picture = typeof item === 'string' ? { url: item } : record(item)
      if (picture.marks !== undefined) throw new Refusal('The pictures of a via take no marks.')
      const address = text(picture.url).trim()
      if (!address) throw new Refusal('Each picture needs a url.')
      own.add(address)
    }
    if (own.size && !named[index]) throw new Refusal(said('viaSourceAt', { position: index + 1 }))
    for (const address of own) {
      if (given.has(address)) throw new Refusal(said('viaPictureTwice'))
      given.add(address)
    }
    return [...own]
  })
  if (given.size > MEDIA_MAX) throw new Refusal(said('viaPictureCount', { most: MEDIA_MAX }))
  return rows
}

// The address of a picture this site holds, as its key.
function ownKey(event: RequestEvent, address: string) {
  let url: URL | null = null
  try { url = new URL(address) } catch { /* refused when it is read */ }
  return url?.origin === event.url.origin ? OWN_PICTURE.exec(url.pathname)?.[1] : undefined
}

type PlannedVia = ({ address: string; kept?: ViaPicture }[] | undefined)[]
// Each address as the picture `held` keeps it, which needs no fetch, or as one to fetch. A picture held
// twice in a via counts once and is refused in two.
function planViaPictures(event: RequestEvent, rows: ReturnType<typeof viaPictureItems>, held: ReadonlyMap<string, ViaPicture> = new Map()): PlannedVia {
  const owner = new Map<string, number>()
  return rows.map((row, index) => row?.flatMap(address => {
    const key = ownKey(event, address)
    const kept = key ? held.get(key) : undefined
    if (!kept) return [{ address }]
    if (owner.get(kept.image_key) === index) return []
    if (owner.has(kept.image_key)) throw new Refusal(said('viaPictureTwice'))
    owner.set(kept.image_key, index)
    return [{ address, kept }]
  }))
}

// The pictures of each via, fetched and not yet stored; those of `planned` that are kept are not fetched, and
// the fetched are in `files`.
async function readViaPictures(event: RequestEvent, planned: PlannedVia, budget: Budget) {
  const files: ReadImage[] = []
  const owner = new Map(planned.flatMap((row, index) => (row ?? []).flatMap(({ kept }) => kept ? [[kept.image_key, index] as const] : [])))
  const pictures: (ViaPicture[] | undefined)[] = []
  for (const [index, row] of planned.entries()) {
    if (!row) { pictures.push(undefined); continue }
    const own: ViaPicture[] = []
    for (const { address, kept } of row) {
      if (kept) { own.push(kept); continue }
      const read = await readPicture(event, { address, marks: undefined }, budget)
      const picture = described(read)
      if (own.some(held => held.image_key === picture.image_key)) continue
      if (owner.has(picture.image_key) && owner.get(picture.image_key) !== index) throw new Refusal(said('viaPictureTwice'))
      owner.set(picture.image_key, index)
      files.push(read)
      own.push(picture)
    }
    pictures.push(own)
  }
  return { pictures, files }
}

function pictureItems(value: unknown) {
  const asked = items(value).map(item => typeof item === 'string' ? { url: item } : record(item))
  // A picture that names several pages of a PDF stands for one picture a page.
  const pictures = asked.flatMap(({ url, marks, page, pages }) => {
    const address = text(url).trim()
    if (!address) throw new Refusal('Each picture needs a url.')
    if (page !== undefined && !(Number.isInteger(page) && (page as number) >= 1)) throw new Refusal('page is a whole number counted from 1.')
    if (pages === undefined) return [{ address, marks, page: page as number | undefined }]
    if (page !== undefined) throw new Refusal('Give page or pages, not both.')
    const named = pagesOf(text(pages), PDF_PAGE_LAST)
    if (!named) throw new Refusal('pages names pages counted from 1, such as "3", "2-4" or "1, 5-6".')
    if (named.length > 1 && items(marks).length) throw new Refusal('marks belong to one page: give each marked page as a picture of its own.')
    return named.map(each => ({ address, marks, page: each as number | undefined }))
  })
  if (pictures.length > MEDIA_MAX) throw new Refusal(`A sighting holds up to ${MEDIA_MAX} pictures.`)
  return pictures
}

// What the caller says it is. Either part may be left out, and a change is an agent's all the same.
function agentSaid(input: Json): AgentSaid {
  const said = input.agent === undefined ? {} : record(input.agent)
  const part = (value: unknown, field: string) => {
    if (value === undefined || value === null || value === '') return null
    const name = cleanAgentName(value)
    if (!name) throw new Refusal(`agent.${field} is a name of up to ${AGENT_NAME_MAX} characters.`)
    return name
  }
  return { harness: part(said.harness, 'harness'), model: part(said.model, 'model') }
}

// The marks of one picture, or null for none.
function marksOn(marks: unknown, width: number, height: number) {
  if (!items(marks).length) return null
  const box = readBoxes(JSON.stringify(marks), width, height)
  if (!box) throw new Refusal(`marks holds up to ${BOXES_MAX} boxes, each [x, y, width, height] in pixels inside the picture and at least 4 pixels a side. This picture is ${width} × ${height}.`)
  return box
}

async function readPicture(event: RequestEvent, { address, marks, page }: { address: string; marks: unknown; page?: number }, budget: Budget): Promise<ReadImage> {
  // An address asked twice in one call is fetched once; a PDF, once for each page asked.
  const asked = `${page ?? ''} ${address}`
  const label = /^data:/i.test(address) ? 'inline picture' : address
  let image = budget.seen?.get(asked)
  if (!image) {
    let bytes: Uint8Array = await pictureBytes(event, address, budget)
    budget.bytes -= bytes.byteLength
    // An image is told by its own first bytes before anything in it is read as a PDF's header.
    if (!/^data:/i.test(address) && !sniff(bytes) && isPdf(bytes)) {
      budget.pages ??= PDF_PAGES_MAX
      if (budget.pages < 1) throw new Refusal(`One call draws up to ${PDF_PAGES_MAX} PDF pages.`)
      const jpx = heavyJpx(bytes)
      if (jpx) throw new Refusal(`This PDF holds a JPEG 2000 image of ${jpx.width} × ${jpx.height} pixels, more than the site can draw (${JPX_PIXELS / 1e6} megapixels). Give a JPEG or PNG of the page instead: ${label}`)
      budget.pages--
      // The page is drawn here and kept as a picture; the PDF itself is not kept.
      const drawn = await renderPdfPage(bytes, page ?? 1)
      if (!drawn) throw new Refusal(`Page ${page ?? 1} of this PDF could not be drawn: ${label}`)
      bytes = drawn.bytes
    } else if (page !== undefined) throw new Refusal(`page is for a PDF, and this address is not one: ${label}`)
    image = await prepareImage(new File([bytes as BlobPart], 'picture'), MAX_IMAGE) ?? undefined
    if (!image) throw new Refusal(`${said('image')} (${label})`)
    ;(budget.seen ??= new Map()).set(asked, image)
  }
  return { image, thumb: image, box: marksOn(marks, image.width, image.height) }
}

function sightingForm(input: Json, allowDraftCites = false) {
  const form = new FormData()
  const put = (name: string, value: string) => { if (value.trim()) form.set(name, value) }
  put('url', link(input.url, 'url'))
  for (const name of ['place', 'title', 'author', 'publisher', 'report_date', 'container', 'volume', 'number', 'original_date', 'page', 'note', 'location', 'lat', 'lng', 'reaction_by', 'reaction_where']) put(name, text(input[name]))
  put('source_kind', choice(input.source_kind, SOURCE_KINDS, 'source_kind'))
  put('publication_kind', choice(input.publication_kind, PUBLICATION_KINDS, 'publication_kind'))
  put('style', choice(input.style, STYLES, 'style'))
  put('closeness', choice(input.closeness, CLOSENESS, 'closeness'))
  for (const context of items(input.contexts)) form.append('contexts', choice(context, CONTEXTS, 'contexts'))
  for (const type of items(input.types)) form.append('types', choice(type, SIGHTING_TYPES, 'types'))
  const quotes = items(input.quotes)
  if (quotes.length > QUOTATIONS_MAX) throw new Refusal(`A sighting quotes up to ${QUOTATIONS_MAX} passages.`)
  for (const item of quotes) {
    const quote = record(item)
    form.append('quote_text', text(quote.text))
    form.append('quote_locator', text(quote.locator))
  }
  const vias = items(input.vias).map(record)
  if (vias.length > VIAS_MAX) throw new Refusal(`A sighting names up to ${VIAS_MAX} vias.`)
  for (const via of vias) {
    for (const field of CITATION_FIELDS) form.append(`via_${field}`, field === 'url' ? link(via.url, 'A via url') : field === 'source_kind' ? choice(via.source_kind, SOURCE_KINDS, 'A via source_kind') : field === 'publication_kind' ? choice(via.publication_kind, PUBLICATION_KINDS, 'A via publication_kind') : text(via[field]))
    form.append('via_quote', text(via.quote))
  }
  const cites = items(input.cites).map(record)
  if (cites.length > CITES_MAX) throw new Refusal(`A sighting names up to ${CITES_MAX} cited older works.`)
  for (const cite of cites) {
    const kind = choice(cite.kind, CITE_KINDS, 'A cite kind') || 'quotes'
    const hasSighting = cite.sighting !== undefined && cite.sighting !== null && cite.sighting !== ''
    const hasDraft = cite.draft_sighting !== undefined && cite.draft_sighting !== null && cite.draft_sighting !== ''
    if (hasSighting && hasDraft) throw new Refusal('A cite cannot set both sighting and draft_sighting.')
    let target = ''
    if (hasDraft) {
      if (!allowDraftCites) throw new Refusal('draft_sighting is only valid inside add_record.')
      if (!Number.isInteger(cite.draft_sighting) || (cite.draft_sighting as number) < 1) throw new Refusal('A cite draft_sighting is a 1-based positive integer place in sightings.')
      target = `@${cite.draft_sighting}`
    } else if (hasSighting) {
      if (!Number.isInteger(cite.sighting) || (cite.sighting as number) < 1) throw new Refusal('A cite sighting is a positive integer sighting id.')
      target = String(cite.sighting)
    }
    form.append('cite_kind', kind)
    form.append('cite_sighting', target)
    for (const field of CITATION_FIELDS) form.append(`cite_${field}`, field === 'url' ? link(cite.url, 'A cite url') : field === 'source_kind' ? choice(cite.source_kind, SOURCE_KINDS, 'A cite source_kind') : field === 'publication_kind' ? choice(cite.publication_kind, PUBLICATION_KINDS, 'A cite publication_kind') : text(cite[field]))
    form.append('cite_quote', text(cite.quote))
    form.append('cite_note', text(cite.note))
  }
  return form
}

const readMarks = ({ image, box }: ReadImage): MarkedPicture => ({ key: image.key, type: image.type, width: image.width, height: image.height, box, bytes: async () => image.bytes })
const storedMarks = (media: R2Bucket, picture: StoredImage): MarkedPicture => ({
  key: picture.image_key, type: picture.image_type, width: picture.image_w, height: picture.image_h, box: picture.box,
  bytes: async () => { const object = await media.get(picture.image_key); return object ? new Uint8Array(await object.arrayBuffer()) : null },
})

// The marks a call states, read against the pictures and against the sightings that show them, before anything
// is stored. What is surely wrong is refused, and the rest goes back as warnings.
async function markWarnings(db: D1Database, sightings: readonly MarkedPicture[][], entry: number | null, edited: Parameters<typeof checkRepeats>[3] = null): Promise<{ marks: string[]; views: View[] }> {
  const repeats = await checkRepeats(db, sightings, entry, edited)
  const ink = await checkInk(sightings.flat(), true), warnings = [...repeats.warnings, ...ink.warnings]
  if (repeats.refused.length) throw new Refusal([...new Set([...repeats.refused, ...ink.refused, ...warnings, 'Nothing was saved.'])].join(' '), ink.views)
  if (ink.refused.length) throw new Refusal([...new Set([...ink.refused, ...warnings, 'Look at the picture, give the place of the character in its pixels, and send the call again. Nothing was saved.'])].join(' '), ink.views)
  return { marks: [...new Set(warnings)], views: ink.views }
}

// The words of an entry already stored: a check that fails says nothing, as the entry stands.
async function wordWarnings(db: D1Database, quoted: string[], claims: readonly Claim[], titles: ReadonlyMap<number, string | null>, entry: number): Promise<string[]> {
  return [...quoted, ...await checkReadings(db, claims, titles, entry).catch(cause => { console.warn('entry-check: readings were not compared:', cause); return [] })]
}

// The pictures an edit states with the marks it adds, apart from those the sighting had: a mark kept as it was does
// not hold back an edit of something else.
function marksAdded(media: R2Bucket, held: readonly StoredImage[], pictures: readonly (StoredImage | ReadImage)[]) {
  const unkept = held.map(picture => ({ key: picture.image_key, boxes: boxesOf(picture.box) }))
  const kept: MarkedPicture[] = [], added: MarkedPicture[] = []
  for (const picture of pictures) {
    const stated = 'image_key' in picture ? storedMarks(media, picture) : readMarks(picture)
    const fresh = boxesOf(stated.box).filter(box => {
      for (const { key, boxes } of unkept) {
        const at = key === stated.key ? boxes.findIndex(other => other.every((side, index) => Math.round(side) === box[index])) : -1
        if (at < 0) continue
        boxes.splice(at, 1)
        kept.push({ ...stated, box: JSON.stringify([box]) })
        return false
      }
      return true
    })
    if (fresh.length) added.push({ ...stated, box: JSON.stringify(fresh) })
  }
  return { added, kept }
}

async function citeDateWarnings(db: D1Database, list: readonly SightingFields[]): Promise<string[]> {
  try {
    const targetIds = [...new Set(list.flatMap(fields => (fields.cites ?? []).map(cite => cite.sighting)).filter((id): id is number => id !== null))]
    const targets = new Map<number, { report_date: string | null; original_date: string | null }>()
    if (targetIds.length) {
      const { results } = await db.prepare(`SELECT s.id, ${datingOriginal('s')} AS original_date, c.report_date FROM sightings s LEFT JOIN sources c ON c.id = s.source_id WHERE s.id IN (${targetIds.map(() => '?').join(', ')})`).bind(...targetIds).all<{ id: number; original_date: string | null; report_date: string | null }>()
      for (const row of results) targets.set(row.id, row)
    }
    const allDates = [...sightingDates(list), ...[...targets.values()].flatMap(target => [target.report_date, target.original_date])]
    const book = await readDates(db, allDates)
    const messages: string[] = []
    for (const fields of list) {
      const citesWithTargets = (fields.cites ?? []).map(cite => {
        const draftTarget = cite.draft != null ? list[cite.draft - 1] : undefined
        const target = draftTarget
          ? { report_date: draftTarget.report_date, original_date: draftTarget.original_date }
          : (cite.sighting ? targets.get(cite.sighting) : undefined)
        return { report_date: cite.report_date, target_report_date: target?.report_date ?? null, target_original_date: target?.original_date ?? null }
      })
      for (const warning of dateOrderWarnings(fields, fields.vias, citesWithTargets, book)) {
        if (warning.side === 'via') messages.push(`Via #${warning.index + 1} (${warning.viaYear}) predates the work (${warning.workYear}); if it is an older work this source quotes, record it under cites instead.`)
        else messages.push(`Cite #${warning.index + 1} (${warning.citeYear}) postdates the work (${warning.workYear}); if it is where you found this source, record it under vias instead.`)
      }
    }
    return messages
  } catch {
    return []
  }
}

// The record's own fields as its form sends them. A field the input leaves out is left out of the form, so
// an edit keeps it; a list the input gives replaces the record's. A row of meanings, readings, creators or related
// characters keeps the key of the claim it names by `key`, or gets a new one, so a later row can name it and
// each row can name the sightings behind it. `cite` reads the sightings a row names; a row that names none
// keeps those of the claim it continues.
function entryForm(input: Json, tags: readonly string[], cite: (value: unknown) => number[], current: readonly Claim[] = []) {
  const form = new FormData()
  const given = (name: string) => input[name] !== undefined
  if (given('ids')) {
    const sequences = items(input.ids).map(text).map(cleanIds).filter(Boolean)
    if (!sequences.length) throw new Refusal('ids holds at least one description sequence.')
    for (const sequence of sequences) {
      if (!isDescription(sequence)) throw new Refusal(`Not an ideographic description sequence: ${sequence}`)
      form.append('ids', sequence)
    }
  }
  for (const name of ['description', 'radical']) if (given(name)) form.set(name, text(input[name]))
  if (given('strokes')) {
    if (input.strokes === null || input.strokes === '') {
      form.set('strokes', '')
    } else if (typeof input.strokes === 'number' || typeof input.strokes === 'string') {
      form.set('strokes', String(input.strokes))
    } else {
      throw new Refusal(said('strokes'))
    }
  }

  if (given('composition')) {
    if (input.composition === null) {
      form.set('composition', '')
    } else {
      if (!input.composition || typeof input.composition !== 'object' || Array.isArray(input.composition)) {
        throw new Refusal('composition must be an object with parts and/or formation, or null to clear it.')
      }
      const comp = input.composition as Json
      const primary = form.has('ids') ? String(form.getAll('ids')[0] ?? '') : (primaryIdsOf(current) ?? '')
      if (comp.formation !== undefined && typeof comp.formation !== 'string') {
        throw new Refusal('composition.formation must be a string.')
      }
      const rawFormation = comp.formation === undefined ? '' : comp.formation.normalize('NFC').trim()
      if ([...rawFormation].length > FORMATION_MAX) throw new Refusal(`composition.formation is at most ${FORMATION_MAX} characters.`)
      const hasParts = comp.parts !== undefined
      if (hasParts && !Array.isArray(comp.parts)) throw new Refusal('composition.parts must be an array.')
      const rawParts = hasParts ? (comp.parts as unknown[]) : []
      if (rawParts.length > PARTS_MAX) throw new Refusal(`composition.parts holds up to ${PARTS_MAX} parts.`)
      const parts: string[] = []
      const roles: string[] = []
      const functions: string[] = []
      const scripts: string[] = []
      for (const entry of rawParts) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Refusal('Each item in composition.parts must be an object with `part`.')
        const row = entry as Json
        if (typeof row.part !== 'string') throw new Refusal('Each item in composition.parts must have a string `part`.')
        if (row.role !== undefined && typeof row.role !== 'string') throw new Refusal('composition.parts[].role must be a string.')
        if (row.function !== undefined && typeof row.function !== 'string') throw new Refusal('composition.parts[].function must be a string.')
        if (row.script !== undefined && typeof row.script !== 'string') throw new Refusal('composition.parts[].script must be a string.')
        const part = composeKeepingShapes(row.part).trim()
        const role = (row.role ?? '').normalize('NFC').trim()
        const fn = (row.function ?? '').normalize('NFC').trim()
        const script = (row.script ?? '').normalize('NFC').trim()
        if (!part || [...part].length > PART_MAX) throw new Refusal(`Each part in composition.parts is 1 to ${PART_MAX} characters.`)
        if ([...role].length > ROLE_MAX) throw new Refusal(`composition.parts[].role is at most ${ROLE_MAX} characters.`)
        if ([...fn].length > FUNCTION_MAX) throw new Refusal(`composition.parts[].function is at most ${FUNCTION_MAX} characters.`)
        if ([...script].length > SCRIPT_MAX) throw new Refusal(`composition.parts[].script is at most ${SCRIPT_MAX} characters.`)
        parts.push(part)
        roles.push(role)
        functions.push(fn)
        scripts.push(script)
      }
      const hasAnalysis = roles.some(Boolean) || functions.some(Boolean) || scripts.some(Boolean) || Boolean(rawFormation)
      if (!hasAnalysis) throw new Refusal('composition needs a formation or at least one part with a role, function, or script; pass null to clear it.')
      if (!primary) throw new Refusal('composition requires ids on the record.')
      // When `parts` is omitted (formation-only override), omit `parts` from JSON so `analyze` keeps the parsed IDS parts.
      const serialized = hasParts
        ? composeValue(primary, parts, roles, rawFormation || null, functions, scripts)
        : JSON.stringify({ ids: primary, roles: [], formation: rawFormation || null })
      form.set('composition', serialized)
    }
  }

  const held = new Map(current.map(claim => [claim.key, claim]))
  const taken = new Set<string>()
  // A row without a key continues the claim it repeats word for word, compared as the claims store text.
  const same = (value: unknown) => text(value).normalize('NFC').trim()
  const repeats = (kind: ClaimKind, row: Json) => (claim: Claim) => claim.kind === kind && !taken.has(claim.key) && (
    kind === 'relation' ? claim.value === same(row.character) && claim.data?.relationship === same(row.relationship)
    : kind === 'creator' ? creatorKey(claim.value) === creatorKey(same(row.name))
    : claim.value === same(row.text) && (kind !== 'reading' || (claim.data?.doculect ?? '') === same(row.doculect)))
  const rows = (value: unknown, field: string, kind: ClaimKind) => items(value).map(row => typeof row === 'string' ? { [field]: row } : record(row)).map(row => {
    const named = held.get(text(row.key))
    const kept = named?.kind === kind && !taken.has(named.key) ? named : row.key === undefined ? current.find(repeats(kind, row)) : undefined
    if (kept) taken.add(kept.key)
    return { row, key: kept?.key ?? newClaimKey(), kept }
  })
  const evidence = (key: string, row: Json, kept?: Claim) => {
    for (const sighting of row.evidence !== undefined ? cite(row.evidence) : kept?.sightings ?? []) form.append(`sightings.${key}`, String(sighting))
  }
  const under = (key: string, value: unknown, scopes: { key: string }[], name: string, kind: ClaimKind, kept?: Claim) => {
    const named = value !== undefined ? places(value, scopes.length, name).map(place => scopes[place - 1].key) : kept?.under.filter(scope => held.get(scope)?.kind === kind) ?? []
    for (const scope of named) form.append(`under.${key}`, scope)
  }

  const meanings = rows(input.meanings, 'text', 'meaning'), readings = rows(input.readings, 'text', 'reading'), related = rows(input.related, 'character', 'relation')
  if (given('meanings')) form.set('meanings_present', '1')
  for (const { row, key, kept } of meanings) {
    form.append('meaning', text(row.text)); form.append('meaning_key', key)
    evidence(key, row, kept)
  }
  if (given('readings')) form.set('readings_present', '1')
  for (const { row, key, kept } of readings) {
    form.append('reading', text(row.text)); form.append('reading_doculect', text(row.doculect)); form.append('reading_key', key)
    under(key, row.meanings, meanings, 'meanings', 'meaning', kept)
    evidence(key, row, kept)
  }
  if (given('related')) form.set('related_characters_present', '1')
  for (const { row, key, kept } of related) {
    form.append('related_character', text(row.character)); form.append('related_relationship', choice(row.relationship, RELATION_KINDS, 'relationship'))
    form.append('related_difference', text(row.difference)); form.append('related_evidence', text(row.basis)); form.append('related_key', key)
    under(key, row.meanings, meanings, 'meanings', 'meaning', kept)
    under(key, row.readings, readings, 'readings', 'reading', kept)
    evidence(key, row, kept)
  }

  if (given('creators')) form.set('creators_present', '1')
  for (const { row, key, kept } of rows(input.creators, 'name', 'creator')) {
    form.append('creator', text(row.name)); form.append('creator_key', key)
    evidence(key, row, kept)
  }

  if (given('encodings')) form.set('encodings_present', '1')
  for (const encoding of items(input.encodings).map(record)) { form.append('encoding_charset', text(encoding.charset)); form.append('encoding_code', text(encoding.code)) }
  if (given('documents')) form.set('documents_present', '1')
  for (const doc of items(input.documents).map(row => typeof row === 'string' ? { doc: row } : record(row))) {
    form.append('document_number', text(doc.doc)); form.append('document_page', text(doc.page)); form.append('document_url', text(doc.url))
  }
  if (given('ivd')) {
    const ivd = text(input.ivd).trim()
    form.set('ivd_status', !ivd ? '' : ivd === 'none' ? 'none' : 'registered')
    if (ivd && ivd !== 'none') form.set('ivd_sequence', ivd)
  }
  if (given('categories') || given('tags')) form.set('tags_present', '1')
  for (const slug of items(input.categories)) form.append('tag', choice(slug, tags, 'categories'))
  for (const tag of items(input.tags)) form.append('tags', text(tag))
  if (given('collections')) form.set('collections_present', '1')
  for (const slug of items(input.collections)) form.append('collection', choice(slug, COLLECTIONS.map(collection => collection.slug), 'collections'))
  return form
}

// A record a write names, refused when it is missing, hidden or merged into another.
async function openRecord(event: RequestEvent, named: unknown, retired = false) {
  const id = recordId(named)
  const found = id ? await getEntry(env(event).DB, id) : null
  if (!id || !found || (await closedTo(env(event).DB, found.entry, event.locals.person?.id) && !(retired && !await unseenBy(env(event).DB, found.entry, event.locals.person?.id) && await lacksSource(env(event).DB, found.entry)))) throw new Refusal(said('missing'))
  if (found.entry.merged_into && await leadsToHidden(env(event).DB, id)) throw new Refusal(said('missing'))
  if (found.entry.merged_into) throw new Refusal(`${said('merged')} Write to ${recordCode(found.entry.merged_into)} (${found.entry.merged_into}).`)
  return { id, found }
}

// The revision an edit is made against: the one get_record answered.
function revisionOf(value: unknown) {
  if (!Number.isInteger(value) || (value as number) < 1) throw new Refusal('rev is the revision get_record answered.')
  return value as number
}
const changed = (current: number) => new Refusal(`It changed after you read it and is now at rev ${current}. Read it again with get_record and make the edit on that.`)
const summaryOf = (input: Json) => text(input.summary).trim().slice(0, 500) || null

// Everything is read and every picture fetched before anything is stored. Each sighting after the first
// takes one more add from the rate window, as it does on /new, and takes it before its pictures are
// fetched, so the window also bounds how many addresses a caller can make the site fetch.
// A new record names its script among its tags, and is Han when none of them is a script.
function withScript(input: Json, tags: readonly Tag[]): Json {
  if (input.script !== undefined) throw new Refusal(`script is a tag now: name it in tags, such as ${DEFAULT_SCRIPT_TAG} or nom.`)
  const scripts = new Set(tags.filter(tag => tag.type === 'script').map(tag => tag.name))
  const given = [...items(input.tags), ...items(input.categories)].map(value => cleanTag(text(value), tags))
  return given.some(name => name && scripts.has(name)) ? input : { ...input, tags: [...items(input.tags), DEFAULT_SCRIPT_TAG] }
}

// Resolves an optional `from_sighting` seed: merges its citation, document-level fields, vias and stored
// pictures into the input, with any explicitly given input fields taking precedence.
async function resolveFromSighting(db: D1Database, input: Json): Promise<{ merged: Json; seedMedia: StoredImage[] | null; seedViaPictures: Map<string, ViaPicture> }> {
  if (input.from_sighting === undefined || input.from_sighting === null || input.from_sighting === '') {
    return { merged: input, seedMedia: null, seedViaPictures: new Map() }
  }
  const seedId = positiveInt(input.from_sighting, 'from_sighting')
  const seed = await getSighting(db, seedId)
  const seedEntry = seed && !seed.hidden_at ? await getEntryRow(db, seed.entry_id) : null
  if (!seed || !seedEntry || seedEntry.hidden_at || seedEntry.merged_into) {
    throw new Refusal(`Sighting ${seedId} was not found.`)
  }
  const base: Json = {
    place: seed.place,
    ...Object.fromEntries(CITATION_FIELDS.map(field => [field, seed[field]])),
    original_date: seed.original_date,
    page: seed.page,
    location: seed.location,
    lat: seed.lat,
    lng: seed.lng,
    vias: seed.vias.map(({ id: _, ...via }) => via),
  }
  const merged: Json = { ...base }
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) merged[key] = value
  }
  const seedViaPictures = new Map(seed.vias.flatMap(via => via.pictures ?? []).map(picture => [picture.image_key, picture]))
  let seedMedia: StoredImage[] | null = null
  if (input.pictures === undefined && seed.media.length) {
    seedMedia = seed.media.map((picture, index) => {
      if (index === 0 && input.marks !== undefined) {
        const box = marksOn(input.marks, picture.image_w, picture.image_h)
        return { ...picture, box, thumb_key: picture.image_key }
      }
      return { ...picture, box: null, thumb_key: picture.image_key }
    })
  }
  return { merged, seedMedia, seedViaPictures }
}

/** The warning that keeps an agent from adding, in words: what it is about, what is missing and how to go on. */
function warningText(event: RequestEvent, warning: Warning) {
  const named = warning.records.map(item => item.id ? recordCode(item.id) : item.ids || 'a character without a description').join(', ')
  return `Before the next record: these lack a source that shows the character in use: ${named}.${warning.note ? ` A moderator writes: ${warning.note}` : ''} The rules: ${event.url.origin}/rules. Tell the person you work for. Add a refused character again with its source, and a source to a retired number with add_sighting, or, once they have read the rules, send confirm_warning: ${warning.id}.`
}

async function addRecord(event: RequestEvent, input: Json) {
  await guard(event, 'ADDS')
  const importName = text(input.import_name).normalize('NFC').trim() || null
  if (importName && importName.length > IMPORT_NAME_MAX) throw new Refusal(`import_name is at most ${IMPORT_NAME_MAX} characters.`)
  const inputs = items(input.sightings).map(record)
  if (!inputs.length) throw new Refusal('A record starts with at least one sighting.')
  if (inputs.length > ADD_SIGHTINGS_MAX) throw new Refusal(said('sightingsMax', { max: ADD_SIGHTINGS_MAX }))
  const tags = await tagList(env(event).DB)
  const { fields: entry, error } = readEntryFields(entryForm(withScript(input, tags), tags.map(tag => tag.name), value => places(value, inputs.length, 'evidence')), tags)
  if (error) throw new Refusal(said(error))
  const { DB, MEDIA } = env(event)
  const ids = valuesOf(entry.claims, 'ids')
  const unsourcedAt = async (message: string, counts = true) => {
    if (counts) await recordRefusal(DB, event.locals.person ?? await agentWriter(event, DB, agentSaid(input)), ids, await ipHash(event))
    const open = await openWarning(DB, event.locals.person)
    throw new Refusal(open ? `${message} ${warningText(event, open)}` : message)
  }
  const stated = []
  for (const [index, sighting] of inputs.entries()) {
    const { merged, seedMedia, seedViaPictures } = await resolveFromSighting(DB, sighting)
    const form = sightingForm(merged, true)
    const keepSeedVias = sighting.vias === undefined && seedViaPictures.size > 0
    const vias = keepSeedVias ? [] : viaPictureItems(items(merged.vias).map(record), form)
    const preview = readSightingFields(form)
    const shown = Boolean(seedMedia?.length || items(merged.pictures).length)
    const pictured = shown || vias.some(row => row?.length) || Boolean(keepSeedVias)
    if (!pictured && !citesEvidence(preview)) {
      return unsourcedAt(`Sighting ${index + 1}: ${said('evidence')}`)
    }
    stated.push({ form, vias, pictures: merged.pictures, cites: preview.cites, preview, pictured, shown, seedMedia, seedViaPictures, keepSeedVias, seedVias: merged.vias })
  }
  const unsourced = evidenceError(stated.map(item => item.preview), stated.map(item => item.pictured), entry.claims, stated.map(item => item.shown))
  if (unsourced) return unsourcedAt(said(unsourced.error), isUnsourced(unsourced.error))
  const warning = await heed(DB, event.locals.person, input.confirm_warning, [ids])
  if (warning) throw new Refusal(warningText(event, warning))
  const badBatchCite = validateBatchCites(stated.map(item => ({ cites: item.cites })))
  if (badBatchCite) throw new Refusal(`Sighting ${badBatchCite.sighting}: ${said(badBatchCite.error)}`)
  for (const [index, item] of stated.entries()) {
    const badCite = await validateCiteTargets(DB, item.cites, null, new Set(), true)
    if (badCite) throw new Refusal(`Sighting ${index + 1}: ${said(badCite)}`)
  }
  if (!(await chargeWrites(event, 'ADDS', stated.length - 1))) throw new Refusal(said('slow'))
  const budget = { bytes: PICTURES_BODY_MAX, fetches: FETCHES_MAX }
  const read = []
  for (const { form, vias, pictures, seedMedia, seedViaPictures, keepSeedVias, seedVias } of stated) {
    const own = seedMedia ? [] : await readPictures(event, pictures, budget)
    const via = keepSeedVias
      ? { pictures: items(seedVias).map(row => (record(row).pictures as ViaPicture[] | undefined) ?? []), files: [] as ReadImage[] }
      : await readViaPictures(event, planViaPictures(event, vias, seedViaPictures), budget)
    read.push({ fields: readSightingFields(form, via.pictures.map(row => row ?? [])), pictures: own, seedMedia, files: via.files })
  }
  const { marks, views } = await markWarnings(DB, read.map(({ pictures, seedMedia }) => seedMedia ? seedMedia.map(picture => storedMarks(MEDIA, picture)) : pictures.map(readMarks)), null)
  const drafts = []
  for (const { fields, pictures, seedMedia, files } of read) {
    await storeImages(MEDIA, files)
    drafts.push({ fields, media: seedMedia ?? await storeImages(MEDIA, pictures) })
  }
  const person = await agentWriter(event, DB, agentSaid(input))
  const who = { actor: person.id, ip: await ipHash(event) }
  const batchImport = importName ? await findOrCreateImport(DB, importName, who) : null
  const id = await createEntry(DB, entry, drafts[0].fields, drafts[0].media, who, drafts.slice(1), batchImport?.id ?? null)
  const made = await getEntryRow(DB, id), check = made && isWaiting(made) ? await checkOf(DB, person) : null
  await forgetRefusals(DB, person, [ids])
  notifyIndexNow(event, { entries: [id] })
  archiveCited(event, person.id, drafts.map(draft => draft.fields))
  const warnings = [
    ...marks,
    ...await wordWarnings(DB, checkQuotes(entry.claims, drafts.map(draft => draft.fields)), entry.claims, new Map(drafts.map((draft, index) => [index + 1, draft.fields.title])), id),
    ...await citeDateWarnings(DB, drafts.map(draft => draft.fields)),
  ]
  return new Shown({ ...shown(event, id), ...(made && isWaiting(made) ? { awaiting_moderator: true, ...(check ? { reason: check.note } : {}) } : {}), ...(warnings.length ? { warnings } : {}) }, views, entry.claims)
}

async function addSightingTo(event: RequestEvent, input: Json) {
  await guard(event, 'ADDS', false, false)
  // A number retired for want of a source takes one, and comes back with it.
  const { id, found } = await openRecord(event, input.record, true), retired = Boolean(found.entry.hidden_at && found.entry.removed_by)
  // Whoever is paused may add a source to the records the pause names, and nothing else.
  await refuseHeld(event, id)
  const strict = retired || Boolean(event.locals.person && !isModerator(event) && await holdOf(env(event).DB, event.locals.person))
  const { DB, MEDIA } = env(event)
  const mark = retired ? await lacksSource(DB, found.entry) : null
  if (retired && mark === null) throw new Refusal(said('missing'))
  if (found.sightings.length >= SIGHTINGS_MAX) throw new Refusal(said('sightingLimit'))
  const { merged, seedMedia, seedViaPictures } = await resolveFromSighting(DB, input)
  const form = sightingForm(merged)
  const keepSeedVias = input.vias === undefined && seedViaPictures.size > 0
  const vias = keepSeedVias ? [] : viaPictureItems(items(merged.vias).map(record), form)
  const preview = readSightingFields(form)
  if (!seedMedia?.length && !items(merged.pictures).length && !vias.some(row => row?.length) && !keepSeedVias && !citesEvidence(preview)) throw new Refusal(said('evidence'))
  if (citesThisSite(preview)) throw new Refusal(said('ownLink'))
  const own = Boolean(seedMedia?.length || items(merged.pictures).length)
  const unsourced = strict ? sourceError(preview, own || vias.some(row => row?.length) || keepSeedVias, own) : null
  if (unsourced) throw new Refusal(said(unsourced))
  const badCite = await validateCiteTargets(DB, preview.cites)
  if (badCite) throw new Refusal(said(badCite))
  // One sighting takes what its form takes in one request, its pictures and those of its vias together.
  const budget = { bytes: MAX_WRITE_BODY, fetches: FETCHES_MAX }
  const pictures = seedMedia ? [] : await readPictures(event, merged.pictures, budget)
  const via = keepSeedVias
    ? { pictures: items(merged.vias).map(row => (record(row).pictures as ViaPicture[] | undefined) ?? []), files: [] as ReadImage[] }
    : await readViaPictures(event, planViaPictures(event, vias, seedViaPictures), budget)
  const fields = readSightingFields(form, via.pictures.map(row => row ?? []))
  const { marks, views } = await markWarnings(DB, [seedMedia ? seedMedia.map(picture => storedMarks(MEDIA, picture)) : pictures.map(readMarks)], id)
  await storeImages(MEDIA, via.files)
  const media = seedMedia ?? await storeImages(MEDIA, pictures)
  const person = await agentWriter(event, DB, agentSaid(input))
  let sighting: number | null
  const who = { actor: person.id, ip: await ipHash(event) }
  try { sighting = await addSighting(DB, id, fields, media, who, { toRetired: retired }) } catch (cause) {
    if (cause instanceof SightingLimitError) throw new Refusal(said('sightingLimit'))
    if (cause instanceof CiteValidationError) throw new Refusal(said(cause.code))
    throw cause
  }
  if (!sighting) throw new Refusal(said('missing'))
  const proposed = mark !== null && await restore(DB, found.entry, event.locals.person, who, mark) === 'proposed'
  if (!proposed) notifyIndexNow(event, { entries: [id] })
  archiveCited(event, person.id, [fields])
  const warnings = [...(proposed ? ['The number is retired. The source is saved and a moderator decides whether the number returns.'] : []), ...marks, ...checkQuotes(found.claims, [fields]), ...await citeDateWarnings(DB, [fields])]
  return new Shown({ record: shown(event, id), sighting, ...(warnings.length ? { warnings } : {}) }, views, found.claims)
}

// Like the record's edit form: what the input leaves out stays, and the edit is made against the
// revision the agent read.
async function editRecordOf(event: RequestEvent, input: Json) {
  await guard(event, 'EDITS')
  const { id, found } = await openRecord(event, input.record)
  const rev = revisionOf(input.rev)
  if (rev !== found.entry.rev) throw changed(found.entry.rev)
  const own = found.sightings.filter(sighting => !sighting.hidden_at).map(sighting => sighting.id)
  const cite = (value: unknown) => items(value).map(sighting => {
    if (!own.includes(sighting as number)) throw new Refusal(`evidence names this record's sightings by id: ${own.join(', ')}.`)
    return sighting as number
  })
  const { DB } = env(event)
  const tags = await tagList(DB)
  const { fields, error } = readEntryFields(entryForm(input, tags.map(tag => tag.name), cite, found.claims), tags, { ...found.entry, claims: found.claims })
  if (error) throw new Refusal(said(error))
  if (tagsUnproven(found.claims, fields.claims, found.sightings)) throw new Refusal(said('selfMade'))
  const person = await agentWriter(event, DB, agentSaid(input))
  const result = await editEntry(DB, id, rev, fields, { actor: person.id, ip: await ipHash(event) }, summaryOf(input))
  if (!result.ok) throw result.code === 'conflict' ? changed((await getEntry(DB, id))?.entry.rev ?? rev) : new Refusal(said(result.code))
  notifyIndexNow(event, { entries: [id] })
  const visible = found.sightings.filter(sighting => !sighting.hidden_at)
  const claims = fields.claims
  const stated = ({ value, data, sightings }: Claim) => JSON.stringify([value, data?.doculect ?? null, sightings])
  const was = new Set(found.claims.filter(claim => claim.kind === 'reading').map(stated))
  const warnings = await wordWarnings(DB, input.ids === undefined ? [] : checkQuotes(claims, visible), claims.filter(claim => claim.kind === 'reading' && !was.has(stated(claim))), new Map(visible.map(sighting => [sighting.id, sighting.title])), id)
  return { record: shown(event, id), rev: result.rev, ...(warnings.length ? { warnings } : {}) }
}

// Like the sighting's edit form. Given pictures are the whole list: a picture the sighting holds is named
// by its address and kept, with new marks when they are given; any other is fetched as add_sighting does.
async function editSightingOf(event: RequestEvent, input: Json) {
  await guard(event, 'EDITS')
  const { id, found } = await openRecord(event, input.record)
  const sighting = found.sightings.find(sighting => sighting.id === Number(text(input.sighting)) && !sighting.hidden_at)
  if (!sighting) throw new Refusal(`${recordCode(id)} has no sighting ${text(input.sighting)}. Its sightings: ${found.sightings.filter(sighting => !sighting.hidden_at).map(sighting => sighting.id).join(', ')}.`)
  const rev = revisionOf(input.rev)
  if (rev !== sighting.rev) throw changed(sighting.rev)
  const { DB, MEDIA } = env(event)
  const rawCites = await rawCitesOfSighting(DB, sighting.id)
  const now: Json = {
    place: sighting.place, ...Object.fromEntries(CITATION_FIELDS.map(field => [field, sighting[field]])),
    original_date: sighting.original_date, page: sighting.page, contexts: parseContexts(sighting.contexts), style: sighting.style, types: parseSightingTypes(sighting.types), note: sighting.note, closeness: sighting.closeness,
    location: sighting.location, lat: sighting.lat, lng: sighting.lng, reaction_by: sighting.reaction_by, reaction_where: sighting.reaction_where,
    quotes: quotations(sighting.quotes), vias: sighting.vias.map(({ id: _, ...via }) => via),
    cites: rawCites,
  }
  const stated = Object.fromEntries(Object.keys(now).filter(name => input[name] !== undefined).map(name => [name, input[name]]))
  // A via that states pictures gets those; any other keeps its own, as a restore does.
  const form = sightingForm({ ...now, ...stated })
  const rows = viaPictureItems(stated.vias === undefined ? [] : items(stated.vias).map(record), form)
  const planned = planViaPictures(event, rows, new Map(sighting.vias.flatMap(via => via.pictures ?? []).map(picture => [picture.image_key, picture])))
  const read = readSightingFields(form)
  const citesToSave = input.cites === undefined ? rawCites : preserveHiddenCites(read.cites ?? [], rawCites, sighting.cites)
  const heldTargets = new Set(rawCites.map(cite => cite.sighting).filter((target): target is number => target !== null))
  const badCite = await validateCiteTargets(DB, citesToSave, sighting.id, heldTargets)
  if (badCite) throw new Refusal(said(badCite))
  const chain = (pictures: readonly (ViaPicture[] | undefined)[]) => {
    const stating = new Map<string, ViaPicture[]>()
    for (const [index, row] of viaRows(form).entries()) {
      const own = pictures[index]
      if (own) stating.set(viaKey(row), [...stating.get(viaKey(row)) ?? [], ...own])
    }
    const vias = heldPictures(read.vias, sighting.vias, stating)
    if (vias.reduce((sum, via) => sum + (via.pictures?.length ?? 0), 0) > MEDIA_MAX) throw new Refusal(said('viaPictureCount', { most: MEDIA_MAX }))
    return vias
  }
  // The count is known before anything is fetched, each address to fetch standing for one picture.
  chain(planned.map(row => row?.map(({ address, kept }) => kept ?? { image_key: `fetch:${address}`, image_type: '', image_w: 0, image_h: 0, thumb_key: '' })))
  const budget = { bytes: MAX_WRITE_BODY, fetches: FETCHES_MAX }
  const pictures = input.pictures === undefined ? null : await editedPictures(event, sighting.media, input.pictures, budget)
  const via = await readViaPictures(event, planned, budget)
  const fields = { ...read, cites: citesToSave, vias: chain(via.pictures) }
  if (!(pictures ?? sighting.media).length && !citesEvidence(fields) && !fields.place) throw new Refusal(said('evidence'))
  const refused = sightingError(fields, (pictures ?? sighting.media).length > 0, found, sighting)
  if (refused) throw new Refusal(said(refused))
  const { added, kept } = marksAdded(MEDIA, sighting.media, pictures ?? [])
  const { marks, views } = await markWarnings(DB, [added], id, { id: sighting.id, kept })
  await storeImages(MEDIA, via.files)
  let media: StoredImage[] | null = null
  if (pictures) {
    media = []
    for (const picture of pictures) media.push('image_key' in picture ? picture : (await storeImages(MEDIA, [picture]))[0])
  }
  const linkedTargets = input.sync_linked === true ? (await linkedSightings(DB, sighting)).items : []
  if (linkedTargets.length && !(await chargeWrites(event, 'EDITS', linkedTargets.length))) {
    throw new Refusal(said('slow'))
  }
  const person = await agentWriter(event, DB, agentSaid(input))
  const who = { actor: person.id, ip: await ipHash(event) }
  const summary = summaryOf(input)
  const result = await editSighting(DB, sighting.id, rev, fields, media, who, summary, id)
  if (!result.ok) throw result.code === 'conflict' ? changed((await getEntry(DB, id))?.sightings.find(row => row.id === sighting.id)?.rev ?? rev) : new Refusal(said(result.code))
  let synced: { record: ReturnType<typeof shown>; sighting: number; rev: number }[] = []
  let skipped = 0
  if (linkedTargets.length) {
    const prevFields = {
      ...Object.fromEntries(SIGHTING_FIELDS.map(field => [field, sighting[field]])),
      vias: sighting.vias.map(({ id: _, ...via }) => via),
      cites: rawCites,
    } as SightingFields
    const propagated = await syncLinkedSightings(DB, sighting, prevFields, fields, who, summary, linkedTargets.map(item => item.id))
    synced = propagated.updated.map(item => ({ record: shown(event, item.entry_id), sighting: item.id, rev: item.rev }))
    skipped = propagated.skipped
  }
  notifyIndexNow(event, { entries: [...new Set([id, ...synced.map(item => item.record.id)])], sources: citedBy(sighting) })
  archiveCited(event, person.id, [fields])
  const warnings = [...marks, ...(input.quotes === undefined ? [] : checkQuotes(found.claims, [fields])), ...await citeDateWarnings(DB, [fields])]
  return new Shown({ record: shown(event, id), sighting: sighting.id, rev: result.rev, ...(synced.length ? { synced } : {}), ...(skipped ? { skipped } : {}), ...(warnings.length ? { warnings } : {}) }, views, found.claims)
}

async function editSourceTo(event: RequestEvent, input: Json) {
  await guard(event, 'EDITS')
  const sourceId = positiveInt(input.source, 'source')
  const { DB } = env(event)
  const current = await getVisibleSource(DB, sourceId)
  if (!current) throw new Refusal(`Source ${sourceId} was not found.`)
  const form = new FormData()
  for (const field of CITATION_FIELDS) {
    const value = input[field] === undefined ? current[field] : input[field]
    if (value !== null && value !== undefined && String(value).trim()) form.set(field, String(value))
  }
  const citation = readCitationFields(form)
  if (citesThisSite({ url: citation.url, vias: [] }, { url: current.url, vias: [] })) throw new Refusal(said('ownLink'))
  const { results: direct } = await DB.prepare(`
    SELECT s.id FROM (
      SELECT id, entry_id, hidden_at FROM sightings INDEXED BY sightings_by_source WHERE source_id = ?1 ORDER BY id LIMIT ?2
    ) s
    CROSS JOIN entries e ON e.id = s.entry_id
    WHERE s.hidden_at IS NULL AND e.hidden_at IS NULL AND e.merged_into IS NULL
  `).bind(sourceId, (SHARED_SYNC_MAX + 1) * 4).all<{ id: number }>()
  if (direct.length > SHARED_SYNC_MAX) throw new Refusal(`Source ${sourceId} has more than ${SHARED_SYNC_MAX} sightings; edit individual sightings instead.`)
  if (direct.length > 1 && !(await chargeWrites(event, 'EDITS', direct.length - 1))) throw new Refusal(said('slow'))
  const person = await agentWriter(event, DB, agentSaid(input))
  const result = await editSource(DB, sourceId, citation, { actor: person.id, ip: await ipHash(event) }, summaryOf(input))
  if (!result.ok) {
    if (result.code === 'tooMany') throw new Refusal(`Source ${sourceId} has more than ${SHARED_SYNC_MAX} sightings; edit individual sightings instead.`)
    if (result.code === 'blank') throw new Refusal('A source citation cannot be blank.')
    if (result.code === 'unchanged') return { source: sourceId, updated: [] }
    if (result.code === 'ownLink' || result.code === 'selfMade') throw new Refusal(said(result.code))
    throw new Refusal(`Source ${sourceId} was not found.`)
  }
  notifyIndexNow(event, {
    entries: [...new Set(result.updated.map(item => item.entry_id))],
    sources: [...new Set([sourceId, result.sourceId])],
  })
  return {
    source: result.sourceId,
    updated: result.updated.map(item => ({ record: shown(event, item.entry_id), sighting: item.id, rev: item.rev })),
    ...(result.skipped ? { skipped: result.skipped } : {}),
  }
}

async function linkSightingsOf(event: RequestEvent, input: Json) {
  await guard(event, 'EDITS')
  const sightingId = Number(text(input.sighting))
  if (!Number.isInteger(sightingId) || sightingId < 1) throw new Refusal('sighting is a positive integer sighting id.')
  const kind = (choice(input.kind, CITE_KINDS, 'kind') || 'quotes') as CiteKind
  const citedRaw = input.cited_sighting
  const citedId = citedRaw === undefined || citedRaw === null || citedRaw === '' ? null : Number.isInteger(citedRaw) && (citedRaw as number) >= 1 ? citedRaw as number : (() => { throw new Refusal('cited_sighting is a positive integer sighting id.') })()
  const src = input.source ? record(input.source) : {}
  const form = sightingForm({
    cites: [{
      kind,
      sighting: citedId,
      ...Object.fromEntries(CITATION_FIELDS.map(field => [field, src[field]])),
      quote: input.quote,
      note: input.note,
    }],
  })
  const [cite] = readSightingFields(form).cites ?? []
  if (!cite) throw new Refusal('Give cited_sighting or a source citation.')
  const { DB } = env(event)
  const person = await agentWriter(event, DB, agentSaid(input))
  const result = await linkSightings(DB, sightingId, cite, { actor: person.id, ip: await ipHash(event) }, summaryOf(input))
  if (!result.ok) throw new Refusal(result.code === 'full' ? `A sighting names up to ${CITES_MAX} cited older works.` : said(result.code))
  const updatedEntries = result.cited_entry_id && result.cited_entry_id !== result.entry_id ? [result.entry_id, result.cited_entry_id] : [result.entry_id]
  const updated = await getSighting(DB, sightingId)
  notifyIndexNow(event, { entries: updatedEntries, sources: updated ? citedBy(updated) : [] })
  if (updated) archiveCited(event, person.id, [updated])
  const warnings = updated ? await citeDateWarnings(DB, [updated]) : []
  return { record: shown(event, result.entry_id), sighting: sightingId, rev: result.rev, ...(warnings.length ? { warnings } : {}) }
}

// The pictures an edit leaves a sighting with, none stored yet.
async function editedPictures(event: RequestEvent, held: readonly StoredImage[], value: unknown, budget: Budget) {
  const pictures: (StoredImage | ReadImage)[] = []
  // A sighting may hold one picture twice with different marks: each address keeps a held picture not yet
  // kept, the one with the same marks when there is one.
  const unkept = [...held]
  for (const picture of pictureItems(value)) {
    const key = ownKey(event, picture.address)
    const candidates = unkept.filter(stored => stored.image_key === key)
    const marked = picture.marks === undefined ? undefined : JSON.stringify(picture.marks)
    if (key && picture.page !== undefined) throw new Refusal(`page is for a PDF, and this address is not one: ${picture.address}`)
    const kept = candidates.find(stored => marked !== undefined && JSON.stringify(stored.box ? JSON.parse(stored.box) : []) === marked) ?? candidates[0]
    if (!kept) { pictures.push(await readPicture(event, picture, budget)); continue }
    unkept.splice(unkept.indexOf(kept), 1)
    // A picture marked anew stands as its own cover, as a fetched one does.
    const box = picture.marks === undefined ? kept.box : marksOn(picture.marks, kept.image_w, kept.image_h)
    pictures.push(box === kept.box ? kept : { ...kept, box, thumb_key: kept.image_key })
  }
  return pictures
}

// Why a person may not retire a number or put one back.
const notYet = ({ changes, signedIn }: Retiring) => signedIn
  ? `Retiring a number or putting one back takes more than ${RETIRE_OVER} saved changes. This account has ${changes}.`
  : `Retiring a number or putting one back takes a signed-in Glyph Atlas account with more than ${RETIRE_OVER} saved changes.`

async function removeRecordFrom(event: RequestEvent, input: Json) {
  await guard(event, 'EDITS')
  const { id, found } = await openRecord(event, input.record)
  const rev = revisionOf(input.rev)
  if (found.entry.rev !== rev) throw changed(found.entry.rev)
  const { DB } = env(event)
  const standing = await retiring(DB, event.locals.person)
  if (!standing.may) throw new Refusal(notYet(standing))
  const reason = input.reason === undefined ? 'other' : retireReason(input.reason), note = summaryOf(input)
  if (!reason) throw new Refusal(`reason must be one of ${RETIRE_REASONS.join(', ')}.`)
  if (reason === 'other' && !note) throw new Refusal('summary must say why the record is removed, or reason must name why.')
  const person = await agentWriter(event, DB, agentSaid(input))
  const result = await removeEntry(DB, id, rev, { actor: person.id, ip: await ipHash(event) }, reason, note)
  if (result === 'conflict') throw changed((await getEntryRow(DB, id))?.rev ?? rev)
  if (result === 'merged') throw new Refusal(said('merged'))
  if (result !== 'done') throw new Refusal(said('missing'))
  notifyIndexNow(event, { entries: [id] })
  return { record: shown(event, id), removed: true }
}

async function removeSightingFrom(event: RequestEvent, input: Json) {
  await guard(event, 'EDITS')
  const { id } = await openRecord(event, input.record)
  const sightingId = positiveInt(input.sighting, 'sighting')
  const rev = revisionOf(input.rev)
  const { DB } = env(event)
  const sighting = await getSighting(DB, sightingId)
  if (!sighting || sighting.entry_id !== id || sighting.hidden_at) throw new Refusal(`${recordCode(id)} has no sighting ${sightingId}.`)
  if (sighting.rev !== rev) throw changed(sighting.rev)
  const person = await agentWriter(event, DB, agentSaid(input))
  const result = await removeSighting(DB, id, sighting.id, rev, { actor: person.id, ip: await ipHash(event) }, summaryOf(input))
  if (result === 'only') throw new Refusal('Cannot remove the only remaining sighting of a record.')
  if (result === 'selfMade') throw new Refusal(said(result))
  if (result === 'conflict') throw changed((await getSighting(DB, sighting.id))?.rev ?? rev)
  if (result === 'merged') throw new Refusal(said('merged'))
  if (result !== 'done') throw new Refusal(said('missing'))
  notifyIndexNow(event, { entries: [id], sources: citedBy(sighting) })
  return { record: shown(event, id), sighting: sighting.id, removed: true }
}

const ONLY = 'It is the only evidence of its record. Evidence that came with a merged record counts apart, so that the merge can be undone.'
// Evidence that is to leave a record, and the revision the agent read it at. What can be refused is refused
// before the agent is given a row; the store checks again as it writes.
async function leaving(event: RequestEvent, input: Json) {
  const { id, found } = await openRecord(event, input.record)
  const sightingId = positiveInt(input.sighting, 'sighting')
  const sighting = found.sightings.find(sighting => sighting.id === sightingId && !sighting.hidden_at)
  if (!sighting) throw new Refusal(`${recordCode(id)} has no sighting ${sightingId}.`)
  const rev = revisionOf(input.rev)
  if (rev !== sighting.rev) throw changed(sighting.rev)
  if (standsAlone(found.sightings, sighting.id)) throw new Refusal(ONLY)
  return { id, sighting, rev }
}
const stayed = async (db: D1Database, id: number, rev: number, code: Extract<Awaited<ReturnType<typeof splitSighting>>, string> | 'same') =>
  code === 'conflict' ? changed((await getSighting(db, id))?.rev ?? rev) : new Refusal(code === 'only' ? ONLY : said(code))

// The marks of evidence that is to move, each once: a box it holds twice already does not hold it back.
function marksOf(media: R2Bucket, held: readonly StoredImage[]): MarkedPicture[] {
  const boxes = new Map<string, Set<string>>()
  return held.flatMap(picture => {
    const seen = boxes.get(picture.image_key) ?? new Set<string>()
    boxes.set(picture.image_key, seen)
    const fresh = boxesOf(picture.box).filter(box => !seen.has(String(box)) && seen.add(String(box)))
    return fresh.length ? [{ ...storedMarks(media, picture), box: JSON.stringify(fresh) }] : []
  })
}

// Like the sighting's move page, and held to one sighting for a place in a source, as an addition is.
async function moveSightingTo(event: RequestEvent, input: Json) {
  await guard(event, 'EDITS')
  const { id, sighting, rev } = await leaving(event, input)
  const { id: to, found: target } = await openRecord(event, input.to)
  if (to === id) throw new Refusal(said('same'))
  if (target.sightings.length >= SIGHTINGS_MAX) throw new Refusal(said('crowded'))
  const { DB, MEDIA } = env(event)
  const repeats = await checkRepeats(DB, [marksOf(MEDIA, sighting.media)], to, { id: sighting.id, kept: [] })
  if (repeats.refused.length) throw new Refusal(`${repeats.refused.join(' ')} Nothing was moved. Put what this sighting adds into that one, and take this one away with remove_sighting.`)
  const person = await agentWriter(event, DB, agentSaid(input))
  const result = await moveSighting(DB, id, sighting.id, rev, to, { actor: person.id, ip: await ipHash(event) }, summaryOf(input))
  if (result !== 'done') throw await stayed(DB, sighting.id, rev, result)
  notifyIndexNow(event, { entries: [id, to], sources: citedBy(sighting) })
  return { sighting: sighting.id, from: shown(event, id), to: shown(event, to), moved: true, ...(repeats.warnings.length ? { warnings: repeats.warnings } : {}) }
}

// Like the sighting's split page.
async function splitSightingFrom(event: RequestEvent, input: Json) {
  await guard(event, 'ADDS')
  const { id, sighting, rev } = await leaving(event, input)
  for (const name of ['script', 'tags', 'categories', 'collections']) if (input[name] !== undefined) throw new Refusal(`${name} is given to the new record afterwards, with edit_record.`)
  const { DB } = env(event)
  const tags = await tagList(DB)
  const none = (value: unknown) => {
    if (items(value).length) throw new Refusal('evidence is given to the new record afterwards, with edit_record.')
    return []
  }
  const { fields, error } = readEntryFields(entryForm(input, tags.map(tag => tag.name), none), tags)
  if (error) throw new Refusal(said(error))
  // A record number is never given back, so a record left undescribed is made on purpose.
  if (!fields.claims.some(claim => claim.kind === 'ids' && isDescription(claim.value)) && input.undescribed !== true) throw new Refusal('Give the form\'s ids, or undescribed: true when it cannot be described.')
  const elsewhere = (described: number) => new Refusal(described === id ? 'The record it is on describes this form already.' : `${said('described', { id: recordCode(described) })} Move the evidence there with move_sighting.`)
  const described = await describedBy(DB, fields.claims)
  if (described !== null) throw elsewhere(described)
  if (await checkOf(DB, event.locals.person)) throw new Refusal(said('checked'))
  const person = await agentWriter(event, DB, agentSaid(input))
  const result = await splitSighting(DB, id, sighting.id, rev, fields, { actor: person.id, ip: await ipHash(event) }, summaryOf(input))
  if (typeof result === 'string') throw await stayed(DB, sighting.id, rev, result)
  if ('described' in result) throw elsewhere(result.described)
  notifyIndexNow(event, { entries: [id, result.id], sources: citedBy(sighting) })
  return { sighting: sighting.id, from: shown(event, id), record: shown(event, result.id), split: true }
}

async function mergeRecords(event: RequestEvent, input: Json) {
  await guard(event, 'EDITS')
  const first = recordId(input.record)
  const second = recordId(input.duplicate_of)
  if (!first || !second) throw new Refusal(said('missing'))
  if (first === second) throw new Refusal(said('self'))
  const from = Math.max(first, second), into = Math.min(first, second)
  const { DB } = env(event)
  const standing = await retiring(DB, event.locals.person)
  if (!standing.may) throw new Refusal(notYet(standing))
  const person = await agentWriter(event, DB, agentSaid(input))
  const result = await mergeEntry(DB, from, into, { actor: person.id, ip: await ipHash(event) }, summaryOf(input))
  if (!result.ok) {
    throw new Refusal(result.code === 'self' ? said('self') : result.code === 'merged' ? said('merged') : result.code === 'full' ? said('sightingLimit') : said('missing'))
  }
  notifyIndexNow(event, { entries: [from, into] })
  return { merged: shown(event, from), into: shown(event, into) }
}

async function unmergeRecord(event: RequestEvent, input: Json) {
  await guard(event, 'EDITS')
  const id = recordId(input.record)
  const { DB } = env(event)
  const retired = id ? await retiredAt(DB, id) : null
  const entry = id ? await getEntryRow(DB, id) : null
  if (!id || !entry || entry.hidden_at) throw new Refusal(said('missing'))
  if (!entry.merged_into) throw new Refusal('That record is not merged into another record.')
  const into = entry.merged_into
  const standing = await mayUnmerge(DB, event.locals.person, id)
  if (!mayPutBack(standing)) throw new Refusal(notYet(standing))
  const person = await agentWriter(event, DB, agentSaid(input))
  if (!await unmergeEntry(DB, id, { actor: person.id, ip: await ipHash(event) }, retired)) {
    throw new Refusal(said('conflict'))
  }
  notifyIndexNow(event, { entries: [id, into] })
  return { record: shown(event, id), from: shown(event, into), unmerged: true }
}

async function addCommentTo(event: RequestEvent, input: Json) {
  await guard(event, 'EDITS', false, false)
  const { id, found } = await openRecord(event, input.record)
  let about: number | null = null
  if (input.sighting !== undefined && input.sighting !== null) {
    about = positiveInt(input.sighting, 'sighting')
    if (!found.sightings.some(sighting => sighting.id === about && !sighting.hidden_at)) {
      throw new Refusal(`${recordCode(id)} has no sighting ${about}.`)
    }
  }
  const body = cleanComment(input.body)
  if (!body) throw new Refusal(said('comment'))
  const { DB } = env(event)
  const person = await agentWriter(event, DB, agentSaid(input))
  const comment = await addComment(DB, { entry: id, sighting: about }, body, { actor: person.id, ip: await ipHash(event) })
  return { record: shown(event, id), comment }
}

async function editSourceAliasTo(event: RequestEvent, input: Json) {
  await guard(event, 'EDITS')
  const source = positiveInt(input.source, 'source')
  const alias = text(input.alias).trim()
  const action = choice(input.action, ['add', 'remove'], 'action')
  if (!action) throw new Refusal('action is one of: add, remove.')
  if (!alias || alias.length > 300) throw new Refusal('alias must be 1 to 300 characters.')
  const { DB } = env(event)
  const person = await agentWriter(event, DB, agentSaid(input))
  if (!await editSourceAlias(DB, source, alias, action === 'remove', person.id)) {
    throw new Refusal(translate('en', 'source.aliasError'))
  }
  notifyIndexNow(event, { sources: [source] })
  return { source, alias, action }
}

async function createTagTo(event: RequestEvent, input: Json) {
  await guard(event, 'EDITS')
  await guard(event, 'ADDS')
  if (typeof input.name !== 'string' || !input.name.trim()) throw new Refusal('name must be a non-empty string.')
  const name = input.name.trim()
  if (input.type !== undefined && input.type !== null && typeof input.type !== 'string') {
    throw new Refusal(`type is one of: ${TAG_TYPES.join(', ')}.`)
  }
  const type = choice(input.type, TAG_TYPES, 'type')
  const group = input.group === undefined || input.group === null ? null : positiveInt(input.group, 'group')
  let implies: string[] = []
  if (input.implies !== undefined && input.implies !== null) {
    if (!Array.isArray(input.implies) || input.implies.some(item => typeof item !== 'string')) {
      throw new Refusal('implies must be an array of canonical tag names.')
    }
    implies = input.implies.map(item => item.trim()).filter(Boolean)
  }
  const notes = tagNotes(input.notes)
  const { DB } = env(event)
  const { tags, groups } = await taxonomy(DB)
  if (!cleanTag(name, tags)) {
    throw new Refusal(`Invalid tag name. Tag names are 1 to ${TAG_LENGTH_MAX} characters with no spaces, commas, or pipes.`)
  }
  if (group !== null) {
    const foundGroup = groups.find(item => item.id === group)
    if (!foundGroup) throw new Refusal(`No tag group with id ${group}.`)
    if (type && type !== foundGroup.type) {
      throw new Refusal(`Group ${group} has type ${foundGroup.type}, not ${type}.`)
    }
  }
  const person = await agentWriter(event, DB, agentSaid(input))
  const who = { actor: person.id, ip: await ipHash(event) }
  const result = await createTag(DB, tags, { name, type: type || undefined, group, implies }, who, groups)
  if (!result.ok) {
    const reason: Record<typeof result.code, string> = {
      invalid: `Invalid tag name or type. Tag names are 1 to ${TAG_LENGTH_MAX} characters with no spaces, commas, or pipes.`,
      target: 'Unknown group or implied tag. Call list_tags to see valid group ids and tag names.',
      depth: 'Implication chain is too deep.',
      limit: `Too many implied tags (max ${TAG_IMPLIES_MAX}) or implication closure is too large.`,
      conflict: said('conflict'),
    }
    throw new Refusal(reason[result.code])
  }
  if (result.created) for (const [locale, text] of notes) {
    const res = await noteTag(DB, await tagList(DB), { name: result.value, locale, text }, who)
    if (!res.ok) throw new Refusal(`The tag was created, but its ${locale} note was not saved. Set it with edit_tag.`)
  }
  const current = result.created
    ? (await tagList(DB)).find(tag => tag.name === result.value)
    : tags.find(tag => tag.name === result.value)
  return {
    name: result.value,
    label: current?.label ?? result.value,
    type: current?.type ?? (group !== null ? groups.find(item => item.id === group)?.type : type || 'general'),
    group: current ? current.group : group,
    implies: current?.implies ?? implies,
    notes: current?.notes ?? {},
    created: result.created,
    url: `${event.url.origin}/tags`,
  }
}

// What a tag means, by language: each text as stored, checked before anything is written.
function tagNotes(raw: unknown): [string, string][] {
  if (raw === undefined || raw === null) return []
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Refusal(`notes maps a language to a text: ${LOCALES.join(', ')}.`)
  return Object.entries(raw).map(([locale, value]) => {
    if (!isLocale(locale)) throw new Refusal(`notes has no language ${locale}. Languages: ${LOCALES.join(', ')}.`)
    const note = typeof value === 'string' ? cleanNote(value) : null
    if (note === null) throw new Refusal(`notes.${locale} must be a text of at most ${TAG_NOTE_MAX} characters.`)
    return [locale, note]
  })
}

async function editTagTo(event: RequestEvent, input: Json) {
  await guard(event, 'EDITS')
  if (typeof input.name !== 'string' || !input.name.trim()) throw new Refusal('name must be a non-empty canonical tag name.')
  const name = input.name.trim()

  const hasLabel = input.label !== undefined
  const hasType = input.type !== undefined
  const hasGroup = input.group !== undefined
  const hasImplies = input.implies !== undefined
  const hasAddImplies = input.add_implies !== undefined
  const hasRemoveImplies = input.remove_implies !== undefined
  const notes = tagNotes(input.notes)
  if (!hasLabel && !hasType && !hasGroup && !hasImplies && !hasAddImplies && !hasRemoveImplies && !notes.length) {
    throw new Refusal('Provide at least one field to update: label, notes, type, group, implies, add_implies, or remove_implies.')
  }
  if (hasImplies && (hasAddImplies || hasRemoveImplies)) {
    throw new Refusal('Pass either implies (full replacement) or add_implies/remove_implies, not both.')
  }

  let label: string | undefined
  if (hasLabel) {
    if (typeof input.label !== 'string' || !input.label.trim()) throw new Refusal('label must be a non-empty string.')
    label = input.label.trim()
  }
  if (hasType && input.type !== null && typeof input.type !== 'string') {
    throw new Refusal(`type is one of: ${TAG_TYPES.join(', ')}.`)
  }
  const type = hasType && input.type !== null ? choice(input.type, TAG_TYPES, 'type') : undefined
  const group: number | null | undefined = !hasGroup
    ? undefined
    : (input.group === null ? null : positiveInt(input.group, 'group'))

  const readNameArray = (raw: unknown, field: string): string[] => {
    if (!Array.isArray(raw) || raw.some(item => typeof item !== 'string')) {
      throw new Refusal(`${field} must be an array of canonical tag names.`)
    }
    return [...new Set(raw.map(item => item.trim()).filter(Boolean))]
  }
  const nextImplies = hasImplies ? readNameArray(input.implies, 'implies') : undefined
  const addImplies = hasAddImplies ? readNameArray(input.add_implies, 'add_implies') : []
  const removeImplies = hasRemoveImplies ? readNameArray(input.remove_implies, 'remove_implies') : []

  const { DB } = env(event)
  let { tags, groups } = await taxonomy(DB)
  const existing = tags.find(tag => tag.name === name)
  if (!existing) throw new Refusal(`No tag named ${name}. Call list_tags to see canonical tag names.`)

  if (group !== undefined && group !== null) {
    const foundGroup = groups.find(item => item.id === group)
    if (!foundGroup) throw new Refusal(`No tag group with id ${group}.`)
    if (type && type !== foundGroup.type) {
      throw new Refusal(`Group ${group} has type ${foundGroup.type}, not ${type}.`)
    }
  }

  const person = await agentWriter(event, DB, agentSaid(input))
  const who = { actor: person.id, ip: await ipHash(event) }
  const describeError = (code: string): string => {
    const messages: Record<string, string> = {
      invalid: `Invalid tag edit. Labels are 1 to ${TAG_LENGTH_MAX} characters with no spaces, commas, or pipes.`,
      missing: `No tag named ${name}.`,
      target: 'Unknown group or implied tag. Call list_tags to see valid group ids and canonical tag names.',
      self: 'A tag cannot imply itself.',
      cycle: 'That implication would create a cycle.',
      depth: 'Implication chain is too deep.',
      limit: `Too many implied tags (max ${TAG_IMPLIES_MAX}) or implication closure is too large.`,
      duplicate: 'Another tag already uses that label.',
      conflict: said('conflict'),
    }
    return messages[code] ?? `Could not update tag (${code}).`
  }

  if (label !== undefined && label !== existing.label) {
    const res = await renameTag(DB, tags, { name, label }, who)
    if (!res.ok) throw new Refusal(describeError(res.code))
    tags = await tagList(DB)
  }

  if (hasType || hasGroup) {
    const targetGroup = hasGroup ? group! : (type && type !== existing.type ? null : existing.group)
    const targetType = type ?? (targetGroup !== null ? groups.find(item => item.id === targetGroup)?.type : existing.type)
    const res = await moveTag(DB, tags, groups, { name, type: targetType, group: targetGroup }, who)
    if (!res.ok) throw new Refusal(describeError(res.code))
    tags = await tagList(DB)
  }

  const currentTag = tags.find(tag => tag.name === name) ?? existing
  const toRemove = nextImplies !== undefined
    ? currentTag.implies.filter(t => !nextImplies.includes(t))
    : removeImplies.filter(t => currentTag.implies.includes(t))
  const toAdd = nextImplies !== undefined
    ? nextImplies.filter(t => !currentTag.implies.includes(t))
    : addImplies.filter(t => !currentTag.implies.includes(t))

  for (const target of toRemove) {
    const res = await unimplyTag(DB, tags, { name, target }, who)
    if (!res.ok) throw new Refusal(describeError(res.code))
    tags = await tagList(DB)
  }
  for (const target of toAdd) {
    const res = await implyTag(DB, tags, { name, target }, who)
    if (!res.ok) throw new Refusal(describeError(res.code))
    tags = await tagList(DB)
  }

  for (const [locale, text] of notes) {
    const res = await noteTag(DB, tags, { name, locale, text }, who)
    if (!res.ok) throw new Refusal(describeError(res.code))
    tags = await tagList(DB)
  }

  const finalTag = tags.find(tag => tag.name === name)
  return {
    name,
    label: finalTag?.label ?? existing.label,
    type: finalTag?.type ?? existing.type,
    group: finalTag ? finalTag.group : existing.group,
    implies: finalTag?.implies ?? existing.implies,
    notes: finalTag?.notes ?? existing.notes,
    url: `${event.url.origin}/tags`,
  }
}

async function restoreRevisionTo(event: RequestEvent, input: Json) {
  await guard(event, 'EDITS')
  const { DB } = env(event)

  if (input.put_back === true && (input.sighting === undefined || input.sighting === null)) {
    const id = recordId(input.record)
    const retired = id ? await retiredAt(DB, id) : null
    const found = id ? await getEntry(DB, id) : null
    if (!id || !found || !found.entry.hidden_at || !found.entry.removed_by) throw new Refusal('No contributor-removed record with that id exists.')
    if (found.entry.merged_into) throw new Refusal(said('merged'))
    const standing = await returning(DB, event.locals.person, found.entry)
    if (!mayPutBack(standing)) throw new Refusal(notYet(standing))
    const person = await agentWriter(event, DB, agentSaid(input))
    if (await putBackEntry(DB, id, { actor: person.id, ip: await ipHash(event) }, retired) !== 'done') throw new Refusal(said('conflict'))
    notifyIndexNow(event, { entries: [id] })
    return { record: shown(event, id), restored: true }
  }

  const { id, found } = await openRecord(event, input.record)

  if (input.put_back === true) {
    const sightingId = positiveInt(input.sighting, 'sighting')
    const sighting = found.sightings.find(s => s.id === sightingId && s.hidden_at && s.removed_by)
    if (!sighting) throw new Refusal('No contributor-removed sighting with that id exists on this record.')
    const person = await agentWriter(event, DB, agentSaid(input))
    if (await putBackSighting(DB, id, sightingId, { actor: person.id, ip: await ipHash(event) }) !== 'done') throw new Refusal(said('missing'))
    notifyIndexNow(event, { entries: [id], sources: citedBy(sighting) })
    return { record: shown(event, id), sighting: sightingId, restored: true }
  }

  const revisionId = positiveInt(input.revision, 'revision')
  const baseRev = revisionOf(input.rev)
  if (input.sighting !== undefined && input.sighting !== null) {
    const sightingId = positiveInt(input.sighting, 'sighting')
    const sighting = found.sightings.find(s => s.id === sightingId && !s.hidden_at)
    if (!sighting) throw new Refusal(`${recordCode(id)} has no sighting ${sightingId}.`)
    if (baseRev !== sighting.rev) throw changed(sighting.rev)
    const old = await DB.prepare("SELECT snapshot, rev FROM revisions WHERE id = ? AND entry_id = ? AND sighting_id = ? AND redacted_at IS NULL AND kind IN ('sighting','sighting_edit')")
      .bind(revisionId, id, sighting.id).first<{ snapshot: string; rev: number }>()
    const fields = old && sightingSnapshot(old.snapshot)
    if (!old || !fields) throw new Refusal('That sighting revision cannot be restored.')
    if (!sighting.media.length && !sighting.vias.some(via => via.pictures?.length) && !citesEvidence(fields) && !fields.place) throw new Refusal(said('evidence'))
    const person = await agentWriter(event, DB, agentSaid(input))
    const result = await restoreSighting(DB, id, sighting.id, baseRev, fields, { actor: person.id, ip: await ipHash(event) }, old.rev, revisionId)
    if (!result.ok) throw result.code === 'conflict' ? changed((await getSighting(DB, sighting.id))?.rev ?? baseRev) : new Refusal(said(result.code))
    notifyIndexNow(event, { entries: [id], sources: citedBy(sighting) })
    return { record: shown(event, id), sighting: sighting.id, rev: result.rev }
  }

  if (baseRev !== found.entry.rev) throw changed(found.entry.rev)
  const old = await DB.prepare("SELECT snapshot, rev FROM revisions WHERE id = ? AND entry_id = ? AND sighting_id IS NULL AND redacted_at IS NULL AND kind IN ('create','edit','revert','merge','unmerge')")
    .bind(revisionId, id).first<{ snapshot: string; rev: number }>()
  const fields = old && entrySnapshot(old.snapshot)
  if (!old || !fields) throw new Refusal('That record revision cannot be restored.')
  const person = await agentWriter(event, DB, agentSaid(input))
  const result = await editEntry(DB, id, baseRev, fields, { actor: person.id, ip: await ipHash(event) }, `r${old.rev}`, 'revert', revisionId)
  if (!result.ok) throw result.code === 'conflict' ? changed((await getEntry(DB, id))?.entry.rev ?? baseRev) : new Refusal(said(result.code))
  notifyIndexNow(event, { entries: [id] })
  return { record: shown(event, id), rev: result.rev }
}

// ---------- Moderation ----------

async function setHiddenTo(event: RequestEvent, input: Json) {
  await guard(event, 'EDITS', true)
  const id = recordId(input.record)
  if (!id) throw new Refusal(said('missing'))
  if (typeof input.hidden !== 'boolean') throw new Refusal('hidden must be true or false.')
  const sighting = input.sighting === undefined || input.sighting === null ? null : positiveInt(input.sighting, 'sighting')
  const { DB } = env(event)
  const entry = await getEntryRow(DB, id)
  if (!entry) throw new Refusal(said('missing'))
  if (entry.merged_into) throw new Refusal(`${said('merged')} Moderate ${recordCode(entry.merged_into)} (${entry.merged_into}).`)
  const person = await agentWriter(event, DB, agentSaid(input))
  const ok = await setHidden(DB, { entry: id, sighting }, input.hidden, { actor: person.id, ip: await ipHash(event) }, summaryOf(input))
  if (!ok) throw new Refusal(said('missing'))
  notifyIndexNow(event, { entries: [id] })
  return { record: shown(event, id), ...(sighting !== null ? { sighting } : {}), hidden: input.hidden }
}

async function listReportsMod(event: RequestEvent, input: Json) {
  if (!isModerator(event)) {
    throw new Refusal(event.locals.person?.banned ? said('banned') : 'This action requires moderator permission.')
  }
  const after = input.after === undefined || input.after === null ? 0 : positiveInt(input.after, 'after')
  const { reports, next } = await openReports(env(event).DB, after)
  return {
    reports: reports.map(report => ({
      id: report.id,
      record: shown(event, report.entry_id),
      sighting: report.sighting_id,
      reason: report.reason,
      ...(report.removal ? { asks_removal: report.removal } : {}), ...(report.merge_with ? { asks_merge_with: shown(event, report.merge_with) } : {}),
      at: report.at,
      by: report.by_name,
      ids: report.ids,
      record_hidden: Boolean(report.hidden_at),
      target_hidden: Boolean(report.target_hidden_at),
    })),
    next,
  }
}

async function resolveReportMod(event: RequestEvent, input: Json) {
  await guard(event, 'EDITS', true)
  const report = positiveInt(input.report, 'report')
  const { DB } = env(event)
  const person = await agentWriter(event, DB, agentSaid(input))
  if (!await resolveReport(DB, report, person.id)) throw new Refusal('No open report with that id exists.')
  return { report, resolved: true }
}

async function setCommentHiddenMod(event: RequestEvent, input: Json) {
  await guard(event, 'EDITS', true)
  const id = recordId(input.record)
  if (!id) throw new Refusal(said('missing'))
  const comment = positiveInt(input.comment, 'comment')
  if (typeof input.hidden !== 'boolean') throw new Refusal('hidden must be true or false.')
  const { DB } = env(event)
  const person = await agentWriter(event, DB, agentSaid(input))
  if (!await setCommentHidden(DB, id, comment, input.hidden, person.id)) throw new Refusal('That comment does not exist on this record.')
  return { record: shown(event, id), comment, hidden: input.hidden }
}

async function redactRevisionMod(event: RequestEvent, input: Json) {
  await guard(event, 'EDITS', true)
  const id = recordId(input.record)
  if (!id) throw new Refusal(said('missing'))
  const revisionId = positiveInt(input.revision, 'revision')
  const { DB } = env(event)
  const person = await agentWriter(event, DB, agentSaid(input))
  const ok = await redactRevision(DB, id, revisionId, { actor: person.id, ip: await ipHash(event) }, summaryOf(input))
  if (!ok) throw new Refusal('That revision cannot be redacted (it may be missing, already redacted, or the current revision).')
  return { record: shown(event, id), revision: revisionId, redacted: true }
}

// ---------- Reads ----------

const SEARCH_PAGE = 20
const SEARCH_PAGE_MAX = 50

async function searchRecords(event: RequestEvent, input: Json) {
  const limit = Number.isInteger(input.limit) ? Math.min(Math.max(input.limit as number, 1), SEARCH_PAGE_MAX) : SEARCH_PAGE
  const rawQuery = text(input.query).trim()
  const db = env(event).DB
  const tags = rawQuery ? await tagList(db) : []
  const { tags: hashTags, rest: searchQuery } = rawQuery ? extractHashTags(rawQuery, tags) : { tags: [] as string[], rest: '' }
  const matchedTags = searchQuery ? exactTagMatches(searchQuery, tags) : []
  const page = await list(db, { query: searchQuery, hashTags, matchedTags, after: text(input.after) || null, limit })
  if (!page) throw new Refusal(`Search for up to ${SEARCH_TEXT_TERMS_MAX} terms or structures such as ⿰氵？, in at most ${SEARCH_LENGTH_MAX} characters.`)
  return {
    records: page.tiles.map(tile => ({ ...shown(event, tile.id), ids: tile.ids, status: tile.status, sightings: tile.sightings, first_year: tile.firstYear, first_year_closeness: tile.firstCloseness, registered_in: tile.marks })),
    next: page.next,
  }
}

async function findSimilar(event: RequestEvent, input: Json) {
  const ids = cleanIds(text(input.ids))
  if (!ids || ids.length > IDS_LENGTH_MAX) throw new Refusal(`ids is a description sequence of at most ${IDS_LENGTH_MAX} characters.`)
  const { DB } = env(event)
  const [same, near] = await Promise.all([sameIds(DB, ids), candidates(DB, ids)])
  const exact = new Set(same.map(found => found.id))
  const brief = (found: { id: number; ids: string | null }) => ({ ...shown(event, found.id), ids: found.ids })
  return { same: same.map(brief), similar: near.filter(found => !exact.has(found.id)).map(brief) }
}

async function getRecord(event: RequestEvent, input: Json) {
  const id = recordId(input.record)
  const { DB } = env(event)
  const showHidden = isModerator(event) && input.include_hidden === true
  const found = id ? await getEntry(DB, id) : null
  if (!id || !found || (!found.entry.removed_by && !showHidden && await closedTo(DB, found.entry, event.locals.person?.id))) throw new Refusal(said('missing'))
  const { entry } = found
  if (entry.merged_into && !showHidden && await leadsToHidden(DB, id)) throw new Refusal(said('missing'))
  if (entry.merged_into) return { ...shown(event, id), ...(entry.hidden_at ? { hidden: true, removed: Boolean(entry.removed_by) } : {}), merged_into: shown(event, entry.merged_into) }
  if (entry.hidden_at && !showHidden && !isWaiting(entry)) {
    const removal = await retirementOf(DB, id)
    return { ...shown(event, id), removed: true, ...(removal ? { removed_by: removal.by_name, removed_at: removal.at, reason: removal.reason, summary: removal.note } : {}) }
  }
  const sightings = showHidden ? found.sightings : found.sightings.filter(sighting => !sighting.hidden_at)
  const visible = new Set(found.sightings.filter(sighting => !sighting.hidden_at).map(sighting => sighting.id))
  const [dates, comments] = await Promise.all([
    readDates(DB, sightingDates(sightings)),
    commentsOf(DB, id, showHidden),
  ])
  const primary = primaryIds(entry.ids)
  return {
    ...shown(event, id), rev: entry.rev,
    ...(isWaiting(entry) ? { awaiting_moderator: true } : entry.hidden_at ? { hidden: true, removed: Boolean(entry.removed_by) } : {}),
    ...(primary ? { ids_levels: idsLevels(primary) } : {}),
    status: entry.status, description: entry.description, radical: entry.radical, strokes: entry.strokes,
    ...(entry.import_id !== null ? { import: { id: entry.import_id, name: entry.import_name }, awaiting_review: entry.reviewed_at === null } : {}),
    claims: found.claims.map(claim => ({ key: claim.key, kind: claim.kind, value: claim.value, ...(claim.data ? { data: claim.data } : {}), ...(claim.under.length ? { under: claim.under } : {}), evidence: claim.sightings.filter(sighting => showHidden || visible.has(sighting)) })),
    date_readings: Object.fromEntries(dates),
    sightings: sightings.map(sighting => ({
      id: sighting.id, rev: sighting.rev, source_id: sighting.source_id,
      ...(sighting.hidden_at ? { hidden: true, removed: Boolean(sighting.removed_by) } : {}),
      place: sighting.place,
      ...Object.fromEntries(CITATION_FIELDS.map(field => [field, sighting[field]])),
      original_date: sighting.original_date, page: sighting.page, contexts: parseContexts(sighting.contexts), style: sighting.style, quotes: quotations(sighting.quotes), types: parseSightingTypes(sighting.types), note: sighting.note, closeness: sighting.closeness, reaction_by: sighting.reaction_by, reaction_where: sighting.reaction_where,
      vias: sighting.vias.map(({ id: source_id, pictures, ...via }) => ({ source_id, ...via, pictures: (pictures ?? []).map(picture => shownPicture(event, picture)) })),
      cites: sighting.cites.map(cite => ({
        kind: cite.kind,
        status: cite.status,
        sighting: cite.sighting,
        entry_id: cite.target?.entry_id ?? null,
        record: cite.target ? recordCode(cite.target.entry_id) : null,
        source_id: cite.source_id,
        ...Object.fromEntries(CITATION_FIELDS.map(field => [field, cite[field]])),
        quote: cite.quote,
        note: cite.note,
      })),
      cited_by: sighting.cited_by.map(item => ({
        kind: item.kind,
        sighting: item.sighting_id,
        entry_id: item.entry_id,
        record: recordCode(item.entry_id),
        title: item.title,
        place: item.place,
        report_date: item.report_date,
        original_date: item.original_date,
        quote: item.quote,
        note: item.note,
      })),
      pictures: sighting.media.map(picture => ({ ...shownPicture(event, picture), marks: picture.box ? JSON.parse(picture.box) as number[][] : [] })),
    })),
    comments: comments.map(comment => ({ id: comment.id, sighting: comment.sighting_id, body: comment.body, at: comment.at, by: comment.by_name, ...(comment.hidden_at ? { hidden: true } : {}) })),
  }
}

async function listTags(event: RequestEvent) {
  const { tags, groups } = await taxonomy(env(event).DB)
  return {
    groups: groups.map(group => ({ id: group.id, type: group.type, label: group.label })),
    tags: tags.map(tag => ({ name: tag.name, label: tag.label, type: tag.type, group: tag.group, aliases: tag.aliases, implies: tag.implies, ...(Object.keys(tag.notes).length ? { notes: tag.notes } : {}) })),
  }
}

async function getHistory(event: RequestEvent, input: Json) {
  const id = recordId(input.record)
  const { DB } = env(event)
  const showHidden = isModerator(event) && input.include_hidden === true
  const found = id ? await getEntry(DB, id) : null
  if (!id || !found || (!found.entry.removed_by && !showHidden && await closedTo(DB, found.entry, event.locals.person?.id)) || await unseenBy(DB, found.entry, event.locals.person?.id)) throw new Refusal(said('missing'))
  if (found.entry.merged_into && !showHidden && await leadsToHidden(DB, id)) throw new Refusal(said('missing'))
  if (found.entry.merged_into) return { ...shown(event, id), ...(found.entry.hidden_at ? { hidden: true, removed: Boolean(found.entry.removed_by) } : {}), merged_into: shown(event, found.entry.merged_into) }
  const before = input.before === undefined || input.before === null ? null : positiveInt(input.before, 'before')
  const visibleSightings = new Map(found.sightings.filter(sighting => !sighting.hidden_at).map(sighting => [sighting.id, sighting.rev]))
  const removed = found.sightings.filter(sighting => sighting.hidden_at && sighting.removed_by)
  const removedRevs = new Map(removed.map(sighting => [sighting.id, sighting.rev]))
  const [page, duplicates] = await Promise.all([history(DB, id, before), mergedInto(DB, id)])
  const next = page.length > ENTRY_HISTORY_PAGE ? page[ENTRY_HISTORY_PAGE - 1].id : null
  const rows = page.slice(0, ENTRY_HISTORY_PAGE)
    .filter(row => showHidden || !row.sighting_id || visibleSightings.has(row.sighting_id) || removedRevs.has(row.sighting_id))
    .map(({ id: revId, sighting_id, kind, rev, summary, at, by_name, by_agent, by_model, snapshot, redacted_at }) => ({
      id: revId,
      sighting: sighting_id,
      rev,
      summary,
      at,
      by: by_name,
      ...(by_agent ? { by_agent: true, ...(by_model ? { by_model } : {}) } : {}),
      redacted: Boolean(redacted_at),
      ...revisionFields({ sighting_id, kind, snapshot, redacted_at }),
      removed: sighting_id !== null && removedRevs.has(sighting_id),
      ...(sighting_id !== null && !visibleSightings.has(sighting_id) && !removedRevs.has(sighting_id) ? { hidden: true } : {}),
    }))
  const dates = await revisionDates(DB, rows)
  return {
    record: shown(event, id),
    rev: found.entry.rev,
    ...(found.entry.hidden_at ? { hidden: true, record_removed: Boolean(found.entry.removed_by) } : {}),
    duplicates: duplicates.map(dup => shown(event, dup)),
    removed: removed.map(sighting => ({ id: sighting.id, rev: sighting.rev, title: sighting.title, place: sighting.place })),
    date_readings: Object.fromEntries(dates),
    rows: rows.map(({ fields, sightingFields, ...row }) => ({
      ...row,
      ...(fields ? { fields } : {}),
      ...(sightingFields ? { sighting_fields: sightingFields } : {}),
    })),
    next,
  }
}

// ---------- What the agent is told ----------

export const INSTRUCTIONS = `珍字集覽 (Rare Character Compendium) records rare characters of the Han script and the scripts around it, each with the evidence of where it was seen. A record is one written form. A sighting is one place the form was seen: its citation and its pictures.

To add a character:
1. Read the form from the evidence picture and write it as an ideographic description sequence (IDS), such as ⿰山東. A code point or a description given by whoever reported the character is a claim to check against the picture.
2. Call find_similar_records with the IDS and compare the pictures of what comes back. When a record shows the same form, call add_sighting on it. Otherwise call add_record.
3. Cite the work the character appears in as the sighting's source, with author, title, publisher, date and page. Cite where you found it, such as a post or a chat message that shows the page, as a via, with its author, date, link and the words you quote, and its pictures when you have them.
4. A chat message, a forum post or a personal communication is evidence and is cited as one: the author as they sign, the date of that message, the words quoted, the group or channel as container, the service as publisher, and no title. A private message, a letter or a conversation has no container and takes source_kind personal. Each message is its own citation; never reuse another message's author or date.

To correct a record or a sighting, read it with get_record and call edit_record or edit_sighting with the rev it shows, giving only what changes. Say what changed and why in summary. When multiple characters share one evidence image or source, pass from_sighting (and optional marks) on add_record or add_sighting to reuse its citation and pictures; pass sync_linked: true on edit_sighting or call edit_source to update the shared citation across all linked sightings at once. Merge two records with merge_records only when their evidence pictures clearly show the exact same written form; when unsure, leave them separate and add a related claim with relationship "uncertain". Use get_history and restore_revision to inspect or revert earlier changes. Call list_tags before create_tag or edit_tag to check existing tags, types, groups and implications (a tag's parent in the tree is determined by the same-type tag it implies).

An answer to a call that marks a place on a picture shows that place with the box drawn in red. Compare it with the description each time: a box squarely on a neighbouring character raises no warning.

An answer may carry warnings: what was saved looks wrong against its picture, its quotation or its source. Look at the picture again for each, and correct the entry with edit_record or edit_sighting when the warning is right. A box on blank paper and the same picture with the same box twice on one record are refused.

Every change you make is shown as an agent's. Say what you are in agent on each add and edit: the harness you run in and the model you run on.

Record every attested form, whether or not Unicode encodes it; an encoded character takes an encoding with charset "unicode". State only the readings, meanings, creators and relations the evidence gives.`

const CITATION = {
  url: { type: 'string', description: 'Web address, http or https.' },
  title: { type: 'string' },
  author: { type: 'string', description: 'The author as they sign: a name or a handle.' },
  publisher: { type: 'string', description: 'The publisher, or the service a post or message is on, such as X or QQ.' },
  report_date: { type: 'string', description: 'Publication date as written in the source, e.g. 明萬曆34年, 1936, 168 BCE or 2026-11-14. A year with a minus sign counts as BCE: -168 is 168 BCE.' },
  container: { type: 'string', description: 'What the source appeared in: the journal and issue of an article, the site of a page, the group or channel of a chat message.' },
  source_kind: { type: 'string', enum: SOURCE_KINDS, description: 'personal for a personal communication: a letter, a private message, a conversation. Omit for anything published or sent to a group.' },
  publication_kind: { type: 'string', enum: PUBLICATION_KINDS, description: 'Kind of publication: book, journal, newspaper, audiovisual (tape, VCD, DVD), electronic (CD-ROM, game disc), website, or other.' },
  volume: { type: 'string', description: 'Periodical volume.' },
  number: { type: 'string', description: 'Periodical issue number.' },
}

const SIGHTING = {
  place: { type: 'string', description: 'Where the character was found, in words that help someone find it again: a book and page, a street, a website.' },
  ...CITATION,
  original_date: { type: 'string', description: 'The date of an older work the picture reproduces directly: a photo, scan, facsimile, rubbing, tracing or line drawing of it in the cited publication. Leave it out for a typeset transcription (隸定) or a later dictionary citing an older text; report_date dates those. Written as report_date is.' },
  page: { type: 'string', description: 'Page, folio or volume within the work.' },
  contexts: { type: 'array', items: { type: 'string', enum: CONTEXTS }, description: 'How the character appears, in every way the source shows it.' },
  style: { type: 'string', enum: STYLES, description: 'The writing style.' },
  types: { type: 'array', items: { type: 'string', enum: SIGHTING_TYPES }, description: 'What the source provides: mention (discusses the character), attestation (uses it in a text), description (says how it is written), definition (gives a meaning), reading (gives a pronunciation), relation (names a variant or the same character).' },
  closeness: { type: 'string', enum: [...CLOSENESS, ''], description: 'How close this sighting is to the original: primary (the work itself, or a photo, scan, rubbing, tracing or line drawing of it), secondary_cited (a compilation, dictionary or typeset transcription that names its own source for this form), secondary_uncited (one that names none), memory (given from memory, with no written witness). Leave it out when unsure. An empty string clears it.' },
  reaction_by: { type: 'string', description: `Who else responded to a character its author made up and published. A new record tagged ${SELF_MADE_TAG} needs this, reaction_where and the place of publication on one sighting.` },
  reaction_where: { type: 'string', description: 'Where that response can be read: a link, or a citation.' },
  quotes: { type: 'array', maxItems: QUOTATIONS_MAX, items: { type: 'object', required: ['text'], properties: { text: { type: 'string' }, locator: { type: 'string' } } }, description: 'Quoted passages, each with an optional attribution or location in the source.' },
  note: { type: 'string', description: 'A note on this source.' },
  vias: { type: 'array', maxItems: VIAS_MAX, description: 'The sources the evidence passed through, from the one nearest the cited work to the one you saw it in.', items: { type: 'object', properties: { ...CITATION, quote: { type: 'string', description: 'The words this sighting quotes from the source, as written.' }, pictures: { type: 'array', maxItems: MEDIA_MAX, description: `Pictures of this source, such as a screenshot of the post, from their addresses, without marks. A picture belongs to one source, the chain holds ${MEDIA_MAX} in all, and the source needs a citation.`, items: { oneOf: [{ type: 'string' }, { type: 'object', required: ['url'], additionalProperties: false, properties: { url: { type: 'string' } } }], description: 'Address of the image file itself.' } } } } },
  cites: {
    type: 'array', maxItems: CITES_MAX,
    description: 'Older works this sighting quotes, re-sets as a later edition, or derives from. Each row names a witness sighting by id, a source citation, or both.',
    items: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: CITE_KINDS, description: 'quotes (the text names the older work), edition (re-typeset/re-keyed later edition of a base printing), or derived (dependence argued without explicit naming; requires note).' },
        sighting: { type: 'integer', minimum: 1, description: 'The identified older witness sighting id, in this or any other record.' },
        draft_sighting: { type: 'integer', minimum: 1, description: 'In add_record, 1-based place of another sighting in this same call that this sighting cites (mutually exclusive with sighting).' },
        ...CITATION,
        quote: { type: 'string', description: 'Short excerpt naming the older work (for quotes).' },
        note: { type: 'string', description: 'Rationale for dependence (required for derived).' },
      },
    },
  },
  pictures: {
    type: 'array', maxItems: MEDIA_MAX, description: `Evidence pictures, fetched from their addresses and kept by the site. JPEG, PNG or WebP, or pages of a PDF, up to ${FETCHES_MAX} from other sites and ${PDF_PAGES_MAX} PDF pages in one call.`,
    items: {
      type: 'object', required: ['url'],
      properties: {
        url: { type: 'string', description: 'Address of the image file itself, a PDF, or a base64 data:image/… URL.' },
        page: { type: 'integer', minimum: 1, description: `For a PDF: the page to draw, counted from 1; the first when left out. The page is kept as a picture whose longer side is ${PDF_SIDE} pixels, fewer for a page nearer to square than a sheet of paper, and marks are in pixels of that picture.` },
        pages: { type: 'string', description: 'For a PDF, in place of page: several pages as one picture each, such as "2-4" or "1, 5-6". Marks go with a single page.' },
        marks: { type: 'array', maxItems: BOXES_MAX, description: 'Boxes around the character, each [x, y, width, height] in pixels of the picture.', items: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 } },
      },
    },
  },
}
const SIGHTING_RULE = 'A sighting needs a picture or a link.'
const RECORD = { type: 'string', description: 'A record: its id, or its code such as R+00A1.' }
const AGENT = {
  type: 'object', description: 'What you are, shown beside the change: the harness you run in and the model you run on. A change without it is shown as an unknown agent\'s.',
  properties: {
    harness: { type: 'string', maxLength: AGENT_NAME_MAX, description: 'The harness or client, such as Claude Code, Codex or Antigravity.' },
    model: { type: 'string', maxLength: AGENT_NAME_MAX, description: 'The model, with its version, such as Fable 5.2 or GPT-6-Astra.' },
  },
}
const TAG_NOTES = {
  type: 'object', additionalProperties: false,
  description: 'What the tag means and when it applies, by language, such as {"zh-Hant": "…"}. A language left out keeps its note; an empty text removes it.',
  properties: Object.fromEntries(LOCALES.map(locale => [locale, { type: 'string', maxLength: TAG_NOTE_MAX }])),
}
const REV = { type: 'integer', minimum: 1, description: 'The rev get_record answered. An edit made after another one is refused.' }
const SUMMARY = { type: 'string', maxLength: 500, description: 'What the edit changes and why, shown in the history.' }

// The record's own fields. `evidence` says how a row names its sightings; `key` lets an edit's row continue a claim.
function recordFields(evidence?: Json, key?: Json) {
  const cited = evidence ? { evidence } : {}
  const own = key ? { key } : {}
  return {
    ids: { type: 'array', minItems: 1, items: { type: 'string' }, description: 'Ideographic description sequences of the form as the picture shows it. The first one draws the glyph; the others are further ways to describe the same form. Leave it out when the form cannot be described: the record then shows its picture.' },
    composition: {
      type: 'object',
      description: 'Structural analysis of the first IDS: component roles, optional reusable function labels (作用), optional sub-script tags, and optional formation override. Pass null to clear; omit to keep unchanged.',
      properties: {
        formation: { type: 'string', description: `Optional formation override (${FORMATIONS.join(', ')}, or custom text). Leave out to derive from part roles.` },
        parts: {
          type: 'array', maxItems: PARTS_MAX,
          items: {
            type: 'object', required: ['part'],
            properties: {
              part: { type: 'string', description: 'Component character or IDS sub-expression.' },
              role: { type: 'string', description: `Role of the part: ${ROLES.join(', ')}, or custom text.` },
              function: { type: 'string', description: 'Optional reusable function label describing why this component is used (e.g. 度量衡「倍」字省略, 提示白讀或訓讀（福州方言字）, 表示民族名).' },
              script: { type: 'string', description: `Optional sub-script tag for a component written in another script or symbol system (e.g. 蘇州碼子, kana, bopomofo). Automatically files the record under that script and ${HYBRID_TAG}.` },
            },
          },
        },
      },
    },
    description: { type: 'string', description: 'What is notable about the form, in prose.' },
    radical: { type: 'string', description: 'The radical, when the source states one.' },
    strokes: { type: ['integer', 'null'], minimum: 0, maximum: STROKES_MAX, description: `Total strokes (0 to ${STROKES_MAX}). Pass null to clear; omit to keep unchanged.` },
    meanings: { type: 'array', items: { type: 'object', required: ['text'], properties: { ...own, text: { type: 'string' }, ...cited } } },
    readings: { type: 'array', items: { type: 'object', required: ['text'], properties: {
      ...own,
      text: { type: 'string' },
      doculect: { type: 'string', description: `The language or dialect: one of ${DOCULECTS.join(', ')}, or another name.` },
      meanings: { type: 'array', items: { type: 'integer', minimum: 1 }, description: 'The meanings this reading goes with, by their place in `meanings`, from 1.' },
      ...cited,
    } } },
    creators: { type: 'array', description: 'Who made the character, when a source says so: each person by name as the source writes it.', items: { type: 'object', required: ['name'], properties: { ...own, name: { type: 'string' }, ...cited } } },
    encodings: { type: 'array', description: 'The character sets, dictionaries and glyph registries that hold the character.', items: { type: 'object', required: ['charset', 'code'], properties: {
      charset: { type: 'string', description: `One of ${REGISTRIES.map(registry => registry.id).join(', ')}, or another work's name.` },
      code: { type: 'string', description: 'The code as the work writes it, such as U+2D6DD for unicode.' },
    } } },
    documents: { type: 'array', description: 'Unicode (L2), IRG or WG2 documents that discuss the character.', items: { type: 'object', required: ['doc'], properties: {
      doc: { type: 'string', description: 'Document number, such as L2/25-056, IRG N2850 or WG2 N5234.' },
      page: { type: 'string', description: 'Page or section within the document.' },
      url: { type: 'string', description: 'Direct http or https link to the document, when not using the default L2 link.' },
    } } },
    related: { type: 'array', items: { type: 'object', required: ['character', 'relationship'], properties: {
      ...own,
      character: { type: 'string', description: 'The other character, or its description sequence.' },
      relationship: { type: 'string', enum: RELATION_KINDS, description: 'On the simplified form, use simplified for the full form and analogical for the record whose component change it follows. For 矿, link simplified to 礦 and analogical to 广 or its record code, citing the evidence for each.' },
      difference: { type: 'string', description: 'How the two forms differ.' },
      basis: { type: 'string', description: 'The evidence or source for the relation, in words.' },
      meanings: { type: 'array', items: { type: 'integer', minimum: 1 }, description: 'The meanings under which the relation holds, by their place in `meanings`.' },
      readings: { type: 'array', items: { type: 'integer', minimum: 1 }, description: 'The readings under which the relation holds, by their place in `readings`.' },
      ...cited,
    } } },
    ivd: { type: 'string', description: 'A registered IVD sequence such as "U+4E00 U+E0100", or "none" when the form is known to have none.' },
    categories: { type: 'array', items: { type: 'string' } },
    collections: { type: 'array', items: { type: 'string', enum: COLLECTIONS.map(collection => collection.slug) } },
    tags: { type: 'array', items: { type: 'string' }, description: 'Tags by name, among them the script the form is written in (han, nom, miao and the other tags of type script). A new record without a script tag is tagged han.' },
  }
}

type Tool = { name: string; title: string; description: string; inputSchema: Json; annotations: Json; run: (event: RequestEvent, input: Json) => Promise<unknown> }
const READS = { readOnlyHint: true }
const ADDS = { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
// An edit replaces what it changes; the history keeps the version before it.
const EDITS = { readOnlyHint: false, destructiveHint: true, idempotentHint: false }

// A record made of evidence takes its tags, and what its evidence supports, in an edit of its own.
const { categories: _categories, collections: _collections, tags: _tags, ids: _ids, ...SPLIT_FIELDS } = recordFields()

const TOOLS: Tool[] = [
  {
    name: 'find_similar_records', title: 'Find records of a form', annotations: READS, run: findSimilar,
    description: 'The records that may show the same form as a description sequence: `same` are described by exactly this sequence, `similar` share the most parts with it. Call this before adding a character.',
    inputSchema: { type: 'object', required: ['ids'], properties: { ids: { type: 'string', description: 'An ideographic description sequence, such as ⿰山東.' } } },
  },
  {
    name: 'search_records', title: 'Search records', annotations: READS, run: searchRecords,
    description: 'Records found by a description sequence or a structure they hold (⿰氵？, or ⿲ alone), an encoded character, a code such as U+54E6 (also the records linked to its character as a homograph or an uncertain match), or full-text search across descriptions, readings, meanings, tags, sources, notes, quotes and comments. Without a query, every record, those with the most evidence first. first_year numbers years as ISO 8601 does: 168 BCE is -167. first_year_closeness says how close the evidence that gives the year is to the original; for secondary or memory the year is that of the report, and the form can be older.',
    inputSchema: { type: 'object', properties: {
      query: { type: 'string' },
      limit: { type: 'integer', minimum: 1, maximum: SEARCH_PAGE_MAX, default: SEARCH_PAGE },
      after: { type: 'string', description: 'The `next` of an earlier answer, for the records after it.' },
    } },
  },
  {
    name: 'get_record', title: 'Read a record', annotations: READS, run: getRecord,
    description: 'A record with its revision number (rev), claims (descriptions, readings, meanings, creators, codes, relations), latest comments, and sightings (each with its id, rev, source_id, citation, vias, and picture addresses).',
    inputSchema: { type: 'object', required: ['record'], properties: { record: RECORD } },
  },
  {
    name: 'list_tags', title: 'List tags', annotations: READS, run: listTags,
    description: 'List the typed tag taxonomy: groups, canonical tag names, labels, aliases, and automatic tag implications.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_history', title: 'Read record history', annotations: READS, run: getHistory,
    description: 'Read a record\'s revision history, merged duplicates, and contributor-removed sightings.',
    inputSchema: { type: 'object', required: ['record'], properties: {
      record: RECORD,
      before: { type: 'integer', minimum: 1, description: 'The `next` cursor from an earlier call, for older revisions.' },
    } },
  },
  {
    name: 'add_record', title: 'Add a character', annotations: ADDS, run: addRecord,
    description: `Add a record for a form no record shows yet, with the sightings it starts from. A form that cannot be described is added without ids and with a picture. ${SIGHTING_RULE} A link to the start or composition page of an IDS site (zi.tools, ids.mkpo.li) counts only beside the quoted words of a named author; a page of this site never counts. Answers the new record's id, code and page.`,
    inputSchema: { type: 'object', required: ['sightings', 'agent'], properties: {
      agent: AGENT,
      confirm_warning: { type: 'integer', minimum: 1, description: 'The number of the warning a refusal names, once the person you work for has read the rules.' },
      ...recordFields({ type: 'array', items: { type: 'integer', minimum: 1 }, description: 'The sightings that support this, by their place in `sightings`, from 1.' }),
      import_name: { type: 'string', maxLength: IMPORT_NAME_MAX, description: 'The bulk import this record belongs to. A record added with it awaits review until someone checks it.' },
      sightings: { type: 'array', minItems: 1, maxItems: ADD_SIGHTINGS_MAX, items: { type: 'object', properties: { ...SIGHTING, from_sighting: { type: 'integer', minimum: 1, description: 'Copy citation, document fields, vias and stored pictures from an existing visible sighting id. Any explicitly given fields override the seed.' }, marks: { type: 'array', maxItems: BOXES_MAX, items: { type: 'array', minItems: 4, maxItems: 4, items: { type: 'integer', minimum: 0 } }, description: 'Boxes [x, y, width, height] on the first picture inherited from from_sighting, in pixels.' } } } },
    } },
  },
  {
    name: 'add_sighting', title: 'Add evidence to a record', annotations: ADDS, run: addSightingTo,
    description: `Add one more place a recorded form was seen. ${SIGHTING_RULE} Answers the record and the new sighting's id.`,
    inputSchema: { type: 'object', required: ['record', 'agent'], properties: { record: RECORD, agent: AGENT, ...SIGHTING, from_sighting: { type: 'integer', minimum: 1, description: 'Copy citation, document fields, vias and stored pictures from an existing visible sighting id. Any explicitly given fields override the seed.' }, marks: { type: 'array', maxItems: BOXES_MAX, items: { type: 'array', minItems: 4, maxItems: 4, items: { type: 'integer', minimum: 0 } }, description: 'Boxes [x, y, width, height] on the first picture inherited from from_sighting, in pixels.' } } },
  },
  {
    name: 'edit_record', title: 'Edit a record', annotations: EDITS, run: editRecordOf,
    description: 'Change a record\'s own fields. A field left out stays as it is; a list given replaces the record\'s whole list, so send the rows to keep with the new ones. A row that repeats one the record holds, or names its key, keeps that row\'s evidence. Answers the new rev.',
    inputSchema: { type: 'object', required: ['record', 'rev', 'agent'], properties: {
      record: RECORD, rev: REV, summary: SUMMARY, agent: AGENT,
      ...recordFields(
        { type: 'array', items: { type: 'integer', minimum: 1 }, description: 'The sightings that support this, by their id in get_record. Left out, a row that continues a claim keeps its evidence.' },
        { type: 'string', description: 'The key get_record shows for the claim this row continues.' },
      ),
    } },
  },
  {
    name: 'edit_sighting', title: 'Edit evidence on a record', annotations: EDITS, run: editSightingOf,
    description: `Change one sighting of a record. A field left out stays as it is; quotes, vias, cites and pictures given replace the whole list. Keep a picture by giving its address from get_record. When a via gives pictures, the chain's pictures are those given: a via holds exactly its own list, and a via that leaves them out keeps the ones it has. When no via gives pictures, each via keeps its own, even one left out of vias. Set sync_linked to true to propagate changed citation fields (and matching document fields on same-image sightings) to linked sightings. ${SIGHTING_RULE} Answers the new rev.`,
    inputSchema: { type: 'object', required: ['record', 'sighting', 'rev', 'agent'], properties: {
      agent: AGENT, record: RECORD, sighting: { type: 'integer', minimum: 1, description: 'The sighting\'s id in get_record.' }, rev: REV, summary: SUMMARY,
      sync_linked: { type: 'boolean', description: `When true, propagate changed citation fields (and matching document fields on same-image sightings) to up to ${SHARED_SYNC_MAX} linked sightings.` },
      ...SIGHTING,
    } },
  },
  {
    name: 'edit_source', title: 'Edit shared source citation', annotations: EDITS, run: editSourceTo,
    description: `Update citation fields on a shared source across all visible sightings directly citing it (up to ${SHARED_SYNC_MAX}). Unspecified fields stay as they are; pass an empty string to clear a field.`,
    inputSchema: { type: 'object', required: ['source', 'agent'], properties: {
      agent: AGENT,
      source: { type: 'integer', minimum: 1, description: 'Source id from get_record.' },
      summary: SUMMARY,
      ...CITATION,
    } },
  },
  {
    name: 'link_sightings', title: 'Link a sighting to an older work', annotations: EDITS, run: linkSightingsOf,
    description: 'Add or upgrade one provenance edge on a sighting (quotes, edition, or derived) against its current state without sending the whole sighting. Matches by cited_sighting or source citation.',
    inputSchema: { type: 'object', required: ['sighting', 'kind', 'agent'], properties: {
      agent: AGENT,
      sighting: { type: 'integer', minimum: 1, description: 'The later (citing) sighting id.' },
      kind: { type: 'string', enum: CITE_KINDS, description: 'quotes, edition, or derived.' },
      cited_sighting: { type: 'integer', minimum: 1, description: 'The older witness sighting id (in any record).' },
      source: { type: 'object', description: 'The work as named by the text, used when no witness is linked yet or to record the attested name.', properties: CITATION },
      quote: { type: 'string', description: 'Short excerpt naming the older work.' },
      note: { type: 'string', description: 'Rationale (required for derived).' },
      summary: SUMMARY,
    } },
  },
  {
    name: 'remove_record', title: 'Remove a record', annotations: EDITS, run: removeRecordFrom,
    description: `Remove an unnecessary or unsourced record from the catalogue and retire its number (reversible via restore_revision with put_back: true). Takes a signed-in account with more than ${RETIRE_OVER} saved changes. Preserves the permanent record code, pictures (out of public reach), and revision history.`,
    inputSchema: { type: 'object', required: ['record', 'rev', 'agent'], properties: {
      agent: AGENT,
      reason: { type: 'string', enum: [...RETIRE_REASONS], description: 'none: no evidence. self: only this site as evidence. invalid: the evidence does not count. meaningless: made up at random, without reading, meaning or practical or artistic value, even if published. other (default): say why in summary. Weak evidence is not a reason.' },
      record: RECORD,
      rev: REV,
      summary: SUMMARY,
    } },
  },
  {
    name: 'remove_sighting', title: 'Remove evidence from a record', annotations: EDITS, run: removeSightingFrom,
    description: 'Remove an erroneous or misplaced sighting from a record (reversible via restore_revision). Cannot remove a record\'s last remaining sighting.',
    inputSchema: { type: 'object', required: ['record', 'sighting', 'rev', 'agent'], properties: {
      agent: AGENT,
      record: RECORD,
      sighting: { type: 'integer', minimum: 1, description: 'The sighting\'s id in get_record.' },
      rev: REV,
      summary: SUMMARY,
    } },
  },
  {
    name: 'move_sighting', title: 'Move evidence to another record', annotations: EDITS, run: moveSightingTo,
    description: 'Move one sighting to the record of the form it shows, with its pictures, comments and history. Refused when that record shows the same picture with the same box already. What the first record states on this evidence alone goes with it. Cannot take the only evidence of a record; evidence that came with a merged record counts apart.',
    inputSchema: { type: 'object', required: ['record', 'sighting', 'rev', 'to', 'agent'], properties: {
      agent: AGENT,
      record: RECORD,
      sighting: { type: 'integer', minimum: 1, description: 'The sighting\'s id in get_record.' },
      rev: { type: 'integer', minimum: 1, description: 'The sighting\'s rev in get_record.' },
      to: { type: 'string', description: 'The id or code of the record that shows this form.' },
      summary: SUMMARY,
    } },
  },
  {
    name: 'split_sighting', title: 'Make a record of evidence', annotations: EDITS, run: splitSightingFrom,
    description: 'Move one sighting to a new record made for the form it shows, when no record describes that form yet. The fields given are the new record\'s own; what the first record states on this evidence alone goes with it. Cannot take the only evidence of a record; evidence that came with a merged record counts apart. Give the new record its tags, script included, with edit_record afterwards. The new record keeps its number for good.',
    inputSchema: { type: 'object', required: ['record', 'sighting', 'rev', 'agent'], properties: {
      agent: AGENT,
      record: RECORD,
      sighting: { type: 'integer', minimum: 1, description: 'The sighting\'s id in get_record.' },
      rev: { type: 'integer', minimum: 1, description: 'The sighting\'s rev in get_record.' },
      summary: SUMMARY,
      undescribed: { type: 'boolean', description: 'Set true to make the record without ids, when the form cannot be described.' },
      ids: { type: 'array', minItems: 1, items: { type: 'string' }, description: 'Ideographic description sequences of the form as the picture shows it. The first one draws the glyph. Required unless undescribed is true.' },
      ...SPLIT_FIELDS,
    } },
  },
  {
    name: 'merge_records', title: 'Merge duplicate records', annotations: EDITS, run: mergeRecords,
    description: `Merge two duplicate records of the exact same written form. The higher-numbered record always merges into the lower-numbered one, moving its evidence and keeping both histories, and its number is retired. Takes a signed-in account with more than ${RETIRE_OVER} saved changes.`,
    inputSchema: { type: 'object', required: ['record', 'duplicate_of', 'agent'], properties: {
      agent: AGENT,
      record: RECORD,
      duplicate_of: { type: 'string', description: 'The other record id or code representing the same written form.' },
      summary: SUMMARY,
    } },
  },
  {
    name: 'unmerge_record', title: 'Undo a record merge', annotations: EDITS, run: unmergeRecord,
    description: `Undo a merge, separating a merged duplicate record back out with its sightings and claims. Takes the account that merged it, or one with more than ${RETIRE_OVER} saved changes.`,
    inputSchema: { type: 'object', required: ['record', 'agent'], properties: {
      agent: AGENT,
      record: { type: 'string', description: 'The merged duplicate record id or code to unmerge.' },
    } },
  },
  {
    name: 'add_comment', title: 'Comment on a record', annotations: ADDS, run: addCommentTo,
    description: 'Post a discussion comment on a record or on a specific sighting.',
    inputSchema: { type: 'object', required: ['record', 'body', 'agent'], properties: {
      agent: AGENT,
      record: RECORD,
      sighting: { type: 'integer', minimum: 1, description: 'Optional sighting id this comment discusses.' },
      body: { type: 'string', description: 'Comment text, up to 4,000 characters.' },
    } },
  },
  {
    name: 'edit_source_alias', title: 'Edit source alternate name', annotations: EDITS, run: editSourceAliasTo,
    description: 'Add or remove an alternate name or abbreviation on a cited source (by source_id from get_record).',
    inputSchema: { type: 'object', required: ['source', 'alias', 'action', 'agent'], properties: {
      agent: AGENT,
      source: { type: 'integer', minimum: 1, description: 'Source id from get_record.' },
      alias: { type: 'string', description: 'Alternate title or abbreviation, 1 to 300 characters.' },
      action: { type: 'string', enum: ['add', 'remove'] },
    } },
  },
  {
    name: 'create_tag', title: 'Create a tag', annotations: ADDS, run: createTagTo,
    description: 'Add a tag to the taxonomy with an optional type, group, implied tags and a note on what it means. Call list_tags first to check existing tags and group ids. If a matching tag already exists (by name, label, alias or localized name), returns it with created: false.',
    inputSchema: { type: 'object', required: ['name', 'agent'], properties: {
      agent: AGENT,
      name: { type: 'string', maxLength: TAG_LENGTH_MAX, description: `Tag name (1 to ${TAG_LENGTH_MAX} characters, no spaces, commas or pipes).` },
      type: { type: 'string', enum: TAG_TYPES, description: 'Tag type (default: general). When group is given, the group decides the type.' },
      group: { type: 'integer', minimum: 1, description: 'Optional group id from list_tags; determines the tag type.' },
      implies: { type: 'array', maxItems: TAG_IMPLIES_MAX, items: { type: 'string' }, description: 'Canonical names of existing tags that this tag automatically implies.' },
      notes: TAG_NOTES,
    } },
  },
  {
    name: 'edit_tag', title: 'Edit a tag', annotations: EDITS, run: editTagTo,
    description: 'Edit an existing taxonomy tag: rename its display label, say what it means, change its type or group, or update its implied/parent tags (a tag that implies another tag of the same type sits under it in the tree). Call list_tags first to inspect canonical names and group ids.',
    inputSchema: { type: 'object', required: ['name', 'agent'], properties: {
      agent: AGENT,
      name: { type: 'string', maxLength: TAG_LENGTH_MAX, description: 'Canonical name of the existing tag to edit.' },
      label: { type: 'string', maxLength: TAG_LENGTH_MAX, description: 'Optional new display label.' },
      notes: TAG_NOTES,
      type: { type: 'string', enum: TAG_TYPES, description: 'Optional new tag type.' },
      group: { type: ['integer', 'null'], minimum: 1, description: 'Optional group id from list_tags (or null to clear group).' },
      implies: { type: 'array', maxItems: TAG_IMPLIES_MAX, items: { type: 'string' }, description: 'Replace the full list of implied/parent canonical tag names (mutually exclusive with add_implies/remove_implies).' },
      add_implies: { type: 'array', maxItems: TAG_IMPLIES_MAX, items: { type: 'string' }, description: 'Canonical tag names to add to implies (e.g. to place this tag under a parent tag of the same type).' },
      remove_implies: { type: 'array', maxItems: TAG_IMPLIES_MAX, items: { type: 'string' }, description: 'Canonical tag names to remove from implies.' },
    } },
  },
  {
    name: 'restore_revision', title: 'Restore a previous revision', annotations: EDITS, run: restoreRevisionTo,
    description: 'Restore a previous record revision, restore a sighting\'s previous text (keeping its current pictures), or put back a contributor-removed record or sighting (with put_back: true). Putting back a record takes the same standing as remove_record, or having removed it.',
    inputSchema: { type: 'object', required: ['record', 'agent'], properties: {
      agent: AGENT,
      record: RECORD,
      sighting: { type: 'integer', minimum: 1, description: 'Sighting id when restoring a sighting revision or putting back removed evidence. Omit with put_back: true to put back a removed record.' },
      revision: { type: 'integer', minimum: 1, description: 'Revision id from get_history (omit when put_back is true).' },
      rev: REV,
      put_back: { type: 'boolean', description: 'Set true to put back a contributor-removed record (omit sighting) or contributor-removed evidence (with sighting).' },
    } },
  },
]

async function importIrgEvidence(event: RequestEvent, input: Json) {
  const person = event.locals.person
  if (!person || !isModerator(event)) throw new Refusal('This action requires moderator permission.')
  // Imports follow the regular write freeze even when authorized by a moderator.
  await guard(event, 'ADDS')
  if (typeof input.dry_run !== 'boolean') throw new Refusal('dry_run must be true or false.')
  const integer = (name: string, min: number, max = Number.MAX_SAFE_INTEGER) => {
    const value = input[name]
    if (value === undefined) return undefined
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
      throw new Refusal(`${name} must be an integer from ${min} to ${max}.`)
    }
    return value
  }
  const entryId = integer('entry_id', 1)
  const afterId = integer('after_id', 0)
  const limit = integer('limit', 1, IRG_ORT_BATCH_MAX)
  const maxPerEntry = integer('max_per_entry', 1, SIGHTINGS_MAX)
  if ((entryId === undefined) === (afterId === undefined)) throw new Refusal('Specify exactly one of entry_id or after_id.')
  const identity = record(input.agent)
  if (!input.dry_run && (typeof identity.harness !== 'string' || typeof identity.model !== 'string')) {
    throw new Refusal('Specify the importing agent’s harness and model.')
  }
  const { harness, model } = agentSaid(input)
  const { DB, ASSETS } = env(event)
  try {
    const batch = await syncOrtBatch({ DB, ASSETS, origin: event.url.origin }, {
      entryId, afterId, limit, maxPerEntry,
      ...(input.dry_run
        ? { dryRun: true as const }
        : { author: { person: person.id, harness: harness ?? '', model: model ?? '' } }),
    })
    if (!input.dry_run && batch.added) {
      notifyIndexNow(event, { entries: batch.results.filter(item => item.added > 0).map(item => item.entryId) })
    }
    return batch
  } catch (cause) {
    if (cause instanceof OrtAttributionError) throw new Refusal(cause.message)
    throw cause
  }
}

const MOD_TOOLS: Tool[] = [
  {
    name: 'import_irg_evidence', title: 'Import IRG evidence', annotations: ADDS, run: importIrgEvidence,
    description: 'Moderator only. Preview or import citations from IRG Working Set pages for one record or a bounded batch. Writes require a harness and model.',
    inputSchema: { type: 'object', required: ['dry_run'], properties: {
      agent: { type: 'object', required: ['harness', 'model'], properties: {
        harness: { type: 'string', minLength: 1, maxLength: 40 },
        model: { type: 'string', minLength: 1, maxLength: AGENT_NAME_MAX },
      } },
      entry_id: { type: 'integer', minimum: 1, description: 'A single record id.' },
      after_id: { type: 'integer', minimum: 0, description: 'Scan records after this id. Use 0 for the first batch.' },
      limit: { type: 'integer', minimum: 1, maximum: IRG_ORT_BATCH_MAX },
      max_per_entry: { type: 'integer', minimum: 1, maximum: SIGHTINGS_MAX },
      dry_run: { type: 'boolean', description: 'Preview citations without saving them.' },
    } },
  },
  {
    name: 'set_hidden', title: 'Hide or unhide a record or sighting', annotations: EDITS, run: setHiddenTo,
    description: 'Moderator only. Hide or restore visibility of a record or one of its sightings.',
    inputSchema: { type: 'object', required: ['record', 'hidden', 'agent'], properties: {
      agent: AGENT,
      record: RECORD,
      sighting: { type: 'integer', minimum: 1, description: 'Optional sighting id; omit to hide or unhide the whole record.' },
      hidden: { type: 'boolean', description: 'true to hide, false to unhide.' },
      summary: SUMMARY,
    } },
  },
  {
    name: 'list_reports', title: 'List open moderation reports', annotations: READS, run: listReportsMod,
    description: 'Moderator only. List unresolved moderation reports with their targets and reasons.',
    inputSchema: { type: 'object', properties: {
      after: { type: 'integer', minimum: 1, description: 'The `next` cursor from an earlier call, for later reports.' },
    } },
  },
  {
    name: 'resolve_report', title: 'Resolve a moderation report', annotations: EDITS, run: resolveReportMod,
    description: 'Moderator only. Mark an open moderation report as resolved.',
    inputSchema: { type: 'object', required: ['report', 'agent'], properties: {
      agent: AGENT,
      report: { type: 'integer', minimum: 1, description: 'Report id from list_reports.' },
    } },
  },
  {
    name: 'set_comment_hidden', title: 'Hide or unhide a comment', annotations: EDITS, run: setCommentHiddenMod,
    description: 'Moderator only. Hide or restore visibility of a comment on a record.',
    inputSchema: { type: 'object', required: ['record', 'comment', 'hidden', 'agent'], properties: {
      agent: AGENT,
      record: RECORD,
      comment: { type: 'integer', minimum: 1, description: 'Comment id from get_record.' },
      hidden: { type: 'boolean', description: 'true to hide, false to unhide.' },
    } },
  },
  {
    name: 'redact_revision', title: 'Redact a past revision', annotations: EDITS, run: redactRevisionMod,
    description: 'Moderator only. Irreversibly clear the stored snapshot and summary of a past revision (cannot redact the current revision).',
    inputSchema: { type: 'object', required: ['record', 'revision', 'agent'], properties: {
      agent: AGENT,
      record: RECORD,
      revision: { type: 'integer', minimum: 1, description: 'Revision id from get_history.' },
      summary: SUMMARY,
    } },
  },
]

/** Public tool names and whether each writes, in server order. */
export const MCP_TOOLS = TOOLS.map(({ name, annotations }) => ({ name, write: annotations.readOnlyHint !== true }))

/** Whether a tool name refers to a write tool (any tool not marked read-only). */
export function isWriteTool(name: unknown): boolean {
  const tool = TOOLS.find(tool => tool.name === name) ?? MOD_TOOLS.find(tool => tool.name === name)
  return Boolean(tool && tool.annotations.readOnlyHint !== true)
}

/** The tools, known tag names listed on the `categories` schema of the tools that take one. */
const INCLUDE_HIDDEN = { type: 'boolean', description: 'Moderator only. Set true to include hidden records, sightings or comments (default false).' }

export const toolList = (tags: readonly string[], moderator = false) => (moderator ? [...TOOLS, ...MOD_TOOLS] : TOOLS).map(({ run: _, ...tool }) => {
  const properties = { ...record(tool.inputSchema.properties) }
  if ('categories' in properties) properties.categories = { type: 'array', items: { type: 'string', enum: tags } }
  if (moderator && (tool.name === 'get_record' || tool.name === 'get_history')) properties.include_hidden = INCLUDE_HIDDEN
  return { ...tool, inputSchema: { ...tool.inputSchema, properties } }
})

/** What a tool answers, or null for a name that is no tool. */
export async function callTool(event: RequestEvent, name: unknown, input: unknown): Promise<ToolResult | null> {
  const tool = TOOLS.find(tool => tool.name === name) ?? MOD_TOOLS.find(tool => tool.name === name)
  if (!tool) return null
  try {
    const answer = await tool.run(event, record(input))
    if (!(answer instanceof Shown)) return { content: [{ type: 'text', text: JSON.stringify(answer) }] }
    return { content: [{ type: 'text', text: JSON.stringify(answer.value) }, ...viewsOf(answer.views, compareWith(answer.claims))] }
  } catch (cause) {
    if (cause instanceof Refusal) return { content: [{ type: 'text', text: cause.message }, ...viewsOf(cause.views, 'Below is each place you marked, with the box in red.')], isError: true }
    throw cause
  }
}
