import { expect, test } from 'bun:test'
import { handle } from '../../hooks.server'
import { isCacheablePageResponse, matchCachedPage, pageCacheKey, storeCachedPage, type PageCache } from './page-cache'

function makeEvent(url: string, options: { method?: string; headers?: Record<string, string>; cookies?: Record<string, string>; theme?: 'system' | 'light' | 'dark'; glyphStyle?: 'zhuque' | 'kureedo' | 'tw-kai'; tileSize?: number; listView?: 'scroll' | 'paged'; isDataRequest?: boolean } = {}) {
  const cookies = options.cookies ?? {}
  return {
    request: new Request(url, { method: options.method ?? 'GET', headers: options.headers }),
    url: new URL(url),
    isDataRequest: options.isDataRequest ?? false,
    cookies: { get: (name: string) => cookies[name] },
    locals: {
      theme: options.theme ?? 'system',
      glyphStyle: options.glyphStyle ?? 'zhuque',
      tileSize: options.tileSize ?? 145,
      listView: options.listView ?? 'scroll',
    },
  } as any
}

function memoryCache(): PageCache & { map: Map<string, Response> } {
  const map = new Map<string, Response>()
  return {
    map,
    async match(request: Request) {
      const hit = map.get(request.url)
      return hit ? hit.clone() : undefined
    },
    async put(request: Request, response: Response) {
      map.set(request.url, response.clone())
    },
  }
}

test('pageCacheKey caches public localized pages and varies by view preferences', () => {
  const a = pageCacheKey(makeEvent('https://rare.glyphatlas.org/zh-Hans?q=test&page=2'))
  const b = pageCacheKey(makeEvent('https://rare.glyphatlas.org/zh-Hans?page=2&q=test'))
  expect(a).not.toBeNull()
  expect(a!.url).toBe(b!.url)

  const dark = pageCacheKey(makeEvent('https://rare.glyphatlas.org/zh-Hans?q=test&page=2', { theme: 'dark' }))
  expect(dark!.url).not.toBe(a!.url)

  const seededRandom = pageCacheKey(makeEvent('https://rare.glyphatlas.org/zh-Hans?sort=random&seed=123'))
  expect(seededRandom).not.toBeNull()
})

test('pageCacheKey bypasses private routes, sessions, browse prefs, auth, writes, and unseeded random', () => {
  expect(pageCacheKey(makeEvent('https://rare.glyphatlas.org/zh-Hans', { method: 'POST' }))).toBeNull()
  expect(pageCacheKey(makeEvent('https://rare.glyphatlas.org/zh-Hans', { headers: { authorization: 'Bearer tok' } }))).toBeNull()
  expect(pageCacheKey(makeEvent('https://rare.glyphatlas.org/zh-Hans', { cookies: { '__Host-ug.session': 'abc' } }))).toBeNull()
  expect(pageCacheKey(makeEvent('https://rare.glyphatlas.org/zh-Hans', { cookies: { 'ug.browse': 'not=擬造字' } }))).toBeNull()
  expect(pageCacheKey(makeEvent('https://rare.glyphatlas.org/zh-Hans?sort=random'))).toBeNull()
  expect(pageCacheKey(makeEvent('https://rare.glyphatlas.org/api/entries'))).toBeNull()
  for (const path of [
    '/zh-Hans/me',
    '/zh-Hans/new',
    '/zh-Hans/batch',
    '/zh-Hans/moderate',
    '/zh-Hans/notifications',
    '/zh-Hans/favourites',
    '/zh-Hans/fonts',
    '/zh-Hans/R+0001/edit',
    '/zh-Hans/R+0001/sighting/new',
    '/zh-Hans/R+0001/card.png',
  ]) {
    expect(pageCacheKey(makeEvent(`https://rare.glyphatlas.org${path}`))).toBeNull()
  }
})

