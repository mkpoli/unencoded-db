import { describe, expect, test } from 'bun:test'
import { GET } from '../../routes/api/tile-cuts/+server'
import { openTestDb } from './testdb'
import { moreTileCuts, moreTileCutsStatement, TILE_CUTS_MAX, TILE_CUTS_MORE_LIMIT, tileCuts, tileCutsStatement } from './tile-cuts'

describe('tileCuts', () => {
  test('uses only indexes with no table scan or temp B-tree for initial and more queries', async () => {
    const { db, raw } = openTestDb()
    const initialPlan = (raw.query(`EXPLAIN QUERY PLAN SELECT s.entry_id, s.id AS sighting_id, x.position, x.image_key, x.image_w, x.image_h, x.thumb_key, x.box
      FROM json_each('[1,2]') j
      JOIN sightings s ON s.id IN (
        SELECT id FROM sightings
        WHERE entry_id = j.value AND hidden_at IS NULL
          AND EXISTS (SELECT 1 FROM sighting_media m WHERE m.sighting_id = sightings.id AND m.position = 0)
        ORDER BY id LIMIT ${TILE_CUTS_MAX + 1}
      )
      JOIN sighting_media x ON x.sighting_id = s.id AND x.position = 0`).all() as { detail: string }[])
      .map(r => r.detail).join('\n')
    expect(initialPlan).not.toMatch(/SCAN (?:sightings|sighting_media|entries)\b/)
    expect(initialPlan).not.toContain('USE TEMP B-TREE')
    expect(initialPlan).toContain('sightings_visible_export')

    const morePlan = (raw.query(`EXPLAIN QUERY PLAN SELECT s.id AS sighting_id, x.position, x.image_key, x.image_w, x.image_h, x.thumb_key, x.box
      FROM sightings s
      JOIN sighting_media x ON x.sighting_id = s.id AND x.position = 0
      WHERE s.entry_id = 1 AND s.hidden_at IS NULL AND s.id > 0
        AND EXISTS (SELECT 1 FROM entries e WHERE e.id = s.entry_id AND e.hidden_at IS NULL AND e.merged_into IS NULL)
      ORDER BY s.id
      LIMIT ${TILE_CUTS_MORE_LIMIT + 1}`).all() as { detail: string }[])
      .map(r => r.detail).join('\n')
    expect(morePlan).not.toMatch(/SCAN (?:sightings|sighting_media|entries)\b/)
    expect(morePlan).not.toContain('USE TEMP B-TREE')
    expect(morePlan).toContain('sightings_visible_export')

    expect(await tileCutsStatement(db, [1, 2]).all()).toBeTruthy()
    expect(await moreTileCutsStatement(db, 1, { sightingId: 0, boxOffset: 0 }).all()).toBeTruthy()
  })

  test('returns up to TILE_CUTS_MAX cuts per entry with hasMore and lossless cursor pagination', async () => {
    const { db, raw } = openTestDb()
    raw.exec(`
      INSERT INTO people (id, name, created_at) VALUES ('p1', 'Tester', '2026-01-01T00:00:00Z');
      INSERT INTO entries (id, rev, ids, cover_key, sightings, created_by, created_at, updated_at)
      VALUES (1, 1, '⿰木圭', 't1.png', 5, 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
             (2, 1, '⿰木木', NULL, 1, 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      INSERT INTO sightings (id, entry_id, first_entry, rev, place, created_by, created_at, updated_at) VALUES
        (1, 1, 1, 1, 'A', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (2, 1, 1, 1, 'B', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (3, 1, 1, 1, 'C', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (4, 1, 1, 1, 'D', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (5, 1, 1, 1, 'E', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      INSERT INTO sighting_media (sighting_id, position, image_key, image_type, image_w, image_h, thumb_key, box) VALUES
        (1, 0, 'p1.png', 'image/png', 600, 400, 't1.png', '[[10,20,80,80],[200,100,90,90]]'),
        (2, 0, 'p2.png', 'image/png', 500, 300, 'p2.png', '[[50,60,70,70]]'),
        (3, 0, 'p3.png', 'image/png', 100, 100, 'p3.png', NULL),
        (4, 0, 'p4.png', 'image/png', 100, 100, 'p4.png', NULL),
        (5, 0, 'p5.png', 'image/png', 100, 100, 'p5.png', NULL);
    `)

    const cuts = await tileCuts(db, [{ id: 1, cover_key: 't1.png' }, { id: 2, cover_key: null }])
    expect(cuts[2]).toBeUndefined()
    expect(cuts[1].items).toHaveLength(TILE_CUTS_MAX)
    expect(cuts[1].hasMore).toBe(true)
    expect(cuts[1].nextAfter).toBe('3')
    expect(cuts[1].items[0]).toMatchObject({ srcKey: 't1.png', crop: null })
    expect(cuts[1].items[1]).toMatchObject({ srcKey: 'p1.png', crop: { x: 200, y: 100, w: 90, h: 90, imageW: 600, imageH: 400 } })
    expect(cuts[1].items[2]).toMatchObject({ srcKey: 'p2.png', crop: { x: 50, y: 60, w: 70, h: 70, imageW: 500, imageH: 300 } })
    expect(cuts[1].items[3]).toMatchObject({ srcKey: 'p3.png', crop: null })

    const more = await moreTileCuts(db, 1, cuts[1].nextAfter!)
    expect(more.hasMore).toBe(false)
    expect(more.nextAfter).toBeNull()
    expect(more.items.map(c => c.srcKey)).toEqual(['p4.png', 'p5.png'])

    // Small page limit=1 advances cleanly through multi-box sightings without repeating box 0.
    const box0 = await moreTileCuts(db, 1, '0', 1)
    expect(box0).toMatchObject({ items: [{ srcKey: 't1.png' }], hasMore: true, nextAfter: '1:1' })
    const box1 = await moreTileCuts(db, 1, box0.nextAfter!, 1)
    expect(box1).toMatchObject({ items: [{ srcKey: 'p1.png' }], hasMore: true, nextAfter: '1' })
    const nextSighting = await moreTileCuts(db, 1, box1.nextAfter!, 1)
    expect(nextSighting).toMatchObject({ items: [{ srcKey: 'p2.png' }], hasMore: true, nextAfter: '2' })
  })

  test('skips text-only sightings so they do not consume the media limit', async () => {
    const { db, raw } = openTestDb()
    raw.exec(`
      INSERT INTO people (id, name, created_at) VALUES ('p1', 'Tester', '2026-01-01T00:00:00Z');
      INSERT INTO entries (id, rev, ids, cover_key, sightings, created_by, created_at, updated_at)
      VALUES (1, 1, '⿰木圭', 'img5.png', 6, 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      INSERT INTO sightings (id, entry_id, first_entry, rev, place, created_by, created_at, updated_at) VALUES
        (1, 1, 1, 1, 'Text 1', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (2, 1, 1, 1, 'Text 2', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (3, 1, 1, 1, 'Text 3', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (4, 1, 1, 1, 'Text 4', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (5, 1, 1, 1, 'Img 5', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (6, 1, 1, 1, 'Img 6', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      INSERT INTO sighting_media (sighting_id, position, image_key, image_type, image_w, image_h, thumb_key, box) VALUES
        (5, 0, 'img5.png', 'image/png', 100, 100, 'img5.png', NULL),
        (6, 0, 'img6.png', 'image/png', 100, 100, 'img6.png', NULL);
    `)
    const cuts = await tileCuts(db, [{ id: 1, cover_key: 'img5.png' }])
    expect(cuts[1].hasMore).toBe(false)
    expect(cuts[1].items.map(c => c.srcKey)).toEqual(['img5.png', 'img6.png'])
  })

  test('GET /api/tile-cuts validates params and omits hidden entries', async () => {
    const { db, raw } = openTestDb()
    raw.exec(`
      INSERT INTO people (id, name, created_at) VALUES ('p1', 'Tester', '2026-01-01T00:00:00Z');
      INSERT INTO entries (id, rev, ids, cover_key, sightings, hidden_at, created_by, created_at, updated_at)
      VALUES (1, 1, '⿰木圭', 'img1.png', 1, NULL, 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
             (2, 1, '⿰木木', 'img2.png', 1, '2026-01-02T00:00:00Z', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      INSERT INTO sightings (id, entry_id, first_entry, rev, place, created_by, created_at, updated_at) VALUES
        (1, 1, 1, 1, 'Visible', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (2, 2, 2, 1, 'Hidden', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      INSERT INTO sighting_media (sighting_id, position, image_key, image_type, image_w, image_h, thumb_key, box) VALUES
        (1, 0, 'img1.png', 'image/png', 100, 100, 'img1.png', NULL),
        (2, 0, 'img2.png', 'image/png', 100, 100, 'img2.png', NULL);
    `)
    const call = (query: string) => GET({ url: new URL(`https://example.test/api/tile-cuts${query}`), platform: { env: { DB: db } } } as any)
    expect((await call('')).status).toBe(400)
    expect((await call('?entry=0')).status).toBe(400)
    expect((await call('?entry=1&after=-1')).status).toBe(400)

    const ok = await call('?entry=1&after=0')
    expect(ok.status).toBe(200)
    expect(await ok.json()).toMatchObject({ items: [{ srcKey: 'img1.png' }], hasMore: false, nextAfter: null })

    const hidden = await call('?entry=2&after=0')
    expect(hidden.status).toBe(200)
    expect(await hidden.json()).toEqual({ items: [], hasMore: false, nextAfter: null })
  })
})
