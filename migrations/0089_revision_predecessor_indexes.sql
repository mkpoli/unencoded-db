-- Partial indexes for O(log N) predecessor snapshot lookups in history diffs.
CREATE INDEX revisions_entry_snapshots ON revisions(entry_id, id)
  WHERE sighting_id IS NULL AND kind IN ('create', 'edit', 'revert', 'merge', 'unmerge');

CREATE INDEX revisions_sighting_snapshots ON revisions(entry_id, sighting_id, id)
  WHERE sighting_id IS NOT NULL AND kind IN ('sighting', 'sighting_edit');