test('isCacheablePageResponse and store/match preserve edge/client cache headers cleanly', async () => {
  const pageRes = new Response('<html>ok</html>', { status: 200, headers: { 'content-type': 'text/html', 'x-sveltekit-page': 'true' } })
  expect(isCacheablePageResponse(pageRes)).toBe(true)
  expect(isCacheablePageResponse(new Response('err', { status: 500, headers: { 'x-sveltekit-page': 'true' } }))).toBe(false)
  expect(isCacheablePageResponse(new Response('ok', { status: 200, headers: { 'x-sveltekit-page': 'true', 'set-cookie': 'a=1' } }))).toBe(false)
  expect(isCacheablePageResponse(new Response('ok', { status: 200, headers: { 'x-sveltekit-page': 'true', 'cache-control': 'no-store' } }))).toBe(false)
  expect(isCacheablePageResponse(new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }))).toBe(false)

  const cache = memoryCache()
  const key = pageCacheKey(makeEvent('https://rare.glyphatlas.org/zh-Hans'))!
  expect(await matchCachedPage(key, cache)).toBeNull()

  const pending: Promise<unknown>[] = []
  const miss = storeCachedPage(key, pageRes, work => pending.push(work), cache)
  await Promise.all(pending)
  expect(miss.headers.get('x-page-cache')).toBe('MISS')
  expect(miss.headers.get('vary')).toBe('Cookie')
  expect(miss.headers.get('cache-control')).toBe('private, max-age=30, stale-while-revalidate=60')
  expect(await miss.text()).toBe('<html>ok</html>')

  // Edge store strips Vary: Cookie so Cloudflare Cache API can store the synthetic-keyed entry.
  const stored = cache.map.get(key.url)!
  expect(stored.headers.get('vary')).toBeNull()
  expect(stored.headers.get('cache-control')).toBe('public, max-age=300')

  const hit = await matchCachedPage(key, cache)
  expect(hit).not.toBeNull()
  expect(hit!.headers.get('x-page-cache')).toBe('HIT')
  expect(hit!.headers.get('vary')).toBe('Cookie')
  expect(hit!.headers.get('cache-control')).toBe('private, max-age=30, stale-while-revalidate=60')
  expect(await hit!.text()).toBe('<html>ok</html>')
})

// SvelteKit hands the hook a data request under its page's own URL, told apart by `isDataRequest` alone.
test('a data request is answered with data after its page was kept', async () => {
  const globals = globalThis as unknown as { caches?: unknown }
  const original = globals.caches
  const cache = memoryCache()
  globals.caches = { default: cache }
  try {
    const url = 'https://rare.glyphatlas.org/zh-Hant?q=test&after=3.4742'
    const ask = (isDataRequest: boolean) => handle({
      event: { ...makeEvent(url, { isDataRequest }), route: { id: '/[locale]' }, platform: undefined },
      resolve: async () => isDataRequest
        ? new Response('{"type":"data"}', { headers: { 'content-type': 'application/json', 'cache-control': 'private, no-store' } })
        : new Response('<!doctype html>', { headers: { 'content-type': 'text/html', 'x-sveltekit-page': 'true' } }),
    } as never)
    expect(await (await ask(false)).text()).toBe('<!doctype html>')
    expect((await ask(false)).headers.get('x-page-cache')).toBe('HIT')
    const data = await ask(true)
    expect(data.headers.get('content-type')).toBe('application/json')
    expect(await data.json()).toEqual({ type: 'data' })
  } finally { globals.caches = original }
})

// The adapter keeps an answer by its address, and leaves only a `private` one alone.
test('a kept page is private to its reader, and a signed-in reader gets their own', async () => {
  const globals = globalThis as unknown as { caches?: unknown }
  const original = globals.caches
  const cache = memoryCache()
  globals.caches = { default: cache }
  try {
    const url = 'https://rare.glyphatlas.org/en?q=test'
    const ask = (cookies: Record<string, string> = {}) => handle({
      event: { ...makeEvent(url, { cookies }), route: { id: '/[locale]' }, platform: undefined },
      resolve: async () => new Response(Object.keys(cookies).length ? 'signed in' : 'signed out', { headers: { 'content-type': 'text/html', 'x-sveltekit-page': 'true' } }),
    } as never)
    for (const state of ['MISS', 'HIT']) {
      const page = await ask()
      expect(page.headers.get('x-page-cache')).toBe(state)
      expect(page.headers.get('cache-control')).toStartWith('private,')
      expect(await page.text()).toBe('signed out')
    }
    const own = await ask({ '__Host-ug.session': 'abc' })
    expect(own.headers.get('x-page-cache')).toBeNull()
    expect(await own.text()).toBe('signed in')
    expect(cache.map.size).toBe(1)
    expect(await (await ask()).text()).toBe('signed out')
  } finally { globals.caches = original }
})
