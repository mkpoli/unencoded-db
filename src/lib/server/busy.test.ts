import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import { isHttpError } from '@sveltejs/kit'
import { handle } from '../../hooks.server'
import { catalogues, LOCALES } from '$lib/i18n'
import { patientReads } from './busy'
import { load as loadFonts } from '../../routes/[locale]/fonts/+page'
import { sessionName } from './people'
import { openTestDb } from './testdb'

const OVERLOADED = 'D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.'

const waits: number[] = []
let clock: ReturnType<typeof spyOn>, warned: ReturnType<typeof spyOn>
beforeEach(() => {
  waits.length = 0
  clock = spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void, ms: number) => { waits.push(ms); queueMicrotask(run); return 0 }) as never)
  warned = spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => { clock.mockRestore(); warned.mockRestore() })

/** A database that turns away its first `times` requests. */
function busy(times: number, message = OVERLOADED) {
  const { db, raw } = openTestDb()
  const state = { left: times, asked: 0 }
  const gate = () => { state.asked++; if (state.left-- > 0) throw new Error(message) }
  const guarded = (statement: any): any => ({
    ...statement,
    bind: (...values: unknown[]) => guarded(statement.bind(...values)),
    all: async () => { gate(); return statement.all() },
    first: async () => { gate(); return statement.first() },
    run: async () => { gate(); return statement.run() },
  })
  const site = { prepare: (sql: string) => guarded(db.prepare(sql)), batch: async (statements: never[]) => { gate(); return db.batch(statements) } } as unknown as D1Database
  return { site, state, raw }
}
const turnedAway = async (work: Promise<unknown>) => {
  const cause = await work.then(() => null, failure => failure)
  return isHttpError(cause, 503) && cause.body.message === 'busy'
}

test('reads turned away together wait once and are each sent once more', async () => {
  const { site, state } = busy(3)
  const db = patientReads(site)
  const [one, two, both] = await Promise.all([
    db.prepare('SELECT ? AS n').bind(1).first(),
    db.prepare('WITH a AS (SELECT 2 AS n) SELECT n FROM a').all(),
    db.batch([db.prepare('SELECT 3 AS n'), db.prepare('SELECT ? AS n').bind(4)]),
  ])
  expect(one).toEqual({ n: 1 })
  expect(two.results).toEqual([{ n: 2 }])
  expect(both.map(answer => answer.results)).toEqual([[{ n: 3 }], [{ n: 4 }]])
  expect(state.asked).toBe(6)
  expect(waits).toHaveLength(1)
})

test('a request waits once: a later read turned away ends it', async () => {
  const { site, state } = busy(1)
  const db = patientReads(site)
  await db.prepare('SELECT 1').first()
  state.left = 9
  expect(await turnedAway(db.prepare('SELECT 1').first())).toBe(true)
  expect(state.asked).toBe(3)
  expect(waits).toHaveLength(1)
})

test('a write is sent once, alone or among reads', async () => {
  for (const sql of ["INSERT INTO people(id, name, created_at) VALUES('a', 'b', 'c')", 'WITH a AS (SELECT 1) DELETE FROM people']) {
    const { site, state } = busy(1)
    const db = patientReads(site)
    expect(await turnedAway(db.prepare(sql).run())).toBe(true)
    state.left = 1
    expect(await turnedAway(db.batch([db.prepare('SELECT 1'), db.prepare(sql)]))).toBe(true)
    expect(state.asked).toBe(2)
  }
  expect(waits).toEqual([])
})

test('another error reaches the page as it is', async () => {
  const { site, state } = busy(1, 'D1_ERROR: no such column: x')
  expect(patientReads(site).prepare('SELECT 1').first()).rejects.toThrow('no such column')
  expect(state.asked).toBe(1)
})

const visit = (site: D1Database, resolve: (event: any) => Promise<Response>, { path = '/ja', method = 'GET', data = false, session = false, route = '/[locale]' } = {}) => {
  const url = new URL(`https://example.test${path}`)
  const event = { request: new Request(url, { method }), url, route: { id: route }, params: {}, locals: {}, isDataRequest: data, cookies: { get: (name: string) => session && name === sessionName({ url }) ? 'f'.repeat(64) : undefined }, platform: { env: { DB: site } }, getClientAddress: () => '127.0.0.1' }
  return handle({ event, resolve } as any) as Promise<Response>
}

test('a page that stays busy answers 503 and asks to come back, with the site drawn around the message', async () => {
  const response = await visit(busy(0).site, async () => new Response('drawn', { status: 503, headers: { 'x-sveltekit-page': 'true' } }))
  expect([response.status, response.headers.get('retry-after'), response.headers.get('cache-control'), await response.text()]).toEqual([503, '10', 'no-store', 'drawn'])
})

test('when the layout cannot be read either, a plain page says so in the language of the address', async () => {
  for (const locale of LOCALES) {
    const response = await visit(busy(0).site, async () => new Response('503 busy', { status: 503 }), { path: `/${locale}` })
    const html = await response.text()
    expect([response.status, response.headers.get('retry-after')]).toEqual([503, '10'])
    expect(html).toContain(`<html lang="${locale}">`)
    expect(html).toContain(`<p>${catalogues[locale]['error.busy']}</p>`)
  }
})

test('the database a page is given tries again, and a form post is given the plain one', async () => {
  const shown = busy(1)
  await visit(shown.site, async event => { expect(await event.platform.env.DB.prepare('SELECT 1 AS n').first()).toEqual({ n: 1 }); return new Response('') })
  expect(shown.state.asked).toBe(2)
  const { site } = busy(0)
  let given: unknown
  await visit(site, async event => { given = event.platform.env.DB; return new Response('') }, { path: '/auth/sign-out', method: 'POST', route: '/auth/sign-out' })
  expect(given).toBe(site)
})

test('a data request that stays busy keeps its own answer', async () => {
  const response = await visit(busy(0).site, async () => Response.json({ type: 'error', error: { message: 'busy' }, status: 503 }), { data: true })
  expect(await response.json()).toMatchObject({ error: { message: 'busy' } })
})

test('a reader whose session cannot be read gets the plain page, after one more try', async () => {
  const { site, state } = busy(9)
  const response = await visit(site, async () => { throw new Error('not reached') }, { path: '/vi', session: true })
  expect(response.status).toBe(503)
  expect(response.headers.get('x-frame-options')).toBe('SAMEORIGIN')
  expect(await response.text()).toContain(catalogues.vi['error.busy'])
  expect(state.asked).toBe(2)
})

test('data asked for by a reader whose session cannot be read says when to come back', async () => {
  for (const options of [{ path: '/api/entries' }, { path: '/vi', data: true }]) {
    const response = await visit(busy(9).site, async () => { throw new Error('not reached') }, { ...options, session: true })
    expect([response.status, response.headers.get('retry-after'), response.headers.get('cache-control'), response.headers.get('x-content-type-options')]).toEqual([503, '10', 'no-store', 'nosniff'])
    expect(await response.json()).toEqual({ message: 'busy' })
  }
})

test('the fonts page passes on that the site is busy', async () => {
  const work = loadFonts({ fetch: async () => new Response(null, { status: 503 }), depends: () => {}, setHeaders: () => {} } as never)
  expect(await turnedAway(work as Promise<unknown>)).toBe(true)
})
