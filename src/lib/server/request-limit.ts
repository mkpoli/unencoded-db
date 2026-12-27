// Per-address request rate limiter called early in `hooks.server.ts`, before page cache lookups,
// session reads, or route handlers. One client address may make LIMIT counted requests in PERIOD
// seconds. Going over is a strike, and each strike locks the address out for longer (LOCKOUTS).
// Locked addresses receive 429 from isolate memory or the dedicated edge strikes cache without
// touching D1 or R2.

/** Counted requests one address may make in PERIOD seconds. Matches `REQUESTS` in `wrangler.jsonc`. */
export const LIMIT = 600
export const PERIOD = 60
/** Lockout durations in seconds on the first, second, third, and subsequent strikes. */
export const LOCKOUTS = [60, 600, 3600, 86400]
/** Strikes are forgotten this many seconds after the last lockout ends. */
export const FORGET = 86400
/** Header carrying the `RATE_LIMIT_PASS` secret for trusted automation. */
export const PASS_HEADER = 'x-rate-limit-pass'

const HELD_SECONDS = 30
const HELD_ADDRESSES = 5000

export type Strikes = { strikes: number; until: number }
export type Store = { read(key: string): Promise<Strikes | null>; write(key: string, record: Strikes, seconds: number): Promise<void> }
export type Limiter = { limit(options: { key: string }): Promise<{ success: boolean }> }
export type Tools = { limiter: Limiter; store: Store; now?: () => number; log?: (line: string) => void }

const UNCOUNTED = ['/_app/', '/media/', '/api/composer/', '/cdn-cgi/']
export const counted = (path: string) =>
  path !== '/robots.txt' && !path.startsWith('/favicon') && !UNCOUNTED.some(prefix => path.startsWith(prefix))

export function passes(sent: string | null, pass: string | undefined): boolean {
  if (!pass || !sent || sent.length !== pass.length) return false
  let differing = 0
  for (let i = 0; i < pass.length; i++) differing |= sent.charCodeAt(i) ^ pass.charCodeAt(i)
  return differing === 0
}

/** Normalize an IPv4 address as-is, or an IPv6 address to its /64 prefix. */
export function addressKey(ip: string | null): string {
  const raw = ip?.trim().toLowerCase() ?? ''
  if (!raw) return 'unknown'
  if (!raw.includes(':')) return raw
  const [head, tail] = raw.split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const missing = 8 - left.length - right.length
  const full = missing >= 0 ? [...left, ...Array<string>(missing).fill('0'), ...right] : left
  return `${full.slice(0, 4).map(group => parseInt(group || '0', 16).toString(16)).join(':')}::/64`
}

export function shortened(key: string): string {
  if (key.endsWith('::/64')) return `${key.split(':').slice(0, 3).join(':')}::/48`
  const numbers = key.split('.')
  return numbers.length === 4 ? `${numbers.slice(0, 3).join('.')}.0/24` : key
}

export function guard({ limiter, store, now = Date.now, log = console.log }: Tools) {
  const held = new Map<string, { record: Strikes | null; read: number }>()
  const standing = (record: Strikes | null, at: number) => (record && at < record.until + FORGET * 1000 ? record : null)
  const wait = (record: Strikes | null, at: number) => (record && at < record.until ? Math.ceil((record.until - at) / 1000) : null)
  const hold = (key: string, record: Strikes | null, at: number) => {
    held.delete(key)
    if (held.size >= HELD_ADDRESSES) held.delete(held.keys().next().value!)
    held.set(key, { record, read: at })
    return record
  }
  async function known(key: string, at: number) {
    const mine = held.get(key)
    if (mine && (at < (mine.record?.until ?? 0) || at - mine.read < HELD_SECONDS * 1000)) return standing(mine.record, at)
    return hold(key, standing(await store.read(key), at), at)
  }
  async function strike(key: string, count: number, path: string) {
    const read = await store.read(key)
    const at = now()
    const mine = standing(held.get(key)?.record ?? null, at)
    const theirs = standing(read, at)
    const latest = theirs && (!mine || theirs.strikes > mine.strikes) ? theirs : mine
    if (latest && latest.strikes > count) return hold(key, latest, at)
    const strikes = count + 1
    const seconds = LOCKOUTS[Math.min(strikes, LOCKOUTS.length) - 1]
    const record = hold(key, { strikes, until: at + seconds * 1000 }, at)!
    log(JSON.stringify({ event: 'rate_limit_strike', address: shortened(key), strikes, seconds, path: path.slice(0, 200) }))
    await store.write(key, record, seconds + FORGET)
    return record
  }
  return async (key: string, path: string): Promise<number | null> => {
    const at = now()
    const before = await known(key, at)
    const locked = wait(before, at)
    if (locked) return locked
    const count = before?.strikes ?? 0
    if ((await limiter.limit({ key: `${key}|${count}` })).success) return null
    return wait(await strike(key, count, path), now())
  }
}

const RECORDS = 'https://rare.glyphatlas.org/_strikes/'
export const edge: Store = {
  async read(key) {
    if (typeof caches === 'undefined') return null
    const hit = await (await caches.open('strikes')).match(RECORDS + encodeURIComponent(key))
    if (!hit) return null
    const { strikes, until } = await hit.json<Strikes>()
    return Number.isInteger(strikes) && Number.isFinite(until) ? { strikes, until } : null
  },
  async write(key, record, seconds) {
    if (typeof caches === 'undefined') return
    await (await caches.open('strikes')).put(
      RECORDS + encodeURIComponent(key),
      Response.json(record, { headers: { 'cache-control': `max-age=${seconds}` } }),
    )
  },
}

const guards = new WeakMap<Limiter, ReturnType<typeof guard>>()

export async function limited(
  request: Request,
  env: { REQUESTS?: Limiter; RATE_LIMIT_PASS?: string } | undefined,
  store: Store = edge,
): Promise<Response | null> {
  if (!env?.REQUESTS) return null
  const path = new URL(request.url).pathname
  if (!counted(path)) return null
  if (passes(request.headers.get(PASS_HEADER), env.RATE_LIMIT_PASS)) return null
  let seconds: number | null
  try {
    let check = guards.get(env.REQUESTS)
    if (!check) guards.set(env.REQUESTS, check = guard({ limiter: env.REQUESTS, store }))
    seconds = await check(addressKey(request.headers.get('cf-connecting-ip')), path)
  } catch (error) {
    console.error(JSON.stringify({ event: 'rate_limit_failed', path, message: String((error as Error)?.message ?? error).slice(0, 500) }))
    return null
  }
  if (seconds === null) return null
  const headers = { 'retry-after': String(seconds), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
  if (request.method === 'HEAD') return new Response(null, { status: 429, headers: { 'content-type': 'application/json', ...headers } })
  return Response.json({ detail: 'Too many requests from this address. Try again later.', code: 'rate_limited' }, { status: 429, headers })
}
