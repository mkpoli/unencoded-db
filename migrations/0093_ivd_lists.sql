-- Lists each record that states its place in the Ideographic Variation Database: `r:ivd` with a sequence,
-- `x:ivd` when it states there is none.
INSERT OR IGNORE INTO entry_tags(tag, entry_id, sightings, year)
SELECT CASE WHEN c.value = 'none' THEN 'x:ivd' ELSE 'r:ivd' END, e.id, e.sightings,
  CASE WHEN e.first_year IS NULL THEN NULL ELSE CAST(e.first_year AS INTEGER) END
FROM claims c JOIN entries e ON e.id = c.entry_id
WHERE c.kind = 'ivd' AND e.hidden_at IS NULL AND e.merged_into IS NULL;

INSERT INTO tag_counts(tag, n)
SELECT tag, count(*) FROM entry_tags WHERE tag IN ('r:ivd', 'x:ivd') GROUP BY tag
ON CONFLICT(tag) DO UPDATE SET n = excluded.n;
