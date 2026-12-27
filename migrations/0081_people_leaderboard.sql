-- Breakdown counts by contribution kind and daily activity streak for the contributor leaderboard,
-- kept live by triggers alongside `changes` and served from dedicated partial indexes.
ALTER TABLE people ADD COLUMN records_created INTEGER NOT NULL DEFAULT 0;
ALTER TABLE people ADD COLUMN evidence_added INTEGER NOT NULL DEFAULT 0;
ALTER TABLE people ADD COLUMN edits_made INTEGER NOT NULL DEFAULT 0;
ALTER TABLE people ADD COLUMN curation_actions INTEGER NOT NULL DEFAULT 0;
ALTER TABLE people ADD COLUMN streak INTEGER NOT NULL DEFAULT 0;
ALTER TABLE people ADD COLUMN last_active_day TEXT;

DROP VIEW visible_revisions;
CREATE VIEW visible_revisions AS
SELECT r.id, r.entry_id, r.kind, r.at, COALESCE(p.merged_into, p.id) AS account
FROM revisions r CROSS JOIN entries e ON e.id = r.entry_id CROSS JOIN people p ON p.id = r.actor
  LEFT JOIN sightings s ON s.id = r.sighting_id AND s.entry_id = r.entry_id
WHERE (e.hidden_at IS NULL OR e.removed_by IS NOT NULL) AND e.merged_into IS NULL
  AND (r.sighting_id IS NULL OR (s.id IS NOT NULL AND (s.hidden_at IS NULL OR s.removed_by IS NOT NULL)));

WITH counted AS (
  SELECT account,
    SUM(CASE WHEN kind = 'create' THEN 1 ELSE 0 END) AS records_created,
    SUM(CASE WHEN kind = 'sighting' THEN 1 ELSE 0 END) AS evidence_added,
    SUM(CASE WHEN kind IN ('edit','revert','sighting_edit') THEN 1 ELSE 0 END) AS edits_made,
    SUM(CASE WHEN kind IN ('merge','unmerge','hide','unhide','redact') THEN 1 ELSE 0 END) AS curation_actions
  FROM visible_revisions GROUP BY account
)
UPDATE people SET
  records_created = counted.records_created,
  evidence_added = counted.evidence_added,
  edits_made = counted.edits_made,
  curation_actions = counted.curation_actions
FROM counted WHERE counted.account = people.id;

WITH days AS (
  SELECT DISTINCT account, substr(at, 1, 10) AS day
  FROM visible_revisions
  WHERE substr(at, 1, 10) GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    AND julianday(substr(at, 1, 10)) IS NOT NULL
),
numbered AS (
  SELECT account, day,
    CAST(julianday(day) AS INTEGER) - ROW_NUMBER() OVER (PARTITION BY account ORDER BY day) AS grp
  FROM days
),
latest AS (
  SELECT account, MAX(day) AS last_day FROM days GROUP BY account
),
streaks AS (
  SELECT l.account, l.last_day, COUNT(*) AS run
  FROM latest l
  JOIN numbered n_last ON n_last.account = l.account AND n_last.day = l.last_day
  JOIN numbered n ON n.account = l.account AND n.grp = n_last.grp
  GROUP BY l.account
)
UPDATE people SET streak = streaks.run, last_active_day = streaks.last_day
FROM streaks WHERE streaks.account = people.id;

CREATE INDEX people_by_records ON people(records_created DESC, id) WHERE merged_into IS NULL AND records_created > 0;
CREATE INDEX people_by_evidence ON people(evidence_added DESC, id) WHERE merged_into IS NULL AND evidence_added > 0;
CREATE INDEX people_by_edits ON people(edits_made DESC, id) WHERE merged_into IS NULL AND edits_made > 0;
CREATE INDEX people_by_curation ON people(curation_actions DESC, id) WHERE merged_into IS NULL AND curation_actions > 0;
CREATE INDEX people_by_streak ON people(streak DESC, id) WHERE merged_into IS NULL AND streak > 0;

