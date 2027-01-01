-- Skip redundant revisions.agent rewrites (and partial-index churn on revisions_by_agents /
-- revisions_by_people) when the row already carries the actor's agent flag, e.g. during bulk
-- imports or app writes that supply agent directly on INSERT, or when actor changes between
-- two actors with the same agent flag.
DROP TRIGGER IF EXISTS revision_agent_insert;
CREATE TRIGGER revision_agent_insert AFTER INSERT ON revisions
WHEN NEW.agent <> COALESCE((SELECT agent FROM people WHERE id = NEW.actor), 0)
BEGIN
  UPDATE revisions SET agent = COALESCE((SELECT agent FROM people WHERE id = NEW.actor), 0) WHERE id = NEW.id;
END;

DROP TRIGGER IF EXISTS revision_agent_actor;
CREATE TRIGGER revision_agent_actor AFTER UPDATE OF actor ON revisions
WHEN NEW.agent <> COALESCE((SELECT agent FROM people WHERE id = NEW.actor), 0)
BEGIN
  UPDATE revisions SET agent = COALESCE((SELECT agent FROM people WHERE id = NEW.actor), 0) WHERE id = NEW.id;
END;

DROP TRIGGER IF EXISTS revision_agent_person;
CREATE TRIGGER revision_agent_person AFTER UPDATE OF agent ON people WHEN NEW.agent <> OLD.agent
BEGIN
  UPDATE revisions SET agent = NEW.agent WHERE actor = NEW.id AND agent <> NEW.agent;
END;
