-- Mark built-in automated sync/maintenance actors (Glyph Atlas, Catalogue maintenance, IRG ORT)
-- as agent = 1 so their revisions carry the agent flag (via trigger revision_agent_person)
-- and display with the agent badge under the Agents history filter.
UPDATE people SET agent = 1 WHERE id IN ('00000000a71a', '00000000a4c1', '000000001260') AND agent = 0;