DROP TRIGGER count_change;
CREATE TRIGGER count_change AFTER INSERT ON revisions
BEGIN
  UPDATE people SET
    changes = changes + 1,
    records_created = records_created + (NEW.kind = 'create'),
    evidence_added = evidence_added + (NEW.kind = 'sighting'),
    edits_made = edits_made + (NEW.kind IN ('edit','revert','sighting_edit')),
    curation_actions = curation_actions + (NEW.kind IN ('merge','unmerge','hide','unhide','redact')),
    streak = CASE
      WHEN substr(NEW.at, 1, 10) GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(substr(NEW.at, 1, 10)) IS NOT NULL THEN
        CASE
          WHEN last_active_day IS NULL OR last_active_day < date(substr(NEW.at, 1, 10), '-1 day') THEN 1
          WHEN last_active_day = date(substr(NEW.at, 1, 10), '-1 day') THEN streak + 1
          ELSE streak
        END
      ELSE streak
    END,
    last_active_day = CASE
      WHEN substr(NEW.at, 1, 10) GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(substr(NEW.at, 1, 10)) IS NOT NULL THEN
        CASE WHEN last_active_day IS NULL OR substr(NEW.at, 1, 10) > last_active_day THEN substr(NEW.at, 1, 10) ELSE last_active_day END
      ELSE last_active_day
    END
  WHERE id = (SELECT account FROM visible_revisions WHERE id = NEW.id);
END;

DROP TRIGGER join_changes;
CREATE TRIGGER join_changes AFTER UPDATE OF merged_into ON people
WHEN OLD.merged_into IS NULL AND NEW.merged_into IS NOT NULL
BEGIN
  UPDATE people SET
    changes = changes + OLD.changes,
    records_created = records_created + OLD.records_created,
    evidence_added = evidence_added + OLD.evidence_added,
    edits_made = edits_made + OLD.edits_made,
    curation_actions = curation_actions + OLD.curation_actions,
    streak = CASE
      WHEN OLD.last_active_day IS NOT NULL AND (last_active_day IS NULL OR OLD.last_active_day > last_active_day) THEN OLD.streak
      WHEN OLD.last_active_day = last_active_day AND OLD.streak > streak THEN OLD.streak
      ELSE streak
    END,
    last_active_day = CASE
      WHEN OLD.last_active_day IS NOT NULL AND (last_active_day IS NULL OR OLD.last_active_day > last_active_day) THEN OLD.last_active_day
      ELSE last_active_day
    END
  WHERE id = NEW.merged_into;
  UPDATE people SET changes = 0, records_created = 0, evidence_added = 0, edits_made = 0, curation_actions = 0, streak = 0, last_active_day = NULL WHERE id = NEW.id;
END;

DROP TRIGGER uncount_entry;
CREATE TRIGGER uncount_entry BEFORE UPDATE OF hidden_at, removed_by, merged_into ON entries
WHEN ((OLD.hidden_at IS NULL OR OLD.removed_by IS NOT NULL) AND OLD.merged_into IS NULL)
  <> ((NEW.hidden_at IS NULL OR NEW.removed_by IS NOT NULL) AND NEW.merged_into IS NULL)
BEGIN
  UPDATE people SET
    changes = changes - v.n,
    records_created = records_created - v.rc,
    evidence_added = evidence_added - v.ea,
    edits_made = edits_made - v.em,
    curation_actions = curation_actions - v.ca
  FROM (
    SELECT account, COUNT(*) AS n,
      SUM(CASE WHEN kind = 'create' THEN 1 ELSE 0 END) AS rc,
      SUM(CASE WHEN kind = 'sighting' THEN 1 ELSE 0 END) AS ea,
      SUM(CASE WHEN kind IN ('edit','revert','sighting_edit') THEN 1 ELSE 0 END) AS em,
      SUM(CASE WHEN kind IN ('merge','unmerge','hide','unhide','redact') THEN 1 ELSE 0 END) AS ca
    FROM visible_revisions WHERE entry_id = OLD.id GROUP BY account
  ) v WHERE v.account = people.id;
END;

DROP TRIGGER recount_entry;
CREATE TRIGGER recount_entry AFTER UPDATE OF hidden_at, removed_by, merged_into ON entries
WHEN ((OLD.hidden_at IS NULL OR OLD.removed_by IS NOT NULL) AND OLD.merged_into IS NULL)
  <> ((NEW.hidden_at IS NULL OR NEW.removed_by IS NOT NULL) AND NEW.merged_into IS NULL)
BEGIN
  UPDATE people SET
    changes = changes + v.n,
    records_created = records_created + v.rc,
    evidence_added = evidence_added + v.ea,
    edits_made = edits_made + v.em,
    curation_actions = curation_actions + v.ca
  FROM (
    SELECT account, COUNT(*) AS n,
      SUM(CASE WHEN kind = 'create' THEN 1 ELSE 0 END) AS rc,
      SUM(CASE WHEN kind = 'sighting' THEN 1 ELSE 0 END) AS ea,
      SUM(CASE WHEN kind IN ('edit','revert','sighting_edit') THEN 1 ELSE 0 END) AS em,
      SUM(CASE WHEN kind IN ('merge','unmerge','hide','unhide','redact') THEN 1 ELSE 0 END) AS ca
    FROM visible_revisions WHERE entry_id = NEW.id GROUP BY account
  ) v WHERE v.account = people.id;
