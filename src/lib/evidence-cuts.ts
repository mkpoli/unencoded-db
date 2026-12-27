import { boxesOf, type Box } from './picture'
import type { Sighting, StoredImage } from './server/entries'

export type CutCrop = {
  x: number
  y: number
  w: number
  h: number
  imageW: number
  imageH: number
}

export type EvidenceCut = {
  /** Stable key across sighting, picture, and mark index (never image_key alone). */
  key: string
  sightingId: number
  pictureIndex: number
  /** Index into `pictures` for opening the full-viewport lightbox on that image. */
  lightboxIndex: number
  boxIndex: number
  /** Storage key passed to `media(...)` — pre-cropped `thumb_key` when available, otherwise `image_key`. */
  srcKey: string
  /** Non-null when rendering a client-side crop from `image_key`. */
  crop: CutCrop | null
  picture: StoredImage
  label: string
  date: string | null
}

export type EvidencePictureEntry = {
  picture: StoredImage
  sighting: Sighting
  position: number
}

export type EvidenceCutsData = {
  cuts: EvidenceCut[]
  pictures: EvidencePictureEntry[]
}

export function clampCrop(box: Box, imageW: number, imageH: number): CutCrop | null {
  if (!(imageW > 0 && imageH > 0)) return null
  const x = Math.max(0, Math.min(box[0], imageW))
  const y = Math.max(0, Math.min(box[1], imageH))
  const w = Math.min(box[2], imageW - x)
  const h = Math.min(box[3], imageH - y)
  if (!(w > 0 && h > 0)) return null
  return { x, y, w, h, imageW, imageH }
}

/** Collect every attested character cut from a record's sightings in display order. */
export function extractEvidenceCuts(sightings: readonly Sighting[]): EvidenceCutsData {
  const cuts: EvidenceCut[] = []
  const pictures: EvidencePictureEntry[] = []

  for (const sighting of sightings) {
    const label = sighting.title?.trim() || sighting.place?.trim() || `#${sighting.id}`
    const date = sighting.original_date?.trim() || sighting.report_date?.trim() || null

    for (let position = 0; position < sighting.media.length; position++) {
      const picture = sighting.media[position]
      const lightboxIndex = pictures.length
      pictures.push({ picture, sighting, position })

      const boxes = boxesOf(picture.box)
      if (boxes.length > 0) {
        for (let boxIndex = 0; boxIndex < boxes.length; boxIndex++) {
          const useThumb = boxIndex === 0 && picture.thumb_key !== picture.image_key
          const crop = useThumb ? null : clampCrop(boxes[boxIndex], picture.image_w, picture.image_h)
          const srcKey = useThumb || !crop ? picture.thumb_key : picture.image_key
          cuts.push({
            key: `${sighting.id}:${position}:${boxIndex}:${srcKey}`,
            sightingId: sighting.id,
            pictureIndex: position,
            lightboxIndex,
            boxIndex,
            srcKey,
            crop,
            picture,
            label,
            date,
          })
        }
      } else {
        cuts.push({
          key: `${sighting.id}:${position}:0:${picture.thumb_key}`,
          sightingId: sighting.id,
          pictureIndex: position,
          lightboxIndex,
          boxIndex: 0,
          srcKey: picture.thumb_key,
          crop: null,
          picture,
          label,
          date,
        })
      }
    }
  }

  return { cuts, pictures }
}
