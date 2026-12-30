import { error } from '@sveltejs/kit'
import { env } from '$lib/server/guard'
import { TYPE_OF_EXTENSION } from '$lib/server/image'
import { addedPicture } from '$lib/server/restore'
import type { RequestHandler } from './$types'

// A picture of a source added to a retired number, which nobody but a moderator sees until the number is back.
export const GET: RequestHandler = async event => {
  const { key } = event.params, person = event.locals.person
  if (!person?.moderator || person.banned || !/^[a-f0-9]{64}\.(jpg|png|webp)$/.test(key)) error(404)
  const { DB, MEDIA } = env(event)
  const object = await addedPicture(DB, key) ? await MEDIA.get(key) : null
  if (!object) error(404)
  return new Response(object.body, { headers: { 'content-type': TYPE_OF_EXTENSION[key.slice(key.lastIndexOf('.') + 1)], 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } })
}
