import { isDescription } from 'ids-input'
import { recordCode } from '$lib/code'
import { cleanIds } from '$lib/ids'
import {
  createAtlasClient,
  isOpenImageLicence,
  mapCropToSighting,
  selectCandidates,
  toCodePointSlug,
  type AtlasClient,
  type AtlasCropDetail,
  type AtlasSyncEnv,
} from './atlas-evidence'
import type { SightingFields } from './entries'

export type AtlasPrefill = {
  ids: string | null
  grapheme: string | null
  existingCode: string | null
  sighting: Partial<SightingFields> | null
  pictures: string[]
}

function cleanGrapheme(raw: string | null | undefined, ids: string | null): string | null {
  if (!raw) return null
  const value = raw.normalize('NFC').trim()
  const chars = [...value]
  if (chars.length !== 1 || value === ids) return null
  const cp = chars[0].codePointAt(0)!
  if ((cp >= 0x2ff0 && cp <= 0x2fff) || (cp >= 0xe000 && cp <= 0xf8ff) || cp >= 0xf0000) return null
  return value
}

function cropPictureUrl(detail: AtlasCropDetail, origin: string): string | null {
  if (!isOpenImageLicence(detail.licence)) return null
  const wantContext = detail.context !== false && detail.proxyable !== false && Boolean(detail.context_image)
  const path = wantContext ? detail.context_image : detail.image
  if (!path) return null
  try {
    const url = new URL(path, origin)
    if (url.origin !== new URL(origin).origin || !url.pathname.startsWith('/atlas/media/')) return null
    return url.href
  } catch {
    return null
  }
}

/**
 * Resolve Glyph Atlas prefill parameters (`?atlas_ids=`, `?atlas_crop=`, `?atlas_grapheme=`) for
 * `/[locale]/new`. Never throws on upstream errors so the submission form remains usable even if
 * Glyph Atlas is unreachable.
 */
export async function loadAtlasPrefill(
  db: D1Database,
  bindings: Pick<AtlasSyncEnv, 'ATLAS' | 'ATLAS_ORIGIN' | 'ATLAS_RATE_LIMIT_PASS'>,
  params: { ids?: string | null; crop?: string | null; grapheme?: string | null },
  clientOverride?: AtlasClient,
): Promise<AtlasPrefill | null> {
  const rawIds = params.ids?.trim() ?? ''
  const rawCrop = params.crop?.trim() ?? ''
  if (!rawIds && !rawCrop) return null

  let ids: string | null = null
  if (rawIds) {
    const cleaned = cleanIds(rawIds)
    if (cleaned && isDescription(cleaned)) ids = cleaned
  }

  const client = clientOverride ?? (bindings.ATLAS || bindings.ATLAS_ORIGIN
    ? createAtlasClient({
      origin: bindings.ATLAS_ORIGIN,
      service: bindings.ATLAS,
      pass: bindings.ATLAS_RATE_LIMIT_PASS,
    })
    : null)

  let detail: AtlasCropDetail | null = null
  if (client) {
    try {
      if (rawCrop && rawCrop.length <= 128) {
        const fetched = await client.getCrop(rawCrop)
        if (fetched && !fetched.withheld) detail = fetched
      } else if (ids) {
        const listed = await client.listCheckedCrops(toCodePointSlug(ids), { maxPages: 1 })
        const [picked] = selectCandidates(listed, { existingCrops: new Set(), existingBooks: new Set(), limit: 1 })
        if (picked) {
          const fetched = await client.getCrop(picked.id)
          if (fetched && !fetched.withheld) detail = { ...picked, ...fetched, id: fetched.id || picked.id }
        }
      }
    } catch {
      // Fall back gracefully to any IDS/grapheme already present in the query string.
    }
  }

  if (!ids && detail) {
    const candidate = cleanIds(detail.written_character ?? detail.label ?? '')
    if (candidate && isDescription(candidate)) ids = candidate
  }

  const grapheme = cleanGrapheme(params.grapheme, ids)
  const sighting = detail ? mapCropToSighting(detail, client?.origin) : null
  const picture = detail && client ? cropPictureUrl(detail, client.origin) : null
  const pictures = picture ? [picture] : []

  let existingCode: string | null = null
  if (ids) {
    const row = await db.prepare(
      `SELECT e.id
       FROM claims c
       JOIN entries e ON e.id = c.entry_id
       WHERE c.kind = 'ids' AND c.value = ? AND e.merged_into IS NULL AND e.hidden_at IS NULL
       ORDER BY e.id ASC
       LIMIT 1`,
    ).bind(ids).first<{ id: number }>()
    if (row) existingCode = recordCode(row.id)
  }

  if (!ids && !sighting) return null
  return { ids, grapheme, existingCode, sighting, pictures }
}
