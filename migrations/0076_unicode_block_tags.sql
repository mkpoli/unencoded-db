-- Backfill per-status Unicode block tags (`u:<status>:<block>`) for live records,
-- so status views can display CJK block distributions from `tag_counts` and filter by block via `entry_tags`.

-- 1. Encoded records: parse Unicode `U+XXXX`..`U+XXXXXX` claims without leading zeros.
CREATE TABLE _unicode_block_points AS
SELECT entry_id, ltrim(substr(code, 3, n), '0') AS point
FROM (SELECT entry_id, upper(trim(value)) AS code FROM claims WHERE kind = 'encoding' AND json_extract(data, '$.charset') = 'unicode')
CROSS JOIN (SELECT 4 AS n UNION ALL SELECT 5 UNION ALL SELECT 6)
WHERE substr(code, 1, 2) = 'U+'
  AND length(code) >= n + 2
  AND substr(code, 3, n) NOT GLOB '*[^0-9A-F]*'
  AND substr(code, n + 3, 1) NOT GLOB '[0-9A-F]';

DELETE FROM _unicode_block_points
WHERE length(point) < 2
  OR (length(point) = 2 AND point < '20')
  OR (length(point) = 4 AND point BETWEEN 'D800' AND 'DFFF')
  OR (length(point) = 6 AND point > '10FFFF');

INSERT OR IGNORE INTO entry_tags(tag, entry_id, sightings, year)
SELECT
  'u:encoded:' || CASE
    WHEN length(p.point) = 4 AND p.point BETWEEN '4E00' AND '9FFF' THEN 'uro'
    WHEN length(p.point) = 4 AND p.point BETWEEN '3400' AND '4DBF' THEN 'ext-a'
    WHEN length(p.point) = 5 AND p.point BETWEEN '20000' AND '2A6DF' THEN 'ext-b'
    WHEN length(p.point) = 5 AND p.point BETWEEN '2A700' AND '2B73F' THEN 'ext-c'
    WHEN length(p.point) = 5 AND p.point BETWEEN '2B740' AND '2B81F' THEN 'ext-d'
    WHEN length(p.point) = 5 AND p.point BETWEEN '2B820' AND '2CEAF' THEN 'ext-e'
    WHEN length(p.point) = 5 AND p.point BETWEEN '2CEB0' AND '2EBEF' THEN 'ext-f'
    WHEN length(p.point) = 5 AND p.point BETWEEN '30000' AND '3134F' THEN 'ext-g'
    WHEN length(p.point) = 5 AND p.point BETWEEN '31350' AND '323AF' THEN 'ext-h'
    WHEN length(p.point) = 5 AND p.point BETWEEN '2EBF0' AND '2EE5F' THEN 'ext-i'
    WHEN length(p.point) = 5 AND p.point BETWEEN '323B0' AND '3347F' THEN 'ext-j'
    WHEN length(p.point) = 4 AND p.point BETWEEN 'F900' AND 'FAFF' THEN 'compat'
    WHEN length(p.point) = 5 AND p.point BETWEEN '2F800' AND '2FA1F' THEN 'compat-supp'
    ELSE 'other'
  END,
  e.id,
  e.sightings,
  CASE WHEN e.first_year IS NULL THEN NULL ELSE CAST(e.first_year AS INTEGER) END
FROM entries e
JOIN _unicode_block_points p ON p.entry_id = e.id
WHERE e.hidden_at IS NULL AND e.merged_into IS NULL AND e.status = 'encoded';

DROP TABLE _unicode_block_points;

-- 2. Relation-derived statuses (`unifiable`, `homograph`, `variant`): inspect single-code-point relation targets.
INSERT OR IGNORE INTO entry_tags(tag, entry_id, sightings, year)
SELECT
  'u:' || e.status || ':' || CASE
    WHEN unicode(c.value) BETWEEN 0x4E00 AND 0x9FFF THEN 'uro'
    WHEN unicode(c.value) BETWEEN 0x3400 AND 0x4DBF THEN 'ext-a'
    WHEN unicode(c.value) BETWEEN 0x20000 AND 0x2A6DF THEN 'ext-b'
    WHEN unicode(c.value) BETWEEN 0x2A700 AND 0x2B73F THEN 'ext-c'
    WHEN unicode(c.value) BETWEEN 0x2B740 AND 0x2B81F THEN 'ext-d'
    WHEN unicode(c.value) BETWEEN 0x2B820 AND 0x2CEAF THEN 'ext-e'
    WHEN unicode(c.value) BETWEEN 0x2CEB0 AND 0x2EBEF THEN 'ext-f'
    WHEN unicode(c.value) BETWEEN 0x30000 AND 0x3134F THEN 'ext-g'
    WHEN unicode(c.value) BETWEEN 0x31350 AND 0x323AF THEN 'ext-h'
    WHEN unicode(c.value) BETWEEN 0x2EBF0 AND 0x2EE5F THEN 'ext-i'
    WHEN unicode(c.value) BETWEEN 0x323B0 AND 0x3347F THEN 'ext-j'
    WHEN unicode(c.value) BETWEEN 0xF900 AND 0xFAFF THEN 'compat'
    WHEN unicode(c.value) BETWEEN 0x2F800 AND 0x2FA1F THEN 'compat-supp'
    ELSE 'other'
  END,
  e.id,
  e.sightings,
  CASE WHEN e.first_year IS NULL THEN NULL ELSE CAST(e.first_year AS INTEGER) END
FROM entries e
JOIN claims c ON c.entry_id = e.id
WHERE e.hidden_at IS NULL
  AND e.merged_into IS NULL
  AND e.status IN ('unifiable', 'homograph', 'variant')
  AND c.kind = 'relation'
  AND (
    (e.status = 'unifiable' AND json_extract(c.data, '$.relationship') = 'unifiable')
    OR (e.status = 'homograph' AND json_extract(c.data, '$.relationship') = 'homograph')
    OR (e.status = 'variant' AND json_extract(c.data, '$.relationship') IN ('variant', 'erroneous'))
  )
  AND length(c.value) = 1
  AND unicode(c.value) NOT BETWEEN 0xE000 AND 0xF8FF
  AND unicode(c.value) NOT BETWEEN 0xF0000 AND 0xFFFFD
  AND unicode(c.value) NOT BETWEEN 0x100000 AND 0x10FFFD
  AND unicode(c.value) NOT BETWEEN 0x2FF0 AND 0x2FFF
  AND unicode(c.value) <> 0x31EF;

INSERT INTO tag_counts(tag, n)
SELECT tag, COUNT(*) FROM entry_tags
WHERE tag >= 'u:' AND tag < 'u;'
GROUP BY tag
ON CONFLICT(tag) DO UPDATE SET n = excluded.n;
