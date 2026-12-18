-- A record whose status compares it to another character names that character: the encoded character a
-- variant or homograph is measured against, or the one a unifiable form unifies with. It is the related
-- value of the first claim, by position, that meets the status rule (see 0008_derived_status.sql).
ALTER TABLE entries ADD COLUMN status_of TEXT;

WITH decisive(entry_id, relationship, value, position) AS (
  SELECT entry_id, json_extract(data, '$.relationship'), value, position FROM claims
  WHERE kind = 'relation' AND upper(ltrim(value)) NOT LIKE 'R+%'
), encoded(entry_id, relationship, value, position) AS (
  SELECT * FROM decisive
  WHERE length(value) = 1
    AND unicode(value) NOT BETWEEN 0xE000 AND 0xF8FF
    AND unicode(value) NOT BETWEEN 0xF0000 AND 0x10FFFF
    AND unicode(value) NOT BETWEEN 0x2FF0 AND 0x2FFF
    AND unicode(value) <> 0x31EF
)
UPDATE entries SET status_of = CASE status
  WHEN 'unifiable' THEN (SELECT value FROM decisive d WHERE d.entry_id = entries.id AND d.relationship = 'unifiable' ORDER BY position LIMIT 1)
  WHEN 'homograph' THEN (SELECT value FROM encoded v WHERE v.entry_id = entries.id AND v.relationship = 'homograph' ORDER BY position LIMIT 1)
  WHEN 'variant' THEN (SELECT value FROM encoded v WHERE v.entry_id = entries.id AND v.relationship IN ('variant', 'simplified', 'erroneous') ORDER BY position LIMIT 1)
END
WHERE status IN ('unifiable', 'homograph', 'variant');
