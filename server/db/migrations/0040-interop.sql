-- Engine identities belong to Atelier sessions. Never copy transcripts or credentials.
CREATE TABLE IF NOT EXISTS interop_bindings (
  session_id TEXT PRIMARY KEY NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  engine TEXT NOT NULL CHECK (engine IN ('claude','codex','acp')),
  profile_id TEXT NOT NULL DEFAULT '',
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  worktree_id TEXT,
  native_session_id TEXT,
  generation INTEGER NOT NULL CHECK (generation BETWEEN 0 AND 9007199254740991),
  updated_at TEXT NOT NULL,
  CHECK (project_id IS NOT NULL OR worktree_id IS NULL)
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS interop_native_owner
  ON interop_bindings(engine, profile_id, native_session_id);

CREATE TABLE IF NOT EXISTS interop_tasks (
  task_id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  parent_run_id TEXT NOT NULL,
  source_session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  target_session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  source_generation INTEGER NOT NULL CHECK (source_generation BETWEEN 0 AND 9007199254740991),
  target_generation INTEGER NOT NULL CHECK (target_generation BETWEEN 0 AND 9007199254740991),
  status TEXT NOT NULL CHECK (status IN ('queued','accepted','running','completed','failed','cancelled','uncertain')),
  deadline TEXT NOT NULL,
  result_ref TEXT,
  cancel_reason TEXT,
  updated_at TEXT NOT NULL,
  CHECK (source_session_id <> target_session_id),
  CHECK (status = 'completed' OR result_ref IS NULL),
  CHECK (status = 'cancelled' OR cancel_reason IS NULL)
) STRICT;
CREATE INDEX IF NOT EXISTS interop_tasks_parent ON interop_tasks(parent_run_id, status, task_id);
CREATE INDEX IF NOT EXISTS interop_tasks_target ON interop_tasks(target_session_id, status, task_id);

CREATE TABLE IF NOT EXISTS interop_messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  source_session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  target_session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL REFERENCES interop_tasks(task_id) ON DELETE CASCADE,
  envelope_json TEXT NOT NULL CHECK (json_valid(envelope_json) AND length(CAST(envelope_json AS BLOB)) <= 65536),
  created_at TEXT NOT NULL,
  claimed_at TEXT,
  CHECK (source_session_id <> target_session_id)
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS interop_message_identity ON interop_messages(source_session_id, message_id);
CREATE INDEX IF NOT EXISTS interop_inbox ON interop_messages(target_session_id, seq);
CREATE INDEX IF NOT EXISTS interop_task_messages ON interop_messages(task_id, seq);

PRAGMA user_version = 40;
