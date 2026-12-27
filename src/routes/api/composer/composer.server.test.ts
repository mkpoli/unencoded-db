import { afterEach, expect, test } from 'bun:test'
import { composerVersion } from '$lib/composer'
import { GET } from './[version]/[...file]/+server'

const realFetch = globalThis.fetch
const realCaches = (globalThis as any).caches
afterEach(() => {
  globalThis.fetch = realFetch
  ;(globalThis as any).caches = realCaches
})

function fixture() {
  const edge = new Map<string, Response>()
  ;(globalThis as any).caches = {
    default: {
      match: async (req: Request) => edge.get(req.url)?.clone(),
      put: async (req: Request, res: Response) => { edge.set(req.url, res) },
    },
  }
  const call = (version: string, file: string) => GET({
    params: { version, file },
    url: new URL(`https://example.test/api/composer/${version}/${file}`),
    platform: {},
  } as any)
  return { edge, call }
}

test('serves cached composer files from edge cache with immutable caching without hitting upstream', async () => {
  const { edge, call } = fixture()
  const version = composerVersion('sans')
  edge.set(
    `https://example.test/api/composer/${version}/manifest.json`,
    new Response('{"ok":true}', { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=31536000, immutable' } }),
  )
  let fetched = 0
  globalThis.fetch = (async () => { fetched++; return new Response('nope', { status: 500 }) }) as any

  const response = await call(version, 'manifest.json')
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe('application/json')
  expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
  expect(await response.text()).toBe('{"ok":true}')
  expect(fetched).toBe(0)
})

test('fetches missing composer shards from upstream and caches them in edge cache without R2', async () => {
  const { edge, call } = fixture()
  const version = composerVersion('serif')
  const payload = new Uint8Array([1, 2, 3, 4])
  let fetched = 0
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    fetched++
    expect(String(input)).toBe(`https://composer.glyphatlas.org/${version}/g/00.bin`)
    return new Response(payload, { status: 200 })
  }) as any

  const response = await call(version, 'g/00.bin')
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe('application/octet-stream')
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(payload)
  expect(edge.has(`https://example.test/api/composer/${version}/g/00.bin`)).toBe(true)

  const cached = await call(version, 'g/00.bin')
  expect(cached.status).toBe(200)
  expect(fetched).toBe(1)
})

test('rejects unknown versions and traversal paths, and caches upstream 404 briefly at the edge', async () => {
  const { edge, call } = fixture()
  const version = composerVersion('sans')
  expect((await call('unknown-version', 'manifest.json')).status).toBe(404)
  expect((await call(version, '../secret')).status).toBe(404)
  expect((await call(version, 'a//b')).status).toBe(404)

  globalThis.fetch = (async () => new Response(null, { status: 404 })) as any
  const missing = await call(version, 'g/ff.bin')
  expect(missing.status).toBe(404)
  expect(missing.headers.get('cache-control')).toBe('public, max-age=600')
  expect(edge.has(`https://example.test/api/composer/${version}/g/ff.bin`)).toBe(true)
})

test('returns 502 with no-store on upstream failure', async () => {
  const { call } = fixture()
  const version = composerVersion('sans')
  globalThis.fetch = (async () => new Response(null, { status: 503 })) as any
  const response = await call(version, 'manifest.json')
  expect(response.status).toBe(502)
  expect(response.headers.get('cache-control')).toBe('no-store')
})
