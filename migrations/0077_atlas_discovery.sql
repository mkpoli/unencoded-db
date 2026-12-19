-- Unencoded IDS descriptions already discovered from Glyph Atlas (whether newly created or matched
-- to an existing entry). Rows are kept even if the created entry is later merged or hidden, so a
-- later sync never recreates a dismissed or merged character.
CREATE TABLE atlas_discovered (
  ids TEXT PRIMARY KEY,
  entry_id INTEGER REFERENCES entries(id),
  discovered_at TEXT NOT NULL
) WITHOUT ROWID;

-- Keyset cursor for bounded periodic discovery over Glyph Atlas's `/layers/described`.
CREATE TABLE atlas_discovery_cursor (
  id INTEGER PRIMARY KEY CHECK (id = 0),
  cursor TEXT,
  updated_at TEXT NOT NULL
) WITHOUT ROWID;
