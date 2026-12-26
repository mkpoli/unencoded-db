import { createHash } from 'node:crypto'
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import { handle } from '../../hooks.server'
import { openTestDb } from '$lib/server/testdb'
import { POST } from './+server'

const OVERLOADED = 'D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.'
const IMPORTING = 'D1_ERROR: Currently processing a long-running import.'
const TOKEN = 'f'.repeat(64)

// The wait between two tries is recorded and skipped.
const waits: number[] = []
let clock: ReturnType<typeof spyOn>, warned: ReturnType<typeof spyOn>
beforeEach(() => {
  waits.length = 0
  clock = spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void, ms: number) => { waits.push(ms); queueMicrotask(run); return 0 }) as never)
  warned = spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => { clock.mockRestore(); warned.mockRestore() })

/** A site whose next statements matching `sql` fail, `times` of them, after they ran if `after`. */
function site(sql: RegExp, times: number, message = OVERLOADED, after = false) {
  const { db, raw } = openTestDb()
  const at = new Date().toISOString()
  raw.run("INSERT INTO people(id, name, atlas_sub, created_at) VALUES('testcmd00001', 'Test Commander', 'test-sub', ?)", [at])
  raw.run("INSERT INTO agent_clients(id, name, redirect_uris, created_at, used_at) VALUES('test-client', 'Test Client', '[]', ?, ?)", [at, at])
  raw.run("INSERT INTO agent_tokens(token_hash, client, person, created_at) VALUES(?, 'test-client', 'testcmd00001', ?)", [createHash('sha256').update(TOKEN).digest('hex'), at])
  const state = { left: times, tried: 0 }
  const fails = (text: string) => {
    if (!sql.test(text)) return false
    state.tried++
    return state.left-- > 0
  }
  const batch = db.batch.bind(db), prepare = db.prepare.bind(db)
  db.batch = (async (statements: { sql: string }[]) => {
    const failing = fails(statements.map(statement => statement.sql).join('\n'))
    if (failing && !after) throw new Error(message)
    const answer = await batch(statements as never)
    if (failing) throw new Error(message)
    return answer
  }) as never
  const guarded = (statement: any): any => ({
    ...statement,
    bind: (...values: unknown[]) => guarded(statement.bind(...values)),
    first: async () => { if (fails(statement.sql)) throw new Error(message); return statement.first() },
  })
  db.prepare = ((text: string) => guarded(prepare(text))) as never
  const send = async (method: string, params: unknown = {}) => {
    const request = new Request('https://example.test/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 7, method, params }) })
    const event = { request, url: new URL(request.url), route: { id: '/mcp' }, params: {}, locals: {}, cookies: { get: () => undefined }, platform: { env: { DB: db } }, getClientAddress: () => '127.0.0.1' }
    const response = await handle({ event, resolve: (resolved: any) => POST(resolved) } as any)
    return { status: response.status, wait: response.headers.get('retry-after'), body: await response.json() as any }
  }
  return { raw, state, send }
}
const add = { name: 'add_record', arguments: { ids: ['⿰山東'], sightings: [{ place: 'A shop sign', url: 'https://example.test/sign' }], agent: { name: 'test', model: 'test' } } }

test.each([OVERLOADED, IMPORTING])('a reading tool is run once more after a wait: %s', async message => {
  const { send, state } = site(/FROM tags/, 1, message)
  const { status, body } = await send('tools/call', { name: 'list_tags', arguments: {} })
  expect(status).toBe(200)
  expect(body.result.isError).toBeUndefined()
  expect(state.tried).toBe(2)
  expect(waits).toHaveLength(1)
  expect(waits[0]).toBeGreaterThanOrEqual(2000)
  expect(waits[0]).toBeLessThan(3000)
})

test('a reading tool that finds the database busy twice says when to try again', async () => {
  const { send, state } = site(/FROM tags/, 9)
  const { status, body } = await send('tools/call', { name: 'list_tags', arguments: {} })
  expect(status).toBe(200)
  expect(body.result).toEqual({ content: [{ type: 'text', text: 'The database is busy. Try again in 10 seconds.' }], isError: true })
  expect(state.tried).toBe(2)
})

test('the tool list and the caller are read again too, and answer 503 while the database stays busy', async () => {
  const once = site(/FROM agent_tokens/, 1)
  expect((await once.send('ping')).body.result).toEqual({})
  expect(once.state.tried).toBe(2)
  for (const [sql, id] of [[/FROM agent_tokens/, null], [/FROM tags/, 7]] as const) {
    const { status, wait, body } = await site(sql, 9).send('tools/list')
    expect([status, wait, body.id]).toEqual([503, '10', id])
    expect(body.error.message).toBe('The database is busy and nothing was done. Try again in 10 seconds.')
  }
})

test('a write is never sent twice: one saved before its error came back stays one', async () => {
  const { send, state, raw } = site(/INSERT INTO entries/, 1, OVERLOADED, true)
  const { body } = await send('tools/call', add)
  expect(body.result).toEqual({ content: [{ type: 'text', text: 'The database is busy. The change may already be saved: in 10 seconds, look for it before sending it again.' }], isError: true })
  expect(state.tried).toBe(1)
  expect(waits).toEqual([])
  expect(raw.query('SELECT count(*) AS n FROM entries').get()).toEqual({ n: 1 })
})

test('another error is not tried again', async () => {
  const failed = spyOn(console, 'error').mockImplementation(() => {})
  const { send, state } = site(/FROM tags/, 1, 'D1_ERROR: no such column: x')
  const { body } = await send('tools/call', { name: 'list_tags', arguments: {} })
  failed.mockRestore()
  expect(body.error).toEqual({ code: -32603, message: 'Internal error' })
  expect(state.tried).toBe(1)
})
