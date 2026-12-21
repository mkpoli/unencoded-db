import { describe, expect, test } from 'bun:test'
import { GET } from '../../routes/api/tile-cuts/+server'
import { openTestDb } from './testdb'
import { moreTileCuts, moreTileCutsStatement, TILE_CROPPED_CAP, TILE_CUTS_MAX, TILE_CUTS_MORE_LIMIT, TILE_UNCROPPED_CAP, tileCutCountsStatement, tileCuts, tileCutsStatement } from './tile-cuts'

describe('tileCuts', () => {
  test('uses only indexes with no table scan or temp B-tree for initial, uncropped-count and more queries', async () => {
    const { db, raw } = openTestDb()
    const initialPlan = (raw.query(`EXPLAIN QUERY PLAN SELECT s.entry_id, s.id AS sighting_id, x.position, x.image_key, x.image_w, x.image_h, x.thumb_key, x.box
      FROM json_each('[1,2]') j
      JOIN sightings s ON s.id IN (
        SELECT id FROM sightings
        WHERE entry_id = j.value AND hidden_at IS NULL
          AND EXISTS (
            SELECT 1 FROM sighting_media m
            WHERE m.sighting_id = sightings.id AND m.position = 0
              AND m.box IS NOT NULL AND m.box != '' AND m.box != '[]'
          )
        ORDER BY id LIMIT ${TILE_CUTS_MAX + 1}
      )
      JOIN sighting_media x ON x.sighting_id = s.id AND x.position = 0`).all() as { detail: string }[])
      .map(r => r.detail).join('\n')
    expect(initialPlan).not.toMatch(/SCAN (?:sightings|sighting_media|entries)\b/)
    expect(initialPlan).not.toContain('USE TEMP B-TREE')
    expect(initialPlan).toContain('sightings_visible_export')

    const countsPlan = (raw.query(`EXPLAIN QUERY PLAN SELECT j.value AS entry_id, (
        SELECT COALESCE(SUM(CASE WHEN json_valid(box) AND json_type(box) = 'array' THEN json_array_length(box) ELSE 0 END), 0)
        FROM (
          SELECT m.box FROM sightings s
          JOIN sighting_media m ON m.sighting_id = s.id AND m.position = 0
          WHERE s.entry_id = j.value AND s.hidden_at IS NULL
            AND m.box IS NOT NULL AND m.box != '' AND m.box != '[]'
          ORDER BY s.id
          LIMIT ${TILE_CROPPED_CAP + TILE_CUTS_MAX}
        )
      ) AS cropped, (
        SELECT COUNT(*) FROM (
          SELECT 1 FROM sightings s
          JOIN sighting_media m ON m.sighting_id = s.id AND m.position = 0
          WHERE s.entry_id = j.value AND s.hidden_at IS NULL
            AND (m.box IS NULL OR m.box = '' OR m.box = '[]')
          ORDER BY s.id
          LIMIT ${TILE_UNCROPPED_CAP + 1}
        )
      ) AS uncropped
      FROM json_each('[1,2]') j`).all() as { detail: string }[])
      .map(r => r.detail).join('\n')
    expect(countsPlan).not.toMatch(/SCAN (?:sightings|sighting_media|entries)\b/)
    expect(countsPlan).not.toContain('USE TEMP B-TREE')
    expect(countsPlan).toContain('sightings_visible_export')

    const morePlan = (raw.query(`EXPLAIN QUERY PLAN SELECT s.id AS sighting_id, x.position, x.image_key, x.image_w, x.image_h, x.thumb_key, x.box
      FROM sightings s
      JOIN sighting_media x ON x.sighting_id = s.id AND x.position = 0
      WHERE s.entry_id = 1 AND s.hidden_at IS NULL AND s.id > 0
        AND x.box IS NOT NULL AND x.box != '' AND x.box != '[]'
        AND EXISTS (SELECT 1 FROM entries e WHERE e.id = s.entry_id AND e.hidden_at IS NULL AND e.merged_into IS NULL)
      ORDER BY s.id
      LIMIT ${TILE_CUTS_MORE_LIMIT + 1}`).all() as { detail: string }[])
      .map(r => r.detail).join('\n')
    expect(morePlan).not.toMatch(/SCAN (?:sightings|sighting_media|entries)\b/)
    expect(morePlan).not.toContain('USE TEMP B-TREE')
    expect(morePlan).toContain('sightings_visible_export')

    const moreUncroppedPlan = (raw.query(`EXPLAIN QUERY PLAN SELECT s.id AS sighting_id, x.position, x.image_key, x.image_w, x.image_h, x.thumb_key, x.box
      FROM sightings s
      JOIN sighting_media x ON x.sighting_id = s.id AND x.position = 0
      WHERE s.entry_id = 1 AND s.hidden_at IS NULL AND s.id > 0
        AND (x.box IS NULL OR x.box = '' OR x.box = '[]')
        AND EXISTS (SELECT 1 FROM entries e WHERE e.id = s.entry_id AND e.hidden_at IS NULL AND e.merged_into IS NULL)
      ORDER BY s.id
      LIMIT ${TILE_CUTS_MORE_LIMIT + 1}`).all() as { detail: string }[])
      .map(r => r.detail).join('\n')
    expect(moreUncroppedPlan).not.toMatch(/SCAN (?:sightings|sighting_media|entries)\b/)
    expect(moreUncroppedPlan).not.toContain('USE TEMP B-TREE')
    expect(moreUncroppedPlan).toContain('sightings_visible_export')

    expect(await tileCutsStatement(db, [1, 2]).all()).toBeTruthy()
    expect(await tileCutCountsStatement(db, [1, 2]).all()).toBeTruthy()
    expect(await moreTileCutsStatement(db, 1, { sightingId: 0, boxOffset: 0 }).all()).toBeTruthy()
    expect(await moreTileCutsStatement(db, 1, { sightingId: 0, boxOffset: 0 }, TILE_CUTS_MORE_LIMIT, 'uncropped').all()).toBeTruthy()
  })

  test('returns only cropped cuts per entry with uncropped count and lossless cursor pagination', async () => {
    const { db, raw } = openTestDb()
    raw.exec(`
      INSERT INTO people (id, name, created_at) VALUES ('p1', 'Tester', '2026-01-01T00:00:00Z');
      INSERT INTO entries (id, rev, ids, cover_key, sightings, created_by, created_at, updated_at)
      VALUES (1, 1, '⿰木圭', 't1.png', 7, 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
             (2, 1, '⿰木木', NULL, 1, 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
             (3, 1, '⿰木土', 'u1.png', 2, 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      INSERT INTO sightings (id, entry_id, first_entry, rev, place, created_by, created_at, updated_at) VALUES
        (1, 1, 1, 1, 'A', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (2, 1, 1, 1, 'B', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (3, 1, 1, 1, 'C', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (4, 1, 1, 1, 'D', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (5, 1, 1, 1, 'E', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (6, 1, 1, 1, 'F', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (7, 1, 1, 1, 'G', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (8, 3, 3, 1, 'U1', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (9, 3, 3, 1, 'U2', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      INSERT INTO sighting_media (sighting_id, position, image_key, image_type, image_w, image_h, thumb_key, box) VALUES
        (1, 0, 'p1.png', 'image/png', 600, 400, 't1.png', '[[10,20,80,80],[200,100,90,90]]'),
        (2, 0, 'p2.png', 'image/png', 500, 300, 'p2.png', '[[50,60,70,70]]'),
        (3, 0, 'p3.png', 'image/png', 100, 100, 'p3.png', NULL),
        (4, 0, 'p4.png', 'image/png', 400, 400, 'p4.png', '[[10,10,50,50]]'),
        (5, 0, 'p5.png', 'image/png', 100, 100, 'p5.png', '[]'),
        (6, 0, 'p6.png', 'image/png', 400, 400, 'p6.png', '[[20,20,60,60]]'),
        (7, 0, 'p7.png', 'image/png', 400, 400, 'p7.png', '[[30,30,60,60]]'),
        (8, 0, 'u1.png', 'image/png', 100, 100, 'u1.png', NULL),
        (9, 0, 'u2.png', 'image/png', 100, 100, 'u2.png', NULL);
    `)

    const cuts = await tileCuts(db, [
      { id: 1, cover_key: 't1.png' },
      { id: 2, cover_key: null },
      { id: 3, cover_key: 'u1.png' },
    ])
    expect(cuts[2]).toBeUndefined()
    // Entry 1: 4 cropped cuts shown (p1 box 0, p1 box 1, p2, p4), 6 cropped total (p6, p7), hasMore=true, uncropped=2 (p3, p5).
    expect(cuts[1].items).toHaveLength(TILE_CUTS_MAX)
    expect(cuts[1].hasMore).toBe(true)
    expect(cuts[1].nextAfter).toBe('4')
    expect(cuts[1].cropped).toBe(6)
    expect(cuts[1].uncropped).toBe(2)
    expect(cuts[1].items[0]).toMatchObject({ srcKey: 't1.png', crop: null })
    expect(cuts[1].items[1]).toMatchObject({ srcKey: 'p1.png', crop: { x: 200, y: 100, w: 90, h: 90, imageW: 600, imageH: 400 } })
    expect(cuts[1].items[2]).toMatchObject({ srcKey: 'p2.png', crop: { x: 50, y: 60, w: 70, h: 70, imageW: 500, imageH: 300 } })
    expect(cuts[1].items[3]).toMatchObject({ srcKey: 'p4.png', crop: { x: 10, y: 10, w: 50, h: 50, imageW: 400, imageH: 400 } })

    // Entry 3: no cropped cuts, only 2 uncropped images.
    expect(cuts[3]).toEqual({ items: [], hasMore: false, nextAfter: null, uncropped: 2 })

    const more = await moreTileCuts(db, 1, cuts[1].nextAfter!)
    expect(more.hasMore).toBe(false)
    expect(more.nextAfter).toBeNull()
    expect(more.items.map(c => c.srcKey)).toEqual(['p6.png', 'p7.png'])

    // Small page limit=1 advances cleanly through multi-box sightings without repeating box 0.
    const box0 = await moreTileCuts(db, 1, '0', 1)
    expect(box0).toMatchObject({ items: [{ srcKey: 't1.png' }], hasMore: true, nextAfter: '1:1' })
    const box1 = await moreTileCuts(db, 1, box0.nextAfter!, 1)
    expect(box1).toMatchObject({ items: [{ srcKey: 'p1.png' }], hasMore: true, nextAfter: '1' })
    const nextSighting = await moreTileCuts(db, 1, box1.nextAfter!, 1)
    expect(nextSighting).toMatchObject({ items: [{ srcKey: 'p2.png' }], hasMore: true, nextAfter: '2' })
  })

  test('skips text-only and uncropped sightings so they do not consume the cropped media limit', async () => {
    const { db, raw } = openTestDb()
    raw.exec(`
      INSERT INTO people (id, name, created_at) VALUES ('p1', 'Tester', '2026-01-01T00:00:00Z');
      INSERT INTO entries (id, rev, ids, cover_key, sightings, created_by, created_at, updated_at)
      VALUES (1, 1, '⿰木圭', 'img5.png', 6, 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      INSERT INTO sightings (id, entry_id, first_entry, rev, place, created_by, created_at, updated_at) VALUES
        (1, 1, 1, 1, 'Text 1', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (2, 1, 1, 1, 'Uncropped 2', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (3, 1, 1, 1, 'Uncropped 3', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (4, 1, 1, 1, 'Text 4', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (5, 1, 1, 1, 'Crop 5', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (6, 1, 1, 1, 'Crop 6', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      INSERT INTO sighting_media (sighting_id, position, image_key, image_type, image_w, image_h, thumb_key, box) VALUES
        (2, 0, 'u2.png', 'image/png', 100, 100, 'u2.png', NULL),
        (3, 0, 'u3.png', 'image/png', 100, 100, 'u3.png', NULL),
        (5, 0, 'img5.png', 'image/png', 100, 100, 'img5.png', '[[10,10,40,40]]'),
        (6, 0, 'img6.png', 'image/png', 100, 100, 'img6.png', '[[10,10,40,40]]');
    `)
    const cuts = await tileCuts(db, [{ id: 1, cover_key: 'img5.png' }])
    expect(cuts[1].hasMore).toBe(false)
    expect(cuts[1].cropped).toBe(2)
    expect(cuts[1].uncropped).toBe(2)
    expect(cuts[1].items.map(c => c.srcKey)).toEqual(['img5.png', 'img6.png'])
  })

  test('GET /api/tile-cuts validates params, returns only cropped cuts, and omits hidden entries', async () => {
    const { db, raw } = openTestDb()
    raw.exec(`
      INSERT INTO people (id, name, created_at) VALUES ('p1', 'Tester', '2026-01-01T00:00:00Z');
      INSERT INTO entries (id, rev, ids, cover_key, sightings, hidden_at, created_by, created_at, updated_at)
      VALUES (1, 1, '⿰木圭', 'img1.png', 2, NULL, 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
             (2, 1, '⿰木木', 'img2.png', 1, '2026-01-02T00:00:00Z', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      INSERT INTO sightings (id, entry_id, first_entry, rev, place, created_by, created_at, updated_at) VALUES
        (1, 1, 1, 1, 'Visible Cropped', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (3, 1, 1, 1, 'Visible Uncropped', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (2, 2, 2, 1, 'Hidden', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      INSERT INTO sighting_media (sighting_id, position, image_key, image_type, image_w, image_h, thumb_key, box) VALUES
        (1, 0, 'img1.png', 'image/png', 100, 100, 'img1.png', '[[5,5,40,40]]'),
        (3, 0, 'img3.png', 'image/png', 100, 100, 'img3.png', NULL),
        (2, 0, 'img2.png', 'image/png', 100, 100, 'img2.png', '[[5,5,40,40]]');
    `)
    const call = (query: string) => GET({ url: new URL(`https://example.test/api/tile-cuts${query}`), platform: { env: { DB: db } } } as any)
    expect((await call('')).status).toBe(400)
    expect((await call('?entry=0')).status).toBe(400)
    expect((await call('?entry=1&after=-1')).status).toBe(400)

    const ok = await call('?entry=1&after=0')
    expect(ok.status).toBe(200)
    expect(await ok.json()).toMatchObject({ items: [{ srcKey: 'img1.png' }], hasMore: false, nextAfter: null })

    const uncropped = await call('?entry=1&after=0&kind=uncropped')
    expect(uncropped.status).toBe(200)
    expect(await uncropped.json()).toMatchObject({ items: [{ srcKey: 'img3.png', crop: null }], hasMore: false, nextAfter: null })

    expect((await call('?entry=1&after=0&kind=bogus')).status).toBe(400)

    const hidden = await call('?entry=2&after=0')
    expect(hidden.status).toBe(200)
    expect(await hidden.json()).toEqual({ items: [], hasMore: false, nextAfter: null })
  })
})
