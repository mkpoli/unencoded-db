import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { newClaim } from '$lib/claims'
import { createEntry, getEntry, type SightingFields } from '$lib/server/entries'
import { createPerson } from '$lib/server/people'
import { openTestDb } from '$lib/server/testdb'
import { POST } from './+server'

const enc = (obj: unknown) => JSON.stringify(obj).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const baseSighting: SightingFields = {
  place: 'Seed', url: 'https://example.test/seed', title: 'Seed', author: null, publisher: null,
  report_date: null, container: null, source_kind: null, vias: [], closeness: null, original_date: null, page: null,
  contexts: null, style: null, types: null, note: null, quotes: null,
}

const assets = {
  async fetch(input: RequestInfo | URL) {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    return new Response(readFileSync(`static${url.pathname}`, 'utf8'), { headers: { 'content-type': 'text/tab-separated-values' } })
  },
} as unknown as Fetcher

function call(body: string, options: { token?: string; configured?: string; paused?: string; db: D1Database }) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (options.token) headers.authorization = `Bearer ${options.token}`
  const request = new Request('https://rare.glyphatlas.org/api/sync/irg', { method: 'POST', headers, body })
  return POST({
    request,
    url: new URL(request.url),
    platform: {
      env: {
        DB: options.db,
        ASSETS: assets,
        IRG_SYNC_TOKEN: options.configured,
        WRITES_PAUSED: options.paused,
      },
      ctx: { waitUntil: () => {} },
    },
  } as any)
}

test('POST /api/sync/irg hides behind 404 without token, rejects bad auth/paused/invalid input, and syncs on valid auth', async () => {
  const { db } = openTestDb()
  const person = await createPerson(db, null, 'Recorder')
  const entryId = await createEntry(
    db,
    { description: null, radical: null, strokes: null, claims: [newClaim('ids', '⿰右百'), newClaim('encoding', 'U+323B5', { charset: 'unicode' })] },
    baseSighting,
    [],
    { actor: person.id, ip: null },
  )

  await expect(call('{}', { db })).rejects.toMatchObject({ status: 404 })
  expect((await call('{}', { db, configured: 'irg-secret', token: 'wrong' })).status).toBe(401)
  expect((await call('{}', { db, configured: 'irg-secret', token: 'irg-secret', paused: '1' })).status).toBe(503)
  expect((await call('{bad', { db, configured: 'irg-secret', token: 'irg-secret' })).status).toBe(400)
  expect((await call(JSON.stringify({ entryId: 0 }), { db, configured: 'irg-secret', token: 'irg-secret' })).status).toBe(400)
  expect((await call(JSON.stringify({ afterId: -1 }), { db, configured: 'irg-secret', token: 'irg-secret' })).status).toBe(400)
  expect((await call(JSON.stringify({ limit: 51 }), { db, configured: 'irg-secret', token: 'irg-secret' })).status).toBe(400)

  const payload = {
    'GZ-0381601': {
      evidence: [{ source_reference: 'GZ-0381601', region: 'G', evidence_no: '0', path: '/gz-evidence/GZ-0381601.jpg', description: null }],
      info: { source_reference: 'GZ-0381601', region: 'GZ', data: { 'k) Ref. to Evidence doc': '《古壮字字典》 page 038 col 1 entry 6' } },
    },
  }
  const html = `<!doctype html><title>00010 | ⿰右百 | WS2021v7.0</title><ws-evidences data-evidence="${enc(payload)}"></ws-evidences>`
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async () => new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })) as unknown as typeof fetch
  try {
    const ok = await call(JSON.stringify({ entryId }), { db, configured: 'irg-secret', token: 'irg-secret' })
    expect(ok.status).toBe(200)
    const body = await ok.json() as any
    expect(body.processed).toBe(1)
    expect(body.added).toBe(1)
    expect(body.results[0].refs).toEqual(['GZ-0381601'])
    expect((await getEntry(db, entryId))!.sightings).toHaveLength(2)
  } finally {
    globalThis.fetch = originalFetch
  }
})
