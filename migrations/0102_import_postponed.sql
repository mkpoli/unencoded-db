-- Postponed (deferred) review state for bulk-imported records that need further checking.
ALTER TABLE imports ADD COLUMN postponed INTEGER NOT NULL DEFAULT 0;

ALTER TABLE entries ADD COLUMN postponed_at TEXT;
ALTER TABLE entries ADD COLUMN postponed_by TEXT REFERENCES people(id);
ALTER TABLE entries ADD COLUMN postponed_reason TEXT;
ALTER TABLE entries ADD COLUMN postponed_note TEXT;

CREATE INDEX entries_import_awaiting ON entries(import_id, id) WHERE import_id IS NOT NULL AND reviewed_at IS NULL AND postponed_at IS NULL AND merged_into IS NULL AND hidden_at IS NULL;
CREATE INDEX entries_import_postponed ON entries(import_id, id) WHERE import_id IS NOT NULL AND postponed_at IS NOT NULL AND reviewed_at IS NULL AND merged_into IS NULL AND hidden_at IS NULL;
