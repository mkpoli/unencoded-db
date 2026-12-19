-- Separate component sub-scripts (`cs:<script>`) from a record's primary script (`t:<script>`).
-- 1. Backfill `cs:<script>` in `entry_tags` and `tag_counts` for live entries.
INSERT OR IGNORE INTO entry_tags(tag, entry_id, sightings, year)
SELECT 'cs:' || COALESCE((SELECT a.tag FROM tag_aliases a WHERE a.alias = pr.script), pr.script),
       e.id, e.sightings, CAST(e.first_year AS INTEGER)
FROM entry_part_roles pr
JOIN entries e ON e.id = pr.entry_id
WHERE pr.script != '' AND e.merged_into IS NULL AND e.hidden_at IS NULL;

INSERT INTO tag_counts(tag, n)
SELECT tag, COUNT(*) FROM entry_tags WHERE tag >= 'cs:' AND tag < 'cs;' GROUP BY tag
ON CONFLICT(tag) DO UPDATE SET n = excluded.n;

-- 2. Rebuild `t:` rows for entries that have component scripts so `t:<script>` only reflects
-- direct tag claims and tag implications, while `t:混種字` fires when a component script differs
-- from the record's own direct script tag.
DELETE FROM entry_tags
WHERE tag >= 't:' AND tag < 't;'
  AND entry_id IN (SELECT DISTINCT entry_id FROM entry_part_roles WHERE script != '');

WITH RECURSIVE affected(entry_id) AS (
  SELECT DISTINCT entry_id FROM entry_part_roles WHERE script != ''
), up(entry_id, name) AS (
  SELECT cl.entry_id, COALESCE((SELECT a.tag FROM tag_aliases a WHERE a.alias = cl.value), cl.value)
  FROM claims cl WHERE +cl.kind = 'tag' AND cl.entry_id IN (SELECT entry_id FROM affected)
  UNION ALL
  SELECT pr.entry_id, '混種字'
  FROM entry_part_roles pr
  WHERE pr.script != '' AND pr.entry_id IN (SELECT entry_id FROM affected)
    AND EXISTS (SELECT 1 FROM claims c2 JOIN tags tg ON tg.name = c2.value WHERE c2.entry_id = pr.entry_id AND +c2.kind = 'tag' AND tg.type = 'script' AND c2.value != pr.script)
  UNION
  SELECT up.entry_id, i.implies FROM up JOIN tag_implications i ON i.tag = up.name
)
INSERT OR IGNORE INTO entry_tags(tag, entry_id, sightings, year)
SELECT 't:' || up.name, up.entry_id, e.sightings, CAST(e.first_year AS INTEGER)
FROM up JOIN entries e ON e.id = up.entry_id
WHERE e.merged_into IS NULL AND e.hidden_at IS NULL;

-- 3. Recompute `tag_counts` for all `t:` tags so counts match `entry_tags` exactly.
UPDATE tag_counts SET n = 0 WHERE tag >= 't:' AND tag < 't;';
INSERT INTO tag_counts(tag, n)
SELECT tag, COUNT(*) FROM entry_tags WHERE tag >= 't:' AND tag < 't;' GROUP BY tag
ON CONFLICT(tag) DO UPDATE SET n = excluded.n;
