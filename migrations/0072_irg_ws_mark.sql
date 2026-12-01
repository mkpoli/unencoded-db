-- Count every listed record in or out of IRG Working Set (`r:irg-ws` / `x:irg-ws`) and append
-- `irg-ws` to `entries.marks` for records carrying a canonical `WS(2015|2017|2021|2024)-NNNNN`
-- serial (00001..99999), matching `parseWorkingSetCode` in `src/lib/irg-ws.ts`.
DELETE FROM entry_tags WHERE tag IN ('r:irg-ws', 'x:irg-ws');
DELETE FROM tag_counts WHERE tag IN ('r:irg-ws', 'x:irg-ws');

INSERT OR IGNORE INTO entry_tags(tag, entry_id)
SELECT CASE WHEN EXISTS (
  SELECT 1 FROM claims k
  WHERE k.entry_id = t.entry_id
    AND k.kind = 'encoding'
    AND json_extract(k.data, '$.charset') = 'irg-ws'
    AND length(trim(k.value, ' ' || char(9) || char(10) || char(13))) = 12
    AND substr(trim(k.value, ' ' || char(9) || char(10) || char(13)), 1, 7) IN ('WS2015-', 'WS2017-', 'WS2021-', 'WS2024-')
    AND substr(trim(k.value, ' ' || char(9) || char(10) || char(13)), 8, 5) GLOB '[0-9][0-9][0-9][0-9][0-9]'
    AND substr(trim(k.value, ' ' || char(9) || char(10) || char(13)), 8, 5) != '00000'
) THEN 'r:irg-ws' ELSE 'x:irg-ws' END, t.entry_id
FROM entry_tags t
WHERE t.tag = 'all';

INSERT INTO tag_counts(tag, n)
SELECT tag, count(*) FROM entry_tags WHERE tag IN ('r:irg-ws', 'x:irg-ws') GROUP BY tag
ON CONFLICT(tag) DO UPDATE SET n = excluded.n;

UPDATE entries SET marks = (
  SELECT json_group_array(id) FROM (
    SELECT w.value AS id
    FROM json_each('["unicode","zitools","yedict","glyphwiki","mj","irg-ws"]') w
    JOIN entry_tags t ON t.tag = 'r:' || w.value AND t.entry_id = entries.id
    ORDER BY w.key
  )
)
WHERE EXISTS (SELECT 1 FROM entry_tags t WHERE t.entry_id = entries.id AND t.tag = 'r:irg-ws');
