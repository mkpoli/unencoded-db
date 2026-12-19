-- A citation can name an audiovisual product (tape, VCD, DVD) or an electronic publication (CD-ROM, game disc)
-- as its kind of publication.
ALTER TABLE sources ADD COLUMN publication_kind_next TEXT
  CHECK (publication_kind_next IS NULL OR publication_kind_next IN ('book','journal','newspaper','audiovisual','electronic','website','other'));
UPDATE sources SET publication_kind_next = publication_kind WHERE publication_kind IS NOT NULL;
DROP INDEX sources_publication_kind_by_publisher;
ALTER TABLE sources DROP COLUMN publication_kind;
ALTER TABLE sources RENAME COLUMN publication_kind_next TO publication_kind;
CREATE INDEX sources_publication_kind_by_publisher ON sources(publisher_id, publication_kind) WHERE records > 0 AND publication_kind IS NOT NULL;
