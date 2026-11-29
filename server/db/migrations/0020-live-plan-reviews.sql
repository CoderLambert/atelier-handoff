-- Plan bodies and SDK call identities must not travel in the session snapshot.
CREATE TABLE IF NOT EXISTS live_plan_reviews (
  revision TEXT PRIMARY KEY NOT NULL,
  run_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  sdk_session_id TEXT NOT NULL,
  tool_use_id TEXT NOT NULL,
  workspace_binding TEXT NOT NULL,
  text TEXT NOT NULL CHECK(length(text) > 0),
  action TEXT CHECK(action IN ('approve', 'revise', 'dismiss')),
  feedback TEXT,
  FOREIGN KEY (run_id, session_id) REFERENCES runs(id, session_id) ON DELETE CASCADE,
  UNIQUE (run_id, sdk_session_id, tool_use_id),
  CHECK(action IS NOT NULL OR feedback IS NULL)
) STRICT;
PRAGMA user_version=20;
