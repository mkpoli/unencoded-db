-- Exclude retired actors from sign-in and rankings until attribution repair completes.
UPDATE people SET banned_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE id IN ('00000000a71a', '00000000a4c1', '000000001260') AND banned_at IS NULL;

-- An older Worker may still have background tasks in flight during rollout.
-- Block recreation of retired identities even after the history repair removes them.
CREATE TRIGGER retired_person_insert BEFORE INSERT ON people
WHEN NEW.id IN ('00000000a71a', '00000000a4c1', '000000001260')
BEGIN
  SELECT RAISE(ABORT, 'retired service identity');
END;

CREATE TRIGGER retired_person_update BEFORE UPDATE OF id ON people
WHEN NEW.id IN ('00000000a71a', '00000000a4c1', '000000001260')
BEGIN
  SELECT RAISE(ABORT, 'retired service identity');
END;

DROP TRIGGER enqueue_atlas_entry;
DROP TRIGGER dequeue_atlas_entry;
DROP TRIGGER requeue_atlas_entry;
DROP TRIGGER move_atlas_sighting;
DROP TABLE atlas_sync_state;
DROP TABLE atlas_discovery_cursor;
DROP TABLE atlas_discovered;
DROP TABLE atlas_sightings;
