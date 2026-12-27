-- A record whose status compares it to another character names that character: the encoded character a
-- variant or homograph is measured against, or the one a unifiable form unifies with. Every save writes
-- it; `scripts/sweep-status-of.ts` fills it for records saved before.
ALTER TABLE entries ADD COLUMN status_of TEXT;
