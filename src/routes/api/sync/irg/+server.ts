import { error, json } from '@sveltejs/kit'
import { SIGHTINGS_MAX } from '$lib/server/entries'
import { env } from '$lib/server/guard'
import { notifyIndexNow } from '$lib/server/indexnow'
import { IRG_ORT_BATCH_DEFAULT, IRG_ORT_BATCH_MAX, IRG_ORT_SIGHTINGS_MAX, syncOrtBatch } from '$lib/server/irg-ort-sync'
import type { RequestHandler } from './$types'

function extractBearer(request: Request): string | null {
  const match = /^Bearer +(\S+)$/i.exec(request.headers.get('authorization')?.trim() ?? '')
  return match ? match[1] : null
}

function sameSecret(sent: string | null, expected: string | undefined): boolean {
  if (!sent || !expected || sent.length !== expected.length) return false
  let diff = 0
  for (let i = 0; i < sent.length; i++) diff |= sent.charCodeAt(i) ^ expected.charCodeAt(i)
  return diff === 0
}

function boundedInt(value: unknown, min: number, max: number): number | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) return undefined
  return value
}

export const POST: RequestHandler = async (event) => {
  const bindings = env(event)
  if (!bindings.IRG_SYNC_TOKEN) error(404)
  if (!sameSecret(extractBearer(event.request), bindings.IRG_SYNC_TOKEN)) {
    return json({ error: 'unauthorized' }, { status: 401, headers: { 'cache-control': 'no-store' } })
  }
  if (bindings.WRITES_PAUSED === '1') {
    return json({ error: 'paused' }, { status: 503, headers: { 'cache-control': 'no-store' } })
  }

  let body: Record<string, unknown> = {}
  const text = (await event.request.text()).trim()
  if (text) {
    let parsed: unknown
    try { parsed = JSON.parse(text) } catch { return json({ error: 'invalid_json' }, { status: 400 }) }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return json({ error: 'invalid_body' }, { status: 400 })
    body = parsed as Record<string, unknown>
  }

  const entryId = body.entryId === undefined ? undefined : boundedInt(body.entryId, 1, Number.MAX_SAFE_INTEGER)
  if (body.entryId !== undefined && entryId === undefined) return json({ error: 'invalid_entryId' }, { status: 400 })
  const afterId = body.afterId === undefined ? 0 : boundedInt(body.afterId, 0, Number.MAX_SAFE_INTEGER)
  if (afterId === undefined) return json({ error: 'invalid_afterId' }, { status: 400 })
  const limit = body.limit === undefined ? IRG_ORT_BATCH_DEFAULT : boundedInt(body.limit, 1, IRG_ORT_BATCH_MAX)
  if (limit === undefined) return json({ error: 'invalid_limit' }, { status: 400 })
  const maxPerEntry = body.maxPerEntry === undefined ? IRG_ORT_SIGHTINGS_MAX : boundedInt(body.maxPerEntry, 1, SIGHTINGS_MAX)
  if (maxPerEntry === undefined) return json({ error: 'invalid_maxPerEntry' }, { status: 400 })
  if (body.dryRun !== undefined && typeof body.dryRun !== 'boolean') {
    return json({ error: 'invalid_dryRun' }, { status: 400 })
  }
  const dryRun = body.dryRun ?? false

  const result = await syncOrtBatch(
    { DB: bindings.DB, ASSETS: bindings.ASSETS, origin: event.url.origin },
    { entryId, afterId, limit, maxPerEntry, dryRun },
  )

  if (!dryRun) {
    const changed = result.results.filter(item => item.added > 0).map(item => item.entryId)
    if (changed.length) notifyIndexNow(event, { entries: changed })
  }

  return json(result, { headers: { 'cache-control': 'no-store' } })
}
