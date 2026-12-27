-- Homograph relation claims by record, so the comparison table reads only homograph relations instead of
-- scanning all claims.
CREATE INDEX claims_homograph ON claims(entry_id, id) WHERE kind = 'relation' AND json_extract(data, '$.relationship') = 'homograph';
