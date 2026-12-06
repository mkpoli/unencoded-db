import { afterEach, beforeEach, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { newClaim } from '$lib/claims'
import { createEntry, getEntry, type SightingFields } from '$lib/server/entries'
import { createPerson } from '$lib/server/people'
import { openTestDb } from '$lib/server/testdb'
import { clearUnihanCache } from '$lib/server/unihan'
import { POST } from './+server'

const enc = (obj: unknown) => JSON.stringify(obj).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const baseSighting: SightingFields = {
  place: 'Seed', url: 'https://example.test/seed', title: 'Seed', author: null, publisher: null,
  report_date: null, container: null, source_kind: null, publication_kind: null, volume: null, number: null, vias: [], closeness: null, original_date: null, page: null,
  contexts: null, style: null, types: null, note: null, quotes: null,
}

const okAssets = {
  async fetch(input: RequestInfo | URL) {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    return new Response(readFileSync(`static${url.pathname}`, 'utf8'), { headers: { 'content-type': 'text/tab-separated-values' } })
  },
} as unknown as Fetcher

const brokenAssets = {
  async fetch() {
    return new Response('server error', { status: 500 })
  },
} as unknown as Fetcher

function call(body: string, options: { token?: string; configured?: string; paused?: string; db: D1Database; assets?: Fetcher }) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (options.token) headers.authorization = `Bearer ${options.token}`
  const request = new Request('https://rare.glyphatlas.org/api/sync/irg', { method: 'POST', headers, body })
  return POST({
    request,
    url: new URL(request.url),
    platform: {
      env: {
        DB: options.db,
        ASSETS: options.assets ?? okAssets,
        IRG_SYNC_TOKEN: options.configured,
        WRITES_PAUSED: options.paused,
      },
      ctx: { waitUntil: () => {} },
    },
  } as any)
}

const sampleHtml = (serial: string, ref: string) => {
  const payload = {
    [ref]: {
      evidence: [{ source_reference: ref, region: 'G', evidence_no: '0', path: `/gz-evidence/${ref}.jpg`, description: null }],
      info: { source_reference: ref, region: 'GZ', data: { 'k) Ref. to Evidence doc': `《古壮字字典》 ${ref}` } },
    },
  }
  return `<!doctype html><title>${serial} | ⿰右百 | WS2021v7.0</title><ws-evidences data-evidence="${enc(payload)}"></ws-evidences>`
}

beforeEach(() => clearUnihanCache())
afterEach(() => clearUnihanCache())

test('POST /api/sync/irg hides behind 404 without token, validates inputs, supports dryRun, and syncs on valid auth', async () => {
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
  expect((await call(JSON.stringify({ maxPerEntry: 0 }), { db, configured: 'irg-secret', token: 'irg-secret' })).status).toBe(400)
  expect((await call(JSON.stringify({ maxPerEntry: 999 }), { db, configured: 'irg-secret', token: 'irg-secret' })).status).toBe(400)
  expect((await call(JSON.stringify({ dryRun: 'true' }), { db, configured: 'irg-secret', token: 'irg-secret' })).status).toBe(400)
  expect((await call(JSON.stringify({ dryRun: 1 }), { db, configured: 'irg-secret', token: 'irg-secret' })).status).toBe(400)

  const originalFetch = globalThis.fetch
  globalThis.fetch = (async () => new Response(sampleHtml('00010', 'GZ-0381601'), { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })) as unknown as typeof fetch
  try {
    const dry = await call(JSON.stringify({ entryId, dryRun: true }), { db, configured: 'irg-secret', token: 'irg-secret' })
    expect(dry.status).toBe(200)
    const dryBody = await dry.json() as any
    expect(dryBody.processed).toBe(1)
    expect(dryBody.added).toBe(1)
    expect((await getEntry(db, entryId))!.sightings).toHaveLength(1)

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

test('POST /api/sync/irg paginates with afterId/nextAfter, skips hidden entries, and reports Unihan asset failures', async () => {
  const { db } = openTestDb()
  const person = await createPerson(db, null, 'Recorder')
  const firstId = await createEntry(
    db,
    { description: null, radical: null, strokes: null, claims: [newClaim('ids', '⿰口一'), newClaim('encoding', 'WS2024-00001', { charset: 'irg-ws' })] },
    baseSighting,
    [],
    { actor: person.id, ip: null },
  )
  const secondId = await createEntry(
    db,
    { description: null, radical: null, strokes: null, claims: [newClaim('ids', '⿰口二'), newClaim('encoding', 'WS2024-00002', { charset: 'irg-ws' })] },
    baseSighting,
    [],
    { actor: person.id, ip: null },
  )
  const hiddenId = await createEntry(
    db,
    { description: null, radical: null, strokes: null, claims: [newClaim('ids', '⿰口三'), newClaim('encoding', 'WS2024-00003', { charset: 'irg-ws' })] },
    baseSighting,
    [],
    { actor: person.id, ip: null },
  )
  await db.prepare(`UPDATE entries SET hidden_at = 1 WHERE id = ?`).bind(hiddenId).run()
  const unicodeId = await createEntry(
    db,
    { description: null, radical: null, strokes: null, claims: [newClaim('ids', '⿰右百'), newClaim('encoding', 'U+323B5', { charset: 'unicode' })] },
    baseSighting,
    [],
    { actor: person.id, ip: null },
  )

  const originalFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    const ref = url.includes('00001') ? 'GZ-0000101' : 'GZ-0000201'
    return new Response(sampleHtml('00001', ref), { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
  }) as unknown as typeof fetch

  try {
    // Hidden entry requested directly produces zero additions.
    const hiddenRes = await call(JSON.stringify({ entryId: hiddenId }), { db, configured: 's', token: 's' })
    const hiddenBody = await hiddenRes.json() as any
    expect(hiddenBody.added).toBe(0)
    expect(hiddenBody.results[0].targets).toBe(0)

    // Page 1 of exact size 1 returns nextAfter = firstId.
    const p1 = await (await call(JSON.stringify({ afterId: 0, limit: 1 }), { db, configured: 's', token: 's' })).json() as any
    expect(p1.scanned).toBe(1)
    expect(p1.processed).toBe(1)
    expect(p1.added).toBe(1)
    expect(p1.nextAfter).toBe(firstId)

    // Page 2 advances past firstId to secondId.
    const p2 = await (await call(JSON.stringify({ afterId: p1.nextAfter, limit: 1 }), { db, configured: 's', token: 's' })).json() as any
    expect(p2.scanned).toBe(1)
    expect(p2.processed).toBe(1)
    expect(p2.added).toBe(1)
    expect(p2.nextAfter).toBe(secondId)

    // Page 3 reaches unicodeId (skipping hiddenId) with broken ASSETS, surfacing an error instead of silent 0 errors.
    const p3 = await (await call(JSON.stringify({ afterId: p2.nextAfter, limit: 2 }), { db, configured: 's', token: 's', assets: brokenAssets })).json() as any
    expect(p3.scanned).toBe(1)
    expect(p3.nextAfter).toBeNull()
    expect(p3.errors).toHaveLength(1)
    expect(p3.errors[0].entryId).toBe(unicodeId)
    expect(p3.errors[0].message).toContain('Unihan asset read failed')
  } finally {
    globalThis.fetch = originalFetch
  }
})
