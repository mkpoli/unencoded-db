-- A warning to a person whose records were taken out or refused for want of a source. Without `by` the site gave it.
-- `records` lists what it is about: the ids of records, and the descriptions of new ones that were refused.
-- One the site gave is cleared when enough of what it names has a source.
CREATE TABLE warnings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person TEXT NOT NULL REFERENCES people(id),
  at TEXT NOT NULL,
  by TEXT REFERENCES people(id),
  note TEXT,
  records TEXT NOT NULL DEFAULT '[]',
  confirmed_at TEXT,
  cleared_at TEXT
);
CREATE INDEX warnings_by_person ON warnings(person, id);
-- New records the site refused for want of a source, one row for each person and description.
CREATE TABLE refusals (
  person TEXT NOT NULL REFERENCES people(id),
  ids TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (person, ids)
) WITHOUT ROWID;
CREATE INDEX entries_retired_by_creator ON entries(created_by, hidden_at) WHERE removed_by IS NOT NULL AND hidden_at IS NOT NULL;
CREATE INDEX warnings_open ON warnings(person, id) WHERE confirmed_at IS NULL AND cleared_at IS NULL;
