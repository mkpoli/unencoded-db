-- Where a sighting's form was written or used, kept apart from where its source was published.
ALTER TABLE sightings ADD COLUMN location TEXT;
ALTER TABLE sightings ADD COLUMN lat REAL;
ALTER TABLE sightings ADD COLUMN lng REAL;
CREATE INDEX sightings_located ON sightings(entry_id, id) WHERE hidden_at IS NULL AND (location IS NOT NULL OR (lat IS NOT NULL AND lng IS NOT NULL));
