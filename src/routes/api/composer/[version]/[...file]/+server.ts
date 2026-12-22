import { composerUpstreamUrl, isComposerVersion } from '$lib/composer'
import type { RequestHandler } from './$types'

const IMMUTABLE = 'public, max-age=31536000, immutable'
const MISSING = 'public, max-age=600'
const SAFE_FILE = /^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/

const contentTypeFor = (file: string) =>
  /^[gp]\//.test(file) ? 'application/octet-stream' : file.endsWith('.json') ? 'application/json' : 'application/octet-stream'

// Same-origin proxy for immutable versioned han-compose exports, cached at Cloudflare's edge
// (`caches.default`) without mirroring immutable upstream R2 files into this Worker's own R2 bucket.
export const GET: RequestHandler = async event => {
  const { version, file } = event.params
  if (!isComposerVersion(version) || !SAFE_FILE.test(file) || file.split('/').some(seg => seg === '.' || seg === '..')) {
    return new Response(null, { status: 404 })
  }
  const cache = typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default ?? null : null
  const cacheKey = new Request(new URL(event.url.pathname, event.url.origin))
  if (cache) {
    const hit = await cache.match(cacheKey).catch(() => undefined)
    if (hit) return hit
  }

  let upstream: Response
  try {
    upstream = await fetch(composerUpstreamUrl(version, file))
  } catch {
    return new Response(null, { status: 502, headers: { 'cache-control': 'no-store' } })
  }
  if (upstream.status === 404) {
    const missing = new Response(null, { status: 404, headers: { 'cache-control': MISSING } })
    if (cache) {
      const store = cache.put(cacheKey, missing.clone()).catch(() => {})
      if (event.platform?.ctx) event.platform.ctx.waitUntil(store)
      else await store
    }
    return missing
  }
  if (!upstream.ok) {
    return new Response(null, { status: 502, headers: { 'cache-control': 'no-store' } })
  }
  const bytes = await upstream.arrayBuffer()
  const response = new Response(bytes, {
    headers: { 'content-type': contentTypeFor(file), 'cache-control': IMMUTABLE },
  })
  if (cache) {
    const store = cache.put(cacheKey, response.clone()).catch(() => {})
    if (event.platform?.ctx) event.platform.ctx.waitUntil(store)
    else await store
  }
  return response
}
