import { describe, expect, test } from 'bun:test'
import { openTestDb } from './testdb'
import { TILE_CUTS_MAX, tileCuts, tileCutsStatement } from './tile-cuts'

describe('tileCuts', () => {
  test('uses only indexes with no table scan or temp B-tree', async () => {
    const { db, raw } = openTestDb()
    const rows = raw.query(`EXPLAIN QUERY PLAN SELECT s.entry_id, s.id AS sighting_id, x.position, x.image_key, x.image_w, x.image_h, x.thumb_key, x.box
      FROM json_each('[1,2]') j
      JOIN sightings s ON s.id IN (
        SELECT id FROM sightings
        WHERE entry_id = j.value AND hidden_at IS NULL
          AND EXISTS (SELECT 1 FROM sighting_media m WHERE m.sighting_id = sightings.id AND m.position = 0)
        ORDER BY id LIMIT ${TILE_CUTS_MAX}
      )
      JOIN sighting_media x ON x.sighting_id = s.id AND x.position = 0`).all() as { detail: string }[]
    const plan = rows.map(r => r.detail).join('\n')
    expect(plan).not.toMatch(/SCAN (?:sightings|sighting_media|entries)\b/)
    expect(plan).not.toContain('USE TEMP B-TREE')
    expect(plan).toContain('sightings_visible_export')
    expect(await tileCutsStatement(db, [1, 2]).all()).toBeTruthy()
  })

  test('returns up to TILE_CUTS_MAX cuts per entry, expanding multi-box and MCP-style marks', async () => {
    const { db, raw } = openTestDb()
    raw.exec(`
      INSERT INTO people (id, name, created_at) VALUES ('p1', 'Tester', '2026-01-01T00:00:00Z');
      INSERT INTO entries (id, rev, ids, cover_key, sightings, created_by, created_at, updated_at)
      VALUES (1, 1, '⿰木圭', 't1.png', 4, 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
             (2, 1, '⿰木木', NULL, 1, 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      INSERT INTO sightings (id, entry_id, first_entry, rev, place, created_by, created_at, updated_at) VALUES
        (1, 1, 1, 1, 'A', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (2, 1, 1, 1, 'B', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (3, 1, 1, 1, 'C', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
        (4, 1, 1, 1, 'D', 'p1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      INSERT INTO sighting_media (sighting_id, position, image_key, image_type, image_w, image_h, thumb_key, box) VALUES
        (1, 0, 'p1.png', 'image/png', 600, 400, 't1.png', '[[10,20,80,80],[200,100,90,90]]'),
        (2, 0, 'p2.png', 'image/png', 500, 300, 'p2.png', '[[50,60,70,70]]'),
        (3, 0, 'p3.png', 'image/png', 100, 100, 'p3.png', NULL),
        (4, 0, 'p4.png', 'image/png', 100, 100, 'p4.png', NULL);
    `)

    const cuts = await tileCuts(db, [{ id: 1, cover_key: 't1.png' }, { id: 2, cover_key: null }])
    expect(cuts[2]).toBeUndefined()
    expect(cuts[1]).toHaveLength(TILE_CUTS_MAX)
    expect(cuts[1][0]).toMatchObject({ srcKey: 't1.png', crop: null })
    expect(cuts[1][1]).toMatchObject({ srcKey: 'p1.png', crop: { x: 200, y: 100, w: 90, h: 90, imageW: 600, imageH: 400 } })
    expect(cuts[1][2]).toMatchObject({ srcKey: 'p2.png', crop: { x: 50, y: 60, w: 70, h: 70, imageW: 500, imageH: 300 } })
    expect(cuts[1][3]).toMatchObject({ srcKey: 'p3.png', crop: null })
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
    expect(cuts[1].map(c => c.srcKey)).toEqual(['img5.png', 'img6.png'])
  })
})
