-- Store an optional sub-script tag on composition parts so characters containing
-- components from another script or symbol system (e.g. 蘇州碼子, kana, bopomofo)
-- are automatically filed under that script and under 混種字 (Hybrid-script character).
ALTER TABLE entry_part_roles ADD COLUMN script TEXT NOT NULL DEFAULT '';

-- Partial covering indexes: only rows with an explicit component script enter the index.
CREATE INDEX entry_part_roles_by_entry_script ON entry_part_roles(entry_id, script) WHERE script != '';
CREATE INDEX entry_part_roles_by_script ON entry_part_roles(script, entry_id) WHERE script != '';

-- Guard part_function_counts against empty buckets when a part carries only a script annotation.
DROP TRIGGER count_part_role;
DROP TRIGGER uncount_part_role;

CREATE TRIGGER count_part_role AFTER INSERT ON entry_part_roles
BEGIN
  INSERT INTO part_function_counts(part, func, n)
  SELECT NEW.part, NEW.bucket, 1 WHERE NEW.bucket != ''
  ON CONFLICT(part, func) DO UPDATE SET n = n + 1;
  INSERT INTO part_counts(part, n) VALUES (NEW.part, 1)
  ON CONFLICT(part) DO UPDATE SET n = n + 1;
END;

CREATE TRIGGER uncount_part_role AFTER DELETE ON entry_part_roles
BEGIN
  DELETE FROM part_function_counts WHERE OLD.bucket != '' AND part = OLD.part AND func = OLD.bucket AND n <= 1;
  UPDATE part_function_counts SET n = n - 1 WHERE OLD.bucket != '' AND part = OLD.part AND func = OLD.bucket;
  DELETE FROM part_counts WHERE part = OLD.part AND n <= 1;
  UPDATE part_counts SET n = n - 1 WHERE part = OLD.part;
END;
