CREATE TABLE IF NOT EXISTS project_session_refs (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, session_id)
) STRICT;

CREATE INDEX IF NOT EXISTS project_session_refs_session
  ON project_session_refs(session_id);
CREATE INDEX IF NOT EXISTS project_session_refs_project_created
  ON project_session_refs(project_id, created_at DESC, session_id DESC);

-- Idempotently backfill valid project session references while excluding the internal
-- channel-assistant project, unpromoted side chats, unfinished forks, and orphan sessions.
INSERT OR IGNORE INTO project_session_refs (project_id, session_id, created_at)
SELECT
  json_extract(s.data, '$.projectId') AS project_id,
  s.id AS session_id,
  CASE
    WHEN json_type(s.data, '$.createdAt') = 'text' THEN json_extract(s.data, '$.createdAt')
    ELSE ''
  END AS created_at
FROM sessions s
INNER JOIN projects p
  ON p.id = json_extract(s.data, '$.projectId')
LEFT JOIN side_chats sc
  ON sc.session_id = s.id
WHERE json_type(s.data, '$.projectId') = 'text'
  AND json_extract(s.data, '$.projectId') <> 'channel-assistant'
  AND COALESCE(json_extract(s.data, '$.creatingFork'), 0) = 0
  AND (sc.session_id IS NULL OR sc.promoted = 1);

PRAGMA user_version=23;
