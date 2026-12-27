import { describe, expect, test } from 'bun:test'
import { addressKey, counted, FORGET, guard, limited, LOCKOUTS, PASS_HEADER, passes, shortened, type Store, type Strikes } from './request-limit'

function memoryStore(): Store & { data: Map<string, Strikes> } {
  const data = new Map<string, Strikes>()
  return {
    data,
    async read(key) { return data.get(key) ?? null },
    async write(key, record) { data.set(key, record) },
  }
}

describe('request-limit', () => {
  test('counts data pages and APIs while skipping static assets and media', () => {
    expect(counted('/zh-Hant')).toBe(true)
    expect(counted('/en/R+0001')).toBe(true)
    expect(counted('/api/records')).toBe(true)
    expect(counted('/_app/immutable/chunk.js')).toBe(false)
    expect(counted('/media/abc.webp')).toBe(false)
    expect(counted('/api/composer/v1/manifest.json')).toBe(false)
    expect(counted('/robots.txt')).toBe(false)
    expect(counted('/favicon.ico')).toBe(false)
  })

  test('normalizes IPv6 to /64 and shortens addresses for logging', () => {
    expect(addressKey('203.0.113.42')).toBe('203.0.113.42')
    expect(addressKey('2001:db8:1:2::99')).toBe('2001:db8:1:2::/64')
    expect(shortened('203.0.113.42')).toBe('203.0.113.0/24')
    expect(shortened('2001:db8:1:2::/64')).toBe('2001:db8:1::/48')
    expect(passes('secret', 'secret')).toBe(true)
    expect(passes('wrong', 'secret')).toBe(false)
    expect(passes('secret', undefined)).toBe(false)
  })

  test('escalates lockout durations across strikes and resets after FORGET', async () => {
    let clock = 1_000_000
    let allow = false
    const store = memoryStore()
    const logs: string[] = []
    const check = guard({
      limiter: { async limit() { return { success: allow } } },
      store,
      now: () => clock,
      log: line => logs.push(line),
    })

    for (const expected of LOCKOUTS) {
      expect(await check('203.0.113.9', '/en')).toBe(expected)
      // Locked out during the window.
      expect(await check('203.0.113.9', '/en')).toBe(expected)
      clock += expected * 1000 + 1000
    }
    expect(logs.length).toBe(LOCKOUTS.length)

    // After FORGET elapses past the last lockout, strikes reset back to LOCKOUTS[0].
    clock += FORGET * 1000 + 1000
    expect(await check('203.0.113.9', '/en')).toBe(LOCKOUTS[0])

    allow = true
    clock += LOCKOUTS[0] * 1000 + 1000
    expect(await check('203.0.113.9', '/en')).toBeNull()
  })

  test('returns 429 with Retry-After when over limit and honors pass header', async () => {
    const store = memoryStore()
    const limiter = { async limit() { return { success: false } } }
    const env = { REQUESTS: limiter, RATE_LIMIT_PASS: 'top-secret' }

    const bypassed = await limited(new Request('https://rare.glyphatlas.org/en', {
      headers: { 'cf-connecting-ip': '203.0.113.5', [PASS_HEADER]: 'top-secret' },
    }), env, store)
    expect(bypassed).toBeNull()

    const refused = await limited(new Request('https://rare.glyphatlas.org/en', {
      headers: { 'cf-connecting-ip': '203.0.113.5' },
    }), env, store)
    expect(refused?.status).toBe(429)
    expect(refused?.headers.get('retry-after')).toBe(String(LOCKOUTS[0]))
    expect(await refused?.json()).toMatchObject({ code: 'rate_limited' })
  })
})
