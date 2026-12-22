import { invalidateAll } from '$app/navigation'
import { thumbnail, type Box } from '$lib/picture'
import type { StoredImage } from '$lib/server/entries'
import { media } from '$lib/t'

export type SaveMarksResult =
  | { ok: true; rev: number; picture: StoredImage }
  | { ok: false; error: string }

/** Regenerate the thumbnail for updated crop boxes and persist them to the sighting. */
export async function saveSightingMarks(
  sightingId: number,
  rev: number,
  position: number,
  picture: StoredImage,
  boxes: readonly Box[],
): Promise<SaveMarksResult> {
  let thumb: File
  try {
    const response = await fetch(media(picture.image_key))
    if (!response.ok) return { ok: false, error: 'image' }
    const bitmap = await createImageBitmap(await response.blob())
    try {
      thumb = await thumbnail(bitmap, boxes[0] ?? null)
    } finally {
      bitmap.close()
    }
  } catch {
    return { ok: false, error: 'image' }
  }

  const form = new FormData()
  form.set('rev', String(rev))
  form.set('position', String(position))
  form.set('image_key', picture.image_key)
  form.set('box', boxes.length ? JSON.stringify(boxes) : '')
  form.set('thumb', thumb)

  let res: Response
  try {
    res = await fetch(`/api/sightings/${sightingId}/marks`, { method: 'POST', body: form })
  } catch {
    return { ok: false, error: 'network' }
  }

  let data: { ok?: boolean; rev?: number; picture?: StoredImage; error?: string; message?: string } | null = null
  try {
    data = await res.json()
  } catch { /* non-JSON error */ }

  if (!res.ok || !data?.ok || !data.picture || typeof data.rev !== 'number') {
    const fallback = res.status === 409 ? 'conflict' : res.status === 429 ? 'slow' : res.status === 503 ? 'paused' : res.status === 403 && data?.message === 'banned' ? 'banned' : 'image'
    return { ok: false, error: data?.error ?? (data?.message && ['banned', 'paused', 'slow'].includes(data.message) ? data.message : fallback) }
  }

  await invalidateAll()
  return { ok: true, rev: data.rev, picture: data.picture }
}
