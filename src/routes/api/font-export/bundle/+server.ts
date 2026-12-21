import { FONT_BUNDLE_FILENAME, FONT_BUNDLE_KEY } from '$lib/font-preview'
import { env } from '$lib/server/guard'
import type { RequestHandler } from './$types'

const NOT_FOUND = () => new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } })

function bundleHeaders(object: Pick<R2Object, 'size' | 'httpEtag'>) {
  return {
    'content-type': 'application/zip',
    'content-disposition': `attachment; filename="${FONT_BUNDLE_FILENAME}"`,
    'content-length': String(object.size),
    etag: object.httpEtag,
    'cache-control': 'public, max-age=300',
    'x-content-type-options': 'nosniff',
  }
}

function matchesEtag(header: string | null, etag: string) {
  if (!header) return false
  const clean = (value: string) => value.trim().replace(/^W\//, '')
  const target = clean(etag)
  return header.split(',').some(part => part.trim() === '*' || clean(part) === target)
}

export const HEAD: RequestHandler = async event => {
  const object = await env(event).MEDIA?.head?.(FONT_BUNDLE_KEY)
  if (!object) return NOT_FOUND()
  return new Response(null, { headers: bundleHeaders(object) })
}

export const GET: RequestHandler = async event => {
  const media = env(event).MEDIA
  if (!media?.get) return NOT_FOUND()
  const ifNoneMatch = event.request.headers.get('if-none-match')
  if (ifNoneMatch && media.head) {
    const head = await media.head(FONT_BUNDLE_KEY)
    if (!head) return NOT_FOUND()
    if (matchesEtag(ifNoneMatch, head.httpEtag)) {
      return new Response(null, { status: 304, headers: { etag: head.httpEtag, 'cache-control': 'public, max-age=300' } })
    }
  }
  const object = await media.get(FONT_BUNDLE_KEY)
  if (!object) return NOT_FOUND()
  if (matchesEtag(ifNoneMatch, object.httpEtag)) {
    return new Response(null, { status: 304, headers: { etag: object.httpEtag, 'cache-control': 'public, max-age=300' } })
  }
  return new Response(object.body, { headers: bundleHeaders(object) })
}
