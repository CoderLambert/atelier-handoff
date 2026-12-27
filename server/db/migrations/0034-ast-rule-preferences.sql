-- v34: Add SQLite STRICT ast_rule_preferences table for per-project local AST rule enablement and notes.
CREATE TABLE IF NOT EXISTS ast_rule_preferences (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  rule_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  local_note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (project_id, rule_id)
) STRICT;

PRAGMA user_version = 34;