END;

DROP TRIGGER uncount_sighting;
CREATE TRIGGER uncount_sighting BEFORE UPDATE OF hidden_at, removed_by, entry_id ON sightings
WHEN (OLD.hidden_at IS NULL OR OLD.removed_by IS NOT NULL) <> (NEW.hidden_at IS NULL OR NEW.removed_by IS NOT NULL) OR OLD.entry_id <> NEW.entry_id
BEGIN
  UPDATE people SET
    changes = changes - v.n,
    records_created = records_created - v.rc,
    evidence_added = evidence_added - v.ea,
    edits_made = edits_made - v.em,
    curation_actions = curation_actions - v.ca
  FROM (
    SELECT account, COUNT(*) AS n,
      SUM(CASE WHEN kind = 'create' THEN 1 ELSE 0 END) AS rc,
      SUM(CASE WHEN kind = 'sighting' THEN 1 ELSE 0 END) AS ea,
      SUM(CASE WHEN kind IN ('edit','revert','sighting_edit') THEN 1 ELSE 0 END) AS em,
      SUM(CASE WHEN kind IN ('merge','unmerge','hide','unhide','redact') THEN 1 ELSE 0 END) AS ca
    FROM visible_revisions WHERE entry_id IN (OLD.entry_id, NEW.entry_id) GROUP BY account
  ) v WHERE v.account = people.id;
END;

DROP TRIGGER recount_sighting;
CREATE TRIGGER recount_sighting AFTER UPDATE OF hidden_at, removed_by, entry_id ON sightings
WHEN (OLD.hidden_at IS NULL OR OLD.removed_by IS NOT NULL) <> (NEW.hidden_at IS NULL OR NEW.removed_by IS NOT NULL) OR OLD.entry_id <> NEW.entry_id
BEGIN
  UPDATE people SET
    changes = changes + v.n,
    records_created = records_created + v.rc,
    evidence_added = evidence_added + v.ea,
    edits_made = edits_made + v.em,
    curation_actions = curation_actions + v.ca
  FROM (
    SELECT account, COUNT(*) AS n,
      SUM(CASE WHEN kind = 'create' THEN 1 ELSE 0 END) AS rc,
      SUM(CASE WHEN kind = 'sighting' THEN 1 ELSE 0 END) AS ea,
      SUM(CASE WHEN kind IN ('edit','revert','sighting_edit') THEN 1 ELSE 0 END) AS em,
      SUM(CASE WHEN kind IN ('merge','unmerge','hide','unhide','redact') THEN 1 ELSE 0 END) AS ca
    FROM visible_revisions WHERE entry_id IN (OLD.entry_id, NEW.entry_id) GROUP BY account
  ) v WHERE v.account = people.id;
END;

DROP TRIGGER uncount_moved_change;
CREATE TRIGGER uncount_moved_change BEFORE UPDATE OF entry_id ON revisions
WHEN OLD.entry_id <> NEW.entry_id
BEGIN
  UPDATE people SET
    changes = changes - 1,
    records_created = records_created - (OLD.kind = 'create'),
    evidence_added = evidence_added - (OLD.kind = 'sighting'),
    edits_made = edits_made - (OLD.kind IN ('edit','revert','sighting_edit')),
    curation_actions = curation_actions - (OLD.kind IN ('merge','unmerge','hide','unhide','redact'))
  WHERE id = (SELECT account FROM visible_revisions WHERE id = OLD.id);
END;

DROP TRIGGER recount_moved_change;
CREATE TRIGGER recount_moved_change AFTER UPDATE OF entry_id ON revisions
WHEN OLD.entry_id <> NEW.entry_id
BEGIN
  UPDATE people SET
    changes = changes + 1,
    records_created = records_created + (NEW.kind = 'create'),
    evidence_added = evidence_added + (NEW.kind = 'sighting'),
    edits_made = edits_made + (NEW.kind IN ('edit','revert','sighting_edit')),
    curation_actions = curation_actions + (NEW.kind IN ('merge','unmerge','hide','unhide','redact'))
  WHERE id = (SELECT account FROM visible_revisions WHERE id = NEW.id);
END;
