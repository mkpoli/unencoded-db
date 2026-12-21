import { json } from '@sveltejs/kit'
import { cleanIds, encodedCharacter } from '$lib/ids'
import { bearings, encodedAs, sameIds } from '$lib/server/entries'
import { env } from '$lib/server/guard'
import type { RequestHandler } from './$types'

// Any site may ask whether a description already has records here, or, with `code`, a Unicode code.
const OPEN = { headers: { 'access-control-allow-origin': '*' } }

export const GET: RequestHandler = async (event) => {
  const code = event.url.searchParams.get('code')
  if (code !== null) {
    const char = /^U\+[0-9A-F]{4,6}$/.test(code) ? encodedCharacter(code) : ''
    return char ? json(await encodedAs(env(event).DB, char), OPEN) : json([], { status: 400, ...OPEN })
  }
  const raw = event.url.searchParams.get('ids') ?? ''
  if (raw.length > 200) return json([], { status: 400, ...OPEN })
  const ids = cleanIds(raw)
  if ([...ids].length < 2) return json([], OPEN)
  // Each record says what it is encoded as and the encoded characters it is related to, so a search elsewhere
  // can file a variant under the character it is a variant of.
  const db = env(event).DB, records = await sameIds(db, ids), bearing = await bearings(db, records.map(record => record.id))
  return json(records.map(record => ({ ...record, ...bearing.get(record.id) })), OPEN)
}
