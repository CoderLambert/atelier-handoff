CREATE TABLE agents (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data))) STRICT;
CREATE TABLE agentRevisions (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data))) STRICT;
CREATE INDEX agents_project ON agents(json_extract(data,'$.projectId'));
CREATE INDEX agent_revisions_project ON agentRevisions(json_extract(data,'$.projectId'));
CREATE UNIQUE INDEX agent_revision_version ON agentRevisions(json_extract(data,'$.agentId'),json_extract(data,'$.version'));
CREATE TRIGGER agent_revisions_immutable_update BEFORE UPDATE ON agentRevisions BEGIN
  SELECT RAISE(ABORT, 'Agent revisions are immutable.');
END;
CREATE TRIGGER agent_revisions_immutable_delete BEFORE DELETE ON agentRevisions BEGIN
  SELECT RAISE(ABORT, 'Agent revisions are immutable.');
END;
PRAGMA user_version=3;
