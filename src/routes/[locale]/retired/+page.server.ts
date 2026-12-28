import { error } from '@sveltejs/kit'
import { RETIRED_KINDS, retireReason } from '$lib/retire'
import { tileGlyphs } from '$lib/server/glyphs'
import { env } from '$lib/server/guard'
import { PERSON_ID } from '$lib/server/people'
import { retiredPage } from '$lib/server/retire'
import { positiveId } from '../../_submission.server'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async event => {
  const asked = event.url.searchParams
  const query = (asked.get('q') ?? '').normalize('NFC').trim().slice(0, 100)
  const by = asked.get('by') ?? ''
  const kind = RETIRED_KINDS.find(name => name === asked.get('kind')) ?? null
  const reason = retireReason(asked.get('reason'))
  const before = asked.get('before')
  if ((before !== null && !positiveId(before)) || (by && !PERSON_ID.test(by)) || (asked.has('kind') && !kind) || (asked.has('reason') && !reason)) error(404)
  const page = await retiredPage(env(event).DB, { query, by, kind, reason, before: before ? positiveId(before) : null })
  const glyphs = await tileGlyphs(event.platform, event.url.origin, page.records, event.locals.glyphStyle)
  return { ...page, query, by, kind, reason, glyphs }
}
