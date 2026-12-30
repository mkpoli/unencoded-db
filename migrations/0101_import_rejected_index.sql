-- Partial index for counting and paginating rejected (contributor-retired) records of a single import batch.
CREATE INDEX entries_import_rejected ON entries(import_id, id) WHERE import_id IS NOT NULL AND hidden_at IS NOT NULL AND removed_by IS NOT NULL AND merged_into IS NULL;
