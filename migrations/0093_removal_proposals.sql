-- What a report proposes, sent by someone who may not do it: the reason for retiring its record's number, or the
-- record it should be merged with. Both are null for any other report.
ALTER TABLE reports ADD COLUMN removal TEXT;
ALTER TABLE reports ADD COLUMN merge_with INTEGER REFERENCES entries(id);
