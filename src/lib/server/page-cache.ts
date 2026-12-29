import type { RequestEvent } from '@sveltejs/kit'
import { BROWSE_PREFS_COOKIE } from '$lib/browse-prefs'
import { isLocale } from '$lib/i18n'
import { sessionName } from '$lib/server/people'

const EDGE_CACHE_CONTROL = 'public, max-age=300'
// Private, because the SvelteKit adapter keeps a public answer by its address alone and serves it before the hooks read a cookie.
const CLIENT_CACHE_CONTROL = 'private, max-age=30, stale-while-revalidate=60'

// Localized pages that hold account-specific state, forms, or live-only views must never be shared in edge cache.
const PRIVATE_SUBPATH = /^\/(me|new|batch|moderate|notifications|favourites|fonts)(?:\/|$)|\/(edit|new|move|split|links|remove|duplicate|card\.png)$|\/sighting(?:\/|$)/

export type PageCache = {
  match(request: Request): Promise<Response | undefined>
  put(request: Request, response: Response): Promise<void>
}

export const defaultPageCache = (): PageCache | null =>
  (globalThis as unknown as { caches?: { default?: PageCache } }).caches?.default ?? null

/**
 * Returns the edge-cache key for an anonymous, read-only localized page request, or `null` when
 * the request must bypass the shared page cache.
 */
export function pageCacheKey(event: Pick<RequestEvent, 'request' | 'url' | 'cookies' | 'locals' | 'isDataRequest'>): Request | null {
  if (event.request.method !== 'GET') return null
  // SvelteKit takes `/__data.json` and `x-sveltekit-invalidated` off `event.url`, so a data request would share the key of its page and be answered with HTML.
  if (event.isDataRequest) return null
  if (event.request.headers.has('authorization')) return null
  const first = event.url.pathname.split('/')[1]
  if (!isLocale(first)) return null
  const subpath = event.url.pathname.slice(first.length + 1) || '/'
  if (PRIVATE_SUBPATH.test(subpath)) return null
  if (event.cookies.get(sessionName(event))) return null
  if (event.cookies.get(BROWSE_PREFS_COOKIE)) return null
  // Unseeded random listings redirect to a fresh seed; never cache an unseeded random URL.
  if (event.url.searchParams.get('sort') === 'random' && !event.url.searchParams.has('seed')) return null
  const key = new URL(`/__page-cache${event.url.pathname}`, event.url.origin)
  const params = new URLSearchParams(event.url.searchParams)
  params.set('_theme', event.locals.theme)
  params.set('_glyph', event.locals.glyphStyle)
  params.set('_tile', String(event.locals.tileSize))
  params.set('_view', event.locals.listView)
  params.sort()
  key.search = params.toString()
  return new Request(key.href, { method: 'GET' })
}

export function isCacheablePageResponse(response: Response) {
  if (response.status !== 200) return false
  if (response.headers.has('set-cookie')) return false
  if (response.headers.has('cache-control')) return false
  return response.headers.get('x-sveltekit-page') === 'true'
}

function withClientHeaders(response: Response, hit: boolean) {
  const out = new Response(response.body, response)
  out.headers.set('cache-control', CLIENT_CACHE_CONTROL)
  out.headers.set('vary', 'Cookie')
  out.headers.set('x-page-cache', hit ? 'HIT' : 'MISS')
  return out
}

function forEdgeStore(response: Response) {
  const stored = new Response(response.body, response)
  stored.headers.set('cache-control', EDGE_CACHE_CONTROL)
  stored.headers.delete('vary')
  stored.headers.delete('x-page-cache')
  return stored
}

export async function matchCachedPage(key: Request, cache: PageCache | null = defaultPageCache()): Promise<Response | null> {
  if (!cache) return null
  const cached = await cache.match(key).catch(() => undefined)
  return cached ? withClientHeaders(cached, true) : null
}

export function storeCachedPage(
  key: Request,
  response: Response,
  waitUntil?: (work: Promise<unknown>) => void,
  cache: PageCache | null = defaultPageCache(),
): Response {
  const clientResponse = withClientHeaders(response, false)
  if (!cache) return clientResponse
  const edgeCopy = forEdgeStore(clientResponse.clone())
  const writing = cache.put(key, edgeCopy).catch(() => {})
  if (waitUntil) waitUntil(writing)
  return clientResponse
}
