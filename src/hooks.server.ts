import { canonicalRecordSubpath } from '$lib/code'
import { GLYPH_STYLE_COOKIE, glyphStyleOf } from '$lib/composer'
import { LIST_VIEW_COOKIE, listViewOf } from '$lib/list-view'
import { isHttpError, redirect, type Handle, type RequestEvent } from '@sveltejs/kit'
import { isLocale, LOCALE_COOKIE, negotiate } from '$lib/i18n'
import { agentToken, loopback, personOf, sessionName } from '$lib/server/people'
import { bearerOf, tokenPerson } from '$lib/server/agents'
import { limitWriteBody, MAX_AGENT_BODY, MAX_PICTURES_BODY } from '$lib/server/body-limit'
import { guardWrite, moderationAction, writeLimitFor } from '$lib/server/guard'
import { BUSY_SECONDS, busyPage, busyReply, isBusy, patientReads, retryBusy } from '$lib/server/busy'
import { limited } from '$lib/server/request-limit'
import { isCacheablePageResponse, matchCachedPage, pageCacheKey, storeCachedPage } from '$lib/server/page-cache'
import { TILE_SIZE_COOKIE, tileSizeOf } from '$lib/tile-size'

const UNPREFIXED = /^\/(media|api|auth|mcp|oauth\/(register|token|revoke)$|\.well-known\/|_app|robots\.txt|llms\.txt$|favicon|sitemap(?:-[\w-]+)?\.xml$)/

// A form post changes things under the visitor's cookie, so it must come from this site's own pages: the
// rule SvelteKit applies by itself when left to. The token endpoints of agent sign-in are posted to by
// clients outside any browser, which send no origin, and do nothing on the strength of a cookie.
const FORM_TYPES = ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain', 'application/x-sveltekit-formdata']
const OPEN_FORMS = ['/oauth/token', '/oauth/revoke']
function foreignForm(event: Pick<RequestEvent, 'request' | 'url' | 'route'>) {
  const { request } = event
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method) || OPEN_FORMS.includes(event.route.id ?? '')) return false
  const type = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() ?? ''
  return FORM_TYPES.includes(type) && request.headers.get('origin') !== event.url.origin
}

// The forms that send pictures: a sighting's own and those of its chain.
const PICTURE_FORMS = new Set(['/[locale]/batch', '/[locale]/new', '/[locale]/[code=recordCode]/sighting/new', '/[locale]/[code=recordCode]/sighting/[sighting]/edit'])

