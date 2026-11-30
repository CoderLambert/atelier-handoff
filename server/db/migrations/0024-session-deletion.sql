CREATE TABLE IF NOT EXISTS session_deletions (
  id TEXT PRIMARY KEY NOT NULL,
  root_session_id TEXT NOT NULL UNIQUE,
  request_parent_session_id TEXT,
  version TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  retry_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT,
  completed_at TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS session_deletions_pending ON session_deletions(retry_at, id)
  WHERE completed_at IS NULL;

-- Retain only the operation and ID receipt after physical deletion; no FK to sessions.
CREATE TABLE IF NOT EXISTS session_deletion_members (
  session_id TEXT PRIMARY KEY NOT NULL,
  operation_id TEXT NOT NULL REFERENCES session_deletions(id) ON DELETE CASCADE,
  parent_session_id TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS session_deletion_members_operation
  ON session_deletion_members(operation_id, session_id);

PRAGMA user_version = 24;
