-- Match the leading U+ code read by encodedCharacter. Keep the contributor's spelling and any annotation.
ALTER TABLE claims ADD COLUMN unicode_point TEXT GENERATED ALWAYS AS (
  CASE WHEN kind = 'encoding' AND json_extract(data, '$.charset') = 'unicode'
    AND value GLOB '[Uu]+[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]*'
  THEN upper(ltrim(substr(value, 3, CASE
    WHEN substr(value, 7, 1) NOT GLOB '[0-9A-Fa-f]' THEN 4
    WHEN substr(value, 8, 1) NOT GLOB '[0-9A-Fa-f]' THEN 5
    WHEN substr(value, 9, 1) NOT GLOB '[0-9A-Fa-f]' THEN 6
  END), '0')) END
) VIRTUAL;

CREATE INDEX claims_by_unicode ON claims(unicode_point, entry_id) WHERE unicode_point IS NOT NULL;
