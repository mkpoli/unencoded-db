-- Who else took up a character its maker published, and where: a self-made character needs both, beside the
-- place it was published in, which the citation of the evidence names.
ALTER TABLE sightings ADD COLUMN reaction_by TEXT;
ALTER TABLE sightings ADD COLUMN reaction_where TEXT;
