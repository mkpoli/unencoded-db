-- Run with the interpretation updates in a single D1 request. Read live rows so an edit or a
-- moved sighting between discovery and update is indexed under its current record and date.
WITH years AS MATERIALIZED (
  SELECT c.id, CAST(substr(json_extract(d.reading, '$.start'), 1, length(json_extract(d.reading, '$.start')) - 6) AS INTEGER) AS year
  FROM sources c LEFT JOIN date_readings d ON d.transcription = c.report_date
)
UPDATE sources SET year = years.year FROM years WHERE sources.id = years.id AND sources.year IS NOT years.year;

-- A last day is compared as a number, year before month and day, so that it holds before the common era too.
-- Only a primary sighting or one nobody has judged is dated by the older work it names. A second-hand report dates a
-- record only when no primary sighting has a date. One nobody has judged competes by its date alone, since it can be
-- either. Of sightings that share a date, the closest to the original holds it, ranked as closenessRank in src/lib/scripts.ts ranks them.
WITH candidates AS (
  SELECT s.entry_id, s.id, s.closeness, c.year, json_extract(d.reading, '$.end') AS until, 'report' AS kind
  FROM sightings s JOIN sources c ON c.id = s.source_id JOIN date_readings d ON d.transcription = c.report_date
  WHERE s.hidden_at IS NULL AND d.reading IS NOT NULL
  UNION ALL
  SELECT s.entry_id, s.id, s.closeness, CAST(substr(json_extract(d.reading, '$.start'), 1, length(json_extract(d.reading, '$.start')) - 6) AS INTEGER), json_extract(d.reading, '$.end'), 'original'
  FROM sightings s JOIN date_readings d ON d.transcription = s.original_date
  WHERE s.hidden_at IS NULL AND d.reading IS NOT NULL AND (s.closeness IS NULL OR s.closeness = 'primary')
), ranked AS (
  SELECT *, row_number() OVER (PARTITION BY entry_id ORDER BY witnessed AND closeness IS NOT NULL AND closeness != 'primary', year, bound, CASE closeness WHEN 'primary' THEN 0 WHEN 'secondary_cited' THEN 2 WHEN 'secondary_uncited' THEN 3 WHEN 'memory' THEN 4 ELSE 1 END, id, kind) AS position
  FROM (SELECT *, min(CAST(substr(until, 1, length(until) - 6) AS INTEGER) * 10000 + CAST(substr(until, -5, 2) || substr(until, -2) AS INTEGER)) OVER (PARTITION BY id) AS bound,
    max(closeness IS 'primary') OVER (PARTITION BY entry_id) AS witnessed FROM candidates)
), earliest AS MATERIALIZED (
  SELECT e.id, CAST(r.year AS TEXT) AS year, r.kind, r.id AS sighting
  FROM entries e LEFT JOIN ranked r ON r.entry_id = e.id AND r.position = 1
)
UPDATE entries SET (first_year, first_year_kind, first_sighting) = (x.year, x.kind, x.sighting)
FROM earliest x WHERE entries.id = x.id AND (first_year, first_year_kind, first_sighting) IS NOT (x.year, x.kind, x.sighting);

UPDATE entry_tags SET year = CAST(e.first_year AS INTEGER) FROM entries e
WHERE entry_tags.entry_id = e.id AND tag NOT GLOB '[wp]:*' AND year IS NOT CAST(e.first_year AS INTEGER);
-- The decade as decadeOf in src/lib/dates.ts counts it.
DELETE FROM entry_tags WHERE tag GLOB 'y:*' AND (year IS NULL OR tag != 'y:' || (CASE WHEN year > 0 THEN year / 10 * 10 ELSE -8 - (1 - year) / 10 * 10 END));
INSERT OR IGNORE INTO entry_tags(tag, entry_id, sightings, year)
  SELECT 'y:' || (CASE WHEN year > 0 THEN year / 10 * 10 ELSE -8 - (1 - year) / 10 * 10 END), entry_id, sightings, year FROM entry_tags WHERE tag = 'all' AND year IS NOT NULL;
DELETE FROM tag_counts WHERE tag GLOB 'y:*' AND NOT EXISTS (SELECT 1 FROM entry_tags t WHERE t.tag = tag_counts.tag);
INSERT INTO tag_counts(tag, n) SELECT tag, count(*) FROM entry_tags WHERE tag GLOB 'y:*' GROUP BY tag
  ON CONFLICT(tag) DO UPDATE SET n = excluded.n WHERE n != excluded.n;

UPDATE date_index_state SET generation = generation + 1;
