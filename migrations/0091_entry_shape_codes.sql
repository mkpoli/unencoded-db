-- Derived shape-code index (Cangjie 5, Wubi 86, Four-Corner, Ashide, Five-Stroke)
-- computed from each live record's IDS claims for prefix IME lookup and browse search.
CREATE TABLE entry_shape_codes (
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  method TEXT NOT NULL,
  code TEXT NOT NULL,
  PRIMARY KEY (method, code, entry_id)
) WITHOUT ROWID;

CREATE INDEX entry_shape_codes_entry ON entry_shape_codes(entry_id, method, code);
