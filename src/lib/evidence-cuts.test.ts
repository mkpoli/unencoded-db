import { describe, expect, test } from 'bun:test'
import { clampCrop, extractEvidenceCuts } from './evidence-cuts'
import type { Sighting, StoredImage } from './server/entries'

function makeSighting(overrides: Partial<Sighting> & { id: number; media: StoredImage[] }): Sighting {
  return {
    entry_id: 1,
    first_entry: 1,
    rev: 1,
    place: '',
    url: null,
    title: null,
    author: null,
    publisher: null,
    report_date: null,
    container: null,
    source_kind: null,
    publication_kind: null,
    volume: null,
    number: null,
    vias: [],
    closeness: null,
    original_date: null,
    page: null,
    contexts: null,
    style: null,
    types: null,
    quotes: null,
    note: null,
    lat: null,
    lng: null,
    location: null,
    source_id: null,
    cites: [],
    cited_by: [],
    created_by: 'u1',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    hidden_at: null,
    removed_by: null,
    by_name: undefined,
    by_agent: null,
    by_model: null,
    ...overrides,
  }
}

describe('clampCrop', () => {
  test('clamps coordinates to image bounds and rejects degenerate boxes', () => {
    expect(clampCrop([10, 20, 50, 60], 200, 100)).toEqual({ x: 10, y: 20, w: 50, h: 60, imageW: 200, imageH: 100 })
    expect(clampCrop([-10, 90, 50, 40], 200, 100)).toEqual({ x: 0, y: 90, w: 50, h: 10, imageW: 200, imageH: 100 })
    expect(clampCrop([10, 20, 0, 50], 200, 100)).toBeNull()
    expect(clampCrop([10, 20, 50, 50], 0, 100)).toBeNull()
  })
})

describe('extractEvidenceCuts', () => {
  test('uses pre-cropped thumb for first mark and client-side crop for additional marks', () => {
    const picture: StoredImage = {
      image_key: 'page.webp',
      image_type: 'image/webp',
      image_w: 1000,
      image_h: 800,
      thumb_key: 'page-thumb.webp',
      box: JSON.stringify([[100, 200, 80, 90], [400, 150, 120, 110]]),
    }
    const { cuts, pictures } = extractEvidenceCuts([
      makeSighting({ id: 5, title: '康熙字典', place: 'p.12', original_date: '1716', report_date: '2025', media: [picture] }),
    ])

    expect(pictures).toHaveLength(1)
    expect(cuts).toHaveLength(2)
    expect(cuts[0]).toMatchObject({
      sightingId: 5,
      pictureIndex: 0,
      lightboxIndex: 0,
      boxIndex: 0,
      srcKey: 'page-thumb.webp',
      crop: null,
      label: '康熙字典',
      date: '1716',
    })
    expect(cuts[1]).toMatchObject({
      sightingId: 5,
      pictureIndex: 0,
      lightboxIndex: 0,
      boxIndex: 1,
      srcKey: 'page.webp',
      crop: { x: 400, y: 150, w: 120, h: 110, imageW: 1000, imageH: 800 },
      label: '康熙字典',
      date: '1716',
    })
    expect(cuts[0].key).not.toBe(cuts[1].key)
  })

  test('crops first box from image_key when thumb_key equals image_key (e.g. MCP uploads)', () => {
    const picture: StoredImage = {
      image_key: 'scan.jpg',
      image_type: 'image/jpeg',
      image_w: 600,
      image_h: 900,
      thumb_key: 'scan.jpg',
      box: JSON.stringify([[50, 60, 100, 120]]),
    }
    const { cuts } = extractEvidenceCuts([
      makeSighting({ id: 9, place: 'Field note', report_date: '2026-03', media: [picture] }),
    ])

    expect(cuts).toHaveLength(1)
    expect(cuts[0]).toMatchObject({
      srcKey: 'scan.jpg',
      crop: { x: 50, y: 60, w: 100, h: 120, imageW: 600, imageH: 900 },
      label: 'Field note',
      date: '2026-03',
    })
  })

  test('falls back to thumb_key for unmarked pictures and produces unique keys across shared images', () => {
    const shared: StoredImage = {
      image_key: 'shared.webp',
      image_type: 'image/webp',
      image_w: 400,
      image_h: 400,
      thumb_key: 'shared.webp',
      box: null,
    }
    const { cuts, pictures } = extractEvidenceCuts([
      makeSighting({ id: 1, media: [shared] }),
      makeSighting({ id: 2, media: [shared] }),
    ])

    expect(pictures).toHaveLength(2)
    expect(cuts).toHaveLength(2)
    expect(cuts[0]).toMatchObject({ sightingId: 1, lightboxIndex: 0, crop: null, label: '#1', date: null })
    expect(cuts[1]).toMatchObject({ sightingId: 2, lightboxIndex: 1, crop: null, label: '#2', date: null })
    expect(cuts[0].key).not.toBe(cuts[1].key)
  })
})
