-- A person who may not add or edit for a while: a pause ends by itself at `until`, a stop only when it is lifted.
-- `ip_hash` is kept for a person without an account: new visitors behind that address are asked to sign in.
CREATE TABLE holds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person TEXT NOT NULL REFERENCES people(id),
  kind TEXT NOT NULL CHECK (kind IN ('pause', 'stop')),
  at TEXT NOT NULL,
  by TEXT NOT NULL REFERENCES people(id),
  note TEXT NOT NULL,
  records TEXT NOT NULL DEFAULT '[]',
  until TEXT,
  ip_hash TEXT,
  ended_at TEXT,
  ended_by TEXT REFERENCES people(id),
  CHECK ((kind = 'pause') = (until IS NOT NULL))
);
CREATE INDEX holds_by_person ON holds(person, id);
CREATE INDEX holds_by_address ON holds(ip_hash) WHERE ip_hash IS NOT NULL AND ended_at IS NULL;

-- Who may stop a person without an end and lift that: a moderator with this mark. It is set in the database alone.
ALTER TABLE people ADD COLUMN admin INTEGER NOT NULL DEFAULT 0;
UPDATE people SET admin = 1 WHERE id = 'c670d358-b763-4225-a934-423a16d1baf4';
-- Where a refused record came from, for a person without an account of whom nothing else was saved.
ALTER TABLE refusals ADD COLUMN ip_hash TEXT;
