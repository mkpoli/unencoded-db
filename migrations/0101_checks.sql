-- A person whose new records wait for a moderator before they are shown. `streak` counts the records passed one after the
-- other; the check ends by itself at the fifth, or when a moderator ends it. `waiting` counts the records that still wait.
CREATE TABLE checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person TEXT NOT NULL REFERENCES people(id),
  at TEXT NOT NULL,
  by TEXT NOT NULL REFERENCES people(id),
  note TEXT NOT NULL,
  ip_hash TEXT,
  streak INTEGER NOT NULL DEFAULT 0,
  waiting INTEGER NOT NULL DEFAULT 0,
  ended_at TEXT,
  ended_by TEXT REFERENCES people(id)
);
CREATE INDEX checks_by_person ON checks(person, id);
CREATE INDEX checks_running ON checks(person, id) WHERE ended_at IS NULL;
CREATE INDEX checks_open ON checks(id) WHERE ended_at IS NULL OR waiting > 0;
CREATE INDEX checks_by_address ON checks(ip_hash) WHERE ip_hash IS NOT NULL AND ended_at IS NULL;

-- Set while the record waits, hidden, and kept when it is not passed: its number is then out of use (`removed_by`) and what it
-- held was never shown.
ALTER TABLE entries ADD COLUMN check_id INTEGER REFERENCES checks(id);
CREATE INDEX entries_by_check ON entries(check_id, id) WHERE check_id IS NOT NULL;
