-- A citation names the kind of publication it comes from, and a periodical's volume and number. They are
-- part of the source's identity: one article in two volumes is two sources.
ALTER TABLE sources ADD COLUMN publication_kind TEXT CHECK (publication_kind IS NULL OR publication_kind IN ('book','journal','newspaper','website','other'));
ALTER TABLE sources ADD COLUMN volume TEXT;
ALTER TABLE sources ADD COLUMN number TEXT;
CREATE INDEX sources_publication_kind_by_publisher ON sources(publisher_id, publication_kind) WHERE records > 0 AND publication_kind IS NOT NULL;
