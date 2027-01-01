-- Engine identities belong to Atelier sessions. Never copy transcripts or credentials.
CREATE TABLE interop_bindings_next (
  session_id TEXT PRIMARY KEY NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  engine TEXT NOT NULL CHECK (engine IN ('claude','codex','acp','opencode','pi')),
  profile_id TEXT NOT NULL DEFAULT '',
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  worktree_id TEXT,
  native_session_id TEXT,
  generation INTEGER NOT NULL CHECK (generation BETWEEN 0 AND 9007199254740991),
  updated_at TEXT NOT NULL,
  CHECK (project_id IS NOT NULL OR worktree_id IS NULL)
) STRICT;
INSERT INTO interop_bindings_next
  (session_id, engine, profile_id, project_id, worktree_id, native_session_id, generation, updated_at)
  SELECT session_id, engine, profile_id, project_id, worktree_id, native_session_id, generation, updated_at
  FROM interop_bindings;
DROP TABLE interop_bindings;
ALTER TABLE interop_bindings_next RENAME TO interop_bindings;
CREATE UNIQUE INDEX interop_native_owner ON interop_bindings(engine, profile_id, native_session_id);
PRAGMA user_version = 41;
