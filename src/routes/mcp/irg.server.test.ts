import { afterEach, beforeEach, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { newClaim } from '$lib/claims'
import { createEntry, getEntry, type SightingFields } from '$lib/server/entries'
import { createPerson } from '$lib/server/people'
import { openTestDb } from '$lib/server/testdb'
import { clearUnihanCache } from '$lib/server/unihan'
import { handle } from '../../hooks.server'
import { hashHex } from '$lib/server/image'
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

async function importClient(db: D1Database) {
  const token = 'a'.repeat(64)
  const at = new Date().toISOString()
  const commander = await createPerson(db, 'moderator', 'Operator')
  await db.prepare("INSERT INTO agent_clients(id, name, redirect_uris, created_at) VALUES('client','Importer','[]',?)").bind(at).run()
  await db.prepare("INSERT INTO agent_tokens(token_hash, client, person, created_at) VALUES(?, 'client', ?, ?)").bind(await hashHex(token), commander.id, at).run()
  async function call(args: Record<string, unknown>, options: { assets?: Fetcher; paused?: string; anonymous?: boolean } = {}) {
    const request = new Request('https://example.test/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(options.anonymous ? {} : { authorization: `Bearer ${token}` }) },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'import_irg_evidence', arguments: args } }),
    })
    const event = {
      request, url: new URL(request.url), route: { id: '/mcp' }, params: {}, locals: {}, cookies: { get: () => undefined },
      platform: { env: { DB: db, ASSETS: options.assets ?? okAssets, WRITES_PAUSED: options.paused } },
    }
    const response = await handle({ event, resolve: (resolved: any) => POST(resolved) } as any)
    const { result, error } = await response.json() as any
    if (error) throw new Error(error.message)
    if (result.isError) throw new Error(result.content[0].text)
    return JSON.parse(result.content[0].text)
  }
  async function promote() {
    await db.prepare("UPDATE people SET role = 'moderator' WHERE id = ?").bind(commander.id).run()
  }
  return { commander, promote, call }
}

const agent = { harness: 'Importer', model: 'Fixture' }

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

test('IRG imports require moderator OAuth, respect a write freeze and record the authorized agent', async () => {
  const { db } = openTestDb()
  const person = await createPerson(db, null, 'Recorder')
  const entryId = await createEntry(
    db,
    { description: null, radical: null, strokes: null, claims: [newClaim('ids', '⿰右百'), newClaim('encoding', 'U+323B5', { charset: 'unicode' })] },
    baseSighting,
    [],
    { actor: person.id, ip: null },
  )

  const { call, promote, commander } = await importClient(db)
  const write = { entry_id: entryId, dry_run: false, agent }
  await expect(call(write, { anonymous: true })).rejects.toThrow('Authentication required')
  await expect(call(write)).rejects.toThrow('moderator')
  await promote()
  await expect(call(write, { paused: '1' })).rejects.toThrow()
  for (const invalid of [
    { entry_id: 0 }, { entry_id: undefined }, { after_id: -1 }, { limit: 51 }, { max_per_entry: 0 },
    { max_per_entry: 999 }, { dry_run: 'true' }, { dry_run: undefined }, { agent: undefined },
    { agent: { harness: {}, model: 'fixture' } }, { after_id: 1 },
  ]) await expect(call({ ...write, ...invalid })).rejects.toThrow()

  const originalFetch = globalThis.fetch
  globalThis.fetch = (async () => new Response(sampleHtml('00010', 'GZ-0381601'), { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })) as unknown as typeof fetch
  try {
    const dry = await call({ entry_id: entryId, dry_run: true })
    expect(dry.processed).toBe(1)
    expect(dry.added).toBe(1)
    expect((await getEntry(db, entryId))!.sightings).toHaveLength(1)
    expect(await db.prepare('SELECT * FROM people WHERE agent = 1').first()).toBeNull()

    const batch = await call({ ...write, commander: person.id })
    expect(batch.processed).toBe(1)
    expect(batch.added).toBe(1)
    expect(batch.results[0].refs).toEqual(['GZ-0381601'])
    expect((await getEntry(db, entryId))!.sightings).toHaveLength(2)
    expect(await db.prepare(`
      SELECT p.name, p.agent_model, p.merged_into, p.agent, r.agent AS flagged
      FROM sightings s JOIN revisions r ON r.sighting_id = s.id AND r.actor = s.created_by
      JOIN people p ON p.id = r.actor WHERE r.entry_id = ? AND p.agent = 1
    `).bind(entryId).first()).toEqual({ name: agent.harness, agent_model: agent.model, merged_into: commander.id, agent: 1, flagged: 1 })
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('IRG import paginates with afterId/nextAfter, skips hidden entries, and reports Unihan asset failures', async () => {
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
    const { call, promote } = await importClient(db)
    await promote()
    const write = { agent, dry_run: false }
    const hiddenBody = await call({ ...write, entry_id: hiddenId })
    expect(hiddenBody.added).toBe(0)
    expect(hiddenBody.results[0].targets).toBe(0)

    // Page 1 of exact size 1 returns nextAfter = firstId.
    const p1 = await call({ ...write, after_id: 0, limit: 1 })
    expect(p1.scanned).toBe(1)
    expect(p1.processed).toBe(1)
    expect(p1.added).toBe(1)
    expect(p1.nextAfter).toBe(firstId)

    // Page 2 advances past firstId to secondId.
    const p2 = await call({ ...write, after_id: p1.nextAfter, limit: 1 })
    expect(p2.scanned).toBe(1)
    expect(p2.processed).toBe(1)
    expect(p2.added).toBe(1)
    expect(p2.nextAfter).toBe(secondId)

    // Page 3 reaches unicodeId (skipping hiddenId) with broken ASSETS, surfacing an error instead of silent 0 errors.
    const p3 = await call({ ...write, after_id: p2.nextAfter, limit: 2 }, { assets: brokenAssets })
    expect(p3.scanned).toBe(1)
    expect(p3.nextAfter).toBeNull()
    expect(p3.errors).toHaveLength(1)
    expect(p3.errors[0].entryId).toBe(unicodeId)
    expect(p3.errors[0].message).toContain('Unihan asset read failed')
  } finally {
    globalThis.fetch = originalFetch
  }
})
