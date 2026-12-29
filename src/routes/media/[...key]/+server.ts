import { mediaVisible } from '$lib/server/entries'
import { env } from '$lib/server/guard'
import { TYPE_OF_EXTENSION } from '$lib/server/image'
import { personOf, sessionName } from '$lib/server/people'
import { mayReadPicture } from '$lib/server/waiting'
import type { RequestHandler } from './$types'

const NOT_FOUND = () => new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } })
const MEDIA_CACHE_CONTROL = 'public, max-age=3600, stale-while-revalidate=86400'

function matchesEtag(header: string | null, etag: string) {
  if (!header) return false
  const clean = (value: string) => value.trim().replace(/^W\//, '')
  const target = clean(etag)
  return header.split(',').some(part => part.trim() === '*' || clean(part) === target)
}

export const GET: RequestHandler = async (event) => {
  const match = /^v2\/([a-f0-9]{64}\.(?:jpg|png|webp))$/.exec(event.params.key)
  if (!match) return NOT_FOUND()
  const key = match[1]
  const bindings = env(event)
  if (!await mediaVisible(bindings.DB, key)) {
    // A picture of a record that waits for a moderator: for its contributor and the moderators only, and kept nowhere.
    const token = event.cookies?.get(sessionName(event))
    const person = token ? await personOf(bindings.DB, token) : null
    const object = person && await mayReadPicture(bindings.DB, key, person.id) ? await bindings.MEDIA.get(key) : null
    return object ? new Response(object.body, { headers: { 'content-type': TYPE_OF_EXTENSION[key.slice(key.lastIndexOf('.') + 1)], 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } }) : NOT_FOUND()
  }
  const ifNoneMatch = event.request?.headers?.get('if-none-match') ?? null
  if (ifNoneMatch && bindings.MEDIA.head) {
    const head = await bindings.MEDIA.head(key)
    if (!head) return NOT_FOUND()
    if (matchesEtag(ifNoneMatch, head.httpEtag)) {
      return new Response(null, { status: 304, headers: { etag: head.httpEtag, 'cache-control': MEDIA_CACHE_CONTROL } })
    }
  }
  const object = await bindings.MEDIA.get(key)
  if (!object) return NOT_FOUND()
  if (matchesEtag(ifNoneMatch, object.httpEtag)) {
    return new Response(null, { status: 304, headers: { etag: object.httpEtag, 'cache-control': MEDIA_CACHE_CONTROL } })
  }
  const type = TYPE_OF_EXTENSION[key.slice(key.lastIndexOf('.') + 1)]
  return new Response(object.body, { headers: { 'content-type': type, 'cache-control': MEDIA_CACHE_CONTROL, etag: object.httpEtag, 'x-content-type-options': 'nosniff' } })
}
