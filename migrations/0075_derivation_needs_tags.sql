-- Backfill provenance needs tags (`n:unseen`, `n:derived`) for existing live records,
-- matching `resolveCiteRow` visibility (including degraded unseen stubs).
INSERT OR IGNORE INTO entry_tags(tag, entry_id, sightings, year)
SELECT 'n:unseen', e.id, e.sightings, CASE WHEN e.first_year IS NULL THEN NULL ELSE CAST(e.first_year AS INTEGER) END
FROM entries e
WHERE e.hidden_at IS NULL AND e.merged_into IS NULL
  AND EXISTS (
    SELECT 1 FROM sightings s
    JOIN sighting_cites sc ON sc.sighting_id = s.id
    LEFT JOIN sightings cs ON cs.id = sc.cited_id
    LEFT JOIN entries ce ON ce.id = cs.entry_id
    WHERE s.entry_id = e.id AND s.hidden_at IS NULL
      AND sc.source_id IS NOT NULL
      AND (sc.cited_id IS NULL OR cs.id IS NULL OR cs.hidden_at IS NOT NULL OR ce.hidden_at IS NOT NULL OR ce.merged_into IS NOT NULL)
  );

INSERT OR IGNORE INTO entry_tags(tag, entry_id, sightings, year)
SELECT 'n:derived', e.id, e.sightings, CASE WHEN e.first_year IS NULL THEN NULL ELSE CAST(e.first_year AS INTEGER) END
FROM entries e
WHERE e.hidden_at IS NULL AND e.merged_into IS NULL
  AND EXISTS (
    SELECT 1 FROM sightings s
    WHERE s.entry_id = e.id AND s.hidden_at IS NULL
  )
  AND NOT EXISTS (
    SELECT 1 FROM sightings s
    WHERE s.entry_id = e.id AND s.hidden_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM sighting_cites sc
        LEFT JOIN sightings cs ON cs.id = sc.cited_id
        LEFT JOIN entries ce ON ce.id = cs.entry_id
        WHERE sc.sighting_id = s.id
          AND (
            sc.source_id IS NOT NULL
            OR (cs.id IS NOT NULL AND ce.hidden_at IS NULL AND ce.merged_into IS NULL AND (cs.hidden_at IS NULL OR cs.removed_by IS NOT NULL))
          )
      )
  );

INSERT INTO tag_counts(tag, n)
SELECT tag, COUNT(*) FROM entry_tags
WHERE tag IN ('n:unseen', 'n:derived')
GROUP BY tag
ON CONFLICT(tag) DO UPDATE SET n = excluded.n;
