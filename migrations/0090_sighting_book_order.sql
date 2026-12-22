-- Precomputed original-book sort keys on `sightings` so a source page can list its sightings in
-- original page and character order directly from an index without a temp B-tree.
-- `page_order` encodes (volume, page, side) with 999999999999 for unpaged sightings.
-- `char_order` encodes crop-box reading order (right-to-left column, top-to-bottom) with 999999999 for unboxed sightings.
ALTER TABLE sightings ADD COLUMN page_order INTEGER NOT NULL DEFAULT 999999999999;
ALTER TABLE sightings ADD COLUMN char_order INTEGER NOT NULL DEFAULT 999999999;

-- Backfill Arabic page numbers (first 1..6 digit run) and common folio side suffixes for existing sightings.
-- Run `scripts/sweep-book-order.ts` after migrations for Chinese/Roman numerals and volume prefixes.
WITH RECURSIVE
  pos(p) AS (SELECT 1 UNION ALL SELECT p + 1 FROM pos WHERE p < 80),
  digits(id, start_p) AS (
    SELECT s.id, MIN(pos.p)
    FROM sightings s JOIN pos ON pos.p <= length(s.page)
    WHERE s.page IS NOT NULL AND substr(s.page, pos.p, 1) GLOB '[0-9]'
    GROUP BY s.id
  ),
  spans(id, num_str, tail) AS (
    SELECT d.id,
      substr(s.page, d.start_p,
        COALESCE(
          (SELECT MIN(pos.p) - d.start_p FROM pos WHERE pos.p > d.start_p AND pos.p <= length(s.page) AND substr(s.page, pos.p, 1) NOT GLOB '[0-9]'),
          length(s.page) - d.start_p + 1
        )
      ),
      ltrim(substr(s.page,
        COALESCE(
          (SELECT MIN(pos.p) FROM pos WHERE pos.p > d.start_p AND pos.p <= length(s.page) AND substr(s.page, pos.p, 1) NOT GLOB '[0-9]'),
          length(s.page) + 1
        )
      ))
    FROM digits d JOIN sightings s ON s.id = d.id
  )
UPDATE sightings SET page_order = (
  SELECT CAST(sp.num_str AS INTEGER) * 10 + CASE
    WHEN lower(substr(sp.tail, 1, 1)) IN ('a', 'r') OR substr(sp.tail, 1, 1) IN ('表', 'オ', '前', '上', '右') THEN 1
    WHEN substr(sp.tail, 1, 1) = '中' THEN 2
    WHEN lower(substr(sp.tail, 1, 1)) IN ('b', 'v') OR substr(sp.tail, 1, 1) IN ('裏', '里', 'ウ', '後', '后', '下', '左') THEN 3
    ELSE 0
  END
  FROM spans sp WHERE sp.id = sightings.id AND length(sp.num_str) <= 6
)
WHERE id IN (SELECT id FROM spans WHERE length(num_str) <= 6);

-- Backfill character reading order from the first picture's first crop box.
UPDATE sightings SET char_order = (
  SELECT MIN(15, MAX(0, CAST((1.0 - MIN(1.0, MAX(0.0, (json_extract(x.box, '$[0][0]') + json_extract(x.box, '$[0][2]') / 2.0) / x.image_w))) * 16 AS INTEGER))) * 10000
    + CAST(ROUND(MIN(1.0, MAX(0.0, (json_extract(x.box, '$[0][1]') + json_extract(x.box, '$[0][3]') / 2.0) / x.image_h)) * 9999) AS INTEGER)
  FROM sighting_media x
  WHERE x.sighting_id = sightings.id AND x.position = 0 AND x.box IS NOT NULL AND x.image_w > 0 AND x.image_h > 0
    AND json_type(x.box, '$[0][0]') IN ('integer', 'real')
    AND json_type(x.box, '$[0][1]') IN ('integer', 'real')
    AND json_type(x.box, '$[0][2]') IN ('integer', 'real')
    AND json_type(x.box, '$[0][3]') IN ('integer', 'real')
)
WHERE EXISTS (
  SELECT 1 FROM sighting_media x
  WHERE x.sighting_id = sightings.id AND x.position = 0 AND x.box IS NOT NULL AND x.image_w > 0 AND x.image_h > 0
    AND json_type(x.box, '$[0][0]') IN ('integer', 'real')
    AND json_type(x.box, '$[0][1]') IN ('integer', 'real')
    AND json_type(x.box, '$[0][2]') IN ('integer', 'real')
    AND json_type(x.box, '$[0][3]') IN ('integer', 'real')
);

CREATE INDEX sightings_by_source_book ON sightings(source_id, page_order, char_order, id) WHERE source_id IS NOT NULL;
