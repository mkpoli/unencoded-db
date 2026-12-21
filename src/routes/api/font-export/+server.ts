import { json } from '@sveltejs/kit'
import { composerBrowserUrl, composerDrawing, GLYPH_STYLES } from '$lib/composer'
import { FONT_BUNDLE_KEY, type FontBundle } from '$lib/font-preview'
import { env } from '$lib/server/guard'
import type { RequestHandler } from './$types'

export const GET: RequestHandler = async event => {
  const bindings = env(event)
  const [{ results: records }, head] = await Promise.all([
    bindings.DB.prepare(
      `SELECT e.id, e.ids, e.layout, e.cover_key,
        (SELECT s.id FROM sighting_media x INDEXED BY sighting_media_by_thumb
         JOIN sightings s ON s.id = x.sighting_id
         WHERE x.thumb_key = e.cover_key AND s.entry_id = e.id AND s.hidden_at IS NULL
           AND json_array_length(x.box) > 0 ORDER BY s.id LIMIT 1) AS marked_sighting
       FROM entries e INDEXED BY entries_live_export
       WHERE e.hidden_at IS NULL AND e.merged_into IS NULL ORDER BY e.id`
    ).all(),
    bindings.MEDIA?.head?.(FONT_BUNDLE_KEY).catch(() => null) ?? Promise.resolve(null),
  ])
  const styles = GLYPH_STYLES.map(style => {
    const version = composerDrawing(style), adjustedVersion = composerDrawing(style, true)
    return { style, version, ...(adjustedVersion !== version && { adjustedVersion }), source: composerBrowserUrl(style, event.url?.origin) }
  })
  const bundle: FontBundle | null = head ? { url: '/api/font-export/bundle', size: head.size, uploaded: head.uploaded.toISOString() } : null
  return json({ records, styles, bundle }, { headers: { 'cache-control': 'no-store' } })
}