export const handle: Handle = async ({ event, resolve }) => {
  const { pathname, search } = event.url
  // A session cookie is only set over HTTPS, and every other origin than loopback is refused by `secureOrigin`,
  // so a plain-http request would end in a 500. Authenticated MCP requests must not redirect, since clients drop
  // Authorization across schemes and would fall through to the anonymous session; other requests go to HTTPS.
  if (event.url.protocol === 'http:' && !loopback(event.url)) {
    if ((event.route.id === '/mcp' || pathname === '/mcp') && event.request.headers.has('authorization')) {
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'HTTPS is required for authenticated MCP requests' } }), {
        status: 426,
        headers: { 'content-type': 'application/json', upgrade: 'TLS/1.2' },
      })
    }
    const secure = new URL(event.url)
    secure.protocol = 'https:'
    redirect(308, secure.href)
  }
  if (foreignForm(event)) return new Response(`Cross-site ${event.request.method} form submissions are forbidden`, { status: 403 })
  const refused = await limited(event.request, event.platform?.env)
  if (refused) return refused
  const first = pathname.split('/')[1]
  if (!isLocale(first) && !UNPREFIXED.test(pathname) && event.route.id !== '/[short=shortRecord]') {
    const locale = negotiate(event.cookies.get(LOCALE_COOKIE), event.request.headers.get('accept-language'))
    const rewritten = canonicalRecordSubpath(pathname)
    redirect(302, `/${locale}${rewritten ?? (pathname === '/' ? '' : pathname)}${search}`)
  }
  if (isLocale(first) && ['GET', 'HEAD', 'POST'].includes(event.request.method)) {
    const rewritten = canonicalRecordSubpath(pathname.slice(first.length + 1))
    if (rewritten) redirect(308, `/${first}${rewritten}${search}`)
  }
  const theme = event.cookies.get('ug.theme')
  event.locals.theme = theme === 'light' || theme === 'dark' ? theme : 'system'
  event.locals.glyphStyle = glyphStyleOf(event.cookies.get(GLYPH_STYLE_COOKIE))
  event.locals.tileSize = tileSizeOf(event.cookies.get(TILE_SIZE_COOKIE))
  event.locals.listView = listViewOf(event.cookies.get(LIST_VIEW_COOKIE))
  const cacheKey = pageCacheKey(event)
  if (cacheKey) {
    const cached = await matchCachedPage(cacheKey)
    if (cached) {
      cached.headers.set('x-content-type-options', 'nosniff')
      cached.headers.set('referrer-policy', 'strict-origin-when-cross-origin')
      cached.headers.set('x-frame-options', 'SAMEORIGIN')
      return cached
    }
  }
  // Set for a request that only shows something: its reads try again while the database is busy.
  const shows = ['GET', 'HEAD'].includes(event.request.method) && event.route.id !== '/mcp'
  if (shows && event.platform?.env.DB) event.platform = { ...event.platform, env: { ...event.platform.env, DB: patientReads(event.platform.env.DB) } }
  const showsPage = shows && isLocale(first) && !event.isDataRequest
  const db = event.platform?.env.DB
  // A browser names itself by its cookie. An agent names itself by the token it signed in for, or else by
  // its connection's own.
  const agent = event.route.id === '/mcp'
  // A request that claims a token is that token's person or no one, never its connection's.
  const claims = agent && event.request.headers.has('authorization')
  const readPerson = async () => !db || pathname.startsWith('/media/') || pathname.startsWith('/api/composer/') || pathname === '/api/glyph' || pathname === '/api/font-export/bundle' ? null : claims ? await tokenPerson(db, bearerOf(event.request)) : await personOf(db, agent ? agentToken(event.request) : event.cookies.get(sessionName(event)))
  try { event.locals.person = agent ? await retryBusy(readPerson) : await readPerson() } catch (cause) {
    if (showsPage && isHttpError(cause, 503)) return busyPage(first)
    if (!agent || !isBusy(cause)) throw cause
    console.warn('mcp busy: person')
    return busyReply(null)
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(event.request.method) && !(event.route.id === '/auth/sign-out' && event.request.method === 'POST')) {
    // An agent's request says in its body whether it writes.
    if (!agent) {
      const limit = writeLimitFor(event)
      if (!limit) return new Response('Not Found', { status: 404 })
      await guardWrite(event, limit, moderationAction(event))
    }
    const request = await limitWriteBody(event.request, agent || event.route.id?.startsWith('/oauth/') ? MAX_AGENT_BODY : PICTURE_FORMS.has(event.route.id ?? '') ? MAX_PICTURES_BODY : undefined)
    if (!request) return new Response('Payload Too Large', { status: 413 })
    event.request = request
  }
  let response = await resolve(event, {
    transformPageChunk: ({ html }) => html.replace('%lang%', isLocale(first) ? first : 'en').replace('%theme%', event.locals.theme).replace('%tile%', String(event.locals.tileSize)),
  })
  if (shows && response.status === 503) {
    // Without this header the answer is the framework's bare page: the layout itself could not be read.
    if (showsPage && response.headers.get('x-sveltekit-page') !== 'true') response = busyPage(first)
    if (!response.headers.has('retry-after')) response.headers.set('retry-after', String(BUSY_SECONDS))
    response.headers.set('cache-control', 'no-store')
  }
  response.headers.set('x-content-type-options', 'nosniff')
  response.headers.set('referrer-policy', 'strict-origin-when-cross-origin')
  response.headers.set('x-frame-options', 'SAMEORIGIN')
  if (cacheKey && isCacheablePageResponse(response)) {
    response = storeCachedPage(cacheKey, response, event.platform?.ctx?.waitUntil?.bind(event.platform.ctx))
  }
  return response
}
