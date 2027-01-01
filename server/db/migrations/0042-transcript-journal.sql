ALTER TABLE sessions ADD COLUMN transcript_project_id TEXT
  GENERATED ALWAYS AS (json_extract(data, '$.projectId')) VIRTUAL;
ALTER TABLE sessions ADD COLUMN transcript_creating_fork INTEGER
  GENERATED ALWAYS AS (coalesce(json_extract(data, '$.creatingFork'), 0)) VIRTUAL;

CREATE TABLE transcript_state (
  session_id TEXT PRIMARY KEY NOT NULL,
  generation TEXT NOT NULL,
  watermark INTEGER NOT NULL DEFAULT 0,
  retained_after INTEGER NOT NULL DEFAULT 0,
  next_position INTEGER NOT NULL DEFAULT 1,
  authority TEXT NOT NULL DEFAULT 'unset' CHECK (authority IN ('unset', 'project', 'mixed', 'invalid')),
  project_id TEXT
) STRICT;
CREATE TABLE transcript_entries (
  session_id TEXT NOT NULL REFERENCES transcript_state(session_id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  position INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  run_id TEXT,
  kind TEXT NOT NULL,
  source_table TEXT NOT NULL,
  source_id TEXT NOT NULL,
  message_id TEXT,
  active_control INTEGER NOT NULL CHECK (active_control IN (0, 1)),
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  fingerprint TEXT,
  question INTEGER NOT NULL DEFAULT 0 CHECK (question IN (0,1)),
  PRIMARY KEY (session_id, id)
) STRICT;
CREATE UNIQUE INDEX transcript_entry_position ON transcript_entries(session_id, position);
CREATE INDEX transcript_entry_questions ON transcript_entries(session_id,question,position);
CREATE INDEX transcript_entry_run ON transcript_entries(session_id, run_id, position);
CREATE INDEX transcript_entry_control ON transcript_entries(session_id, active_control, position);
CREATE INDEX transcript_entry_run_control ON transcript_entries(session_id, run_id, active_control, position);
CREATE INDEX transcript_entry_message ON transcript_entries(session_id, message_id, kind);
CREATE INDEX transcript_entry_source ON transcript_entries(session_id, source_table, source_id, position);

CREATE TABLE transcript_changes (
  session_id TEXT NOT NULL REFERENCES transcript_state(session_id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  PRIMARY KEY (session_id, seq)
) STRICT;

-- A pending source key may exist during a transaction only. Store drains it before committing.
CREATE TABLE transcript_pending_guard (
  token INTEGER PRIMARY KEY CHECK (token <> 1)
) STRICT;
CREATE TABLE transcript_pending_sources (
  queue_order INTEGER PRIMARY KEY,
  session_id TEXT NOT NULL,
  source_table TEXT NOT NULL,
  source_id TEXT NOT NULL,
  guard INTEGER NOT NULL DEFAULT 1 REFERENCES transcript_pending_guard(token)
    DEFERRABLE INITIALLY DEFERRED,
  UNIQUE (session_id, source_table, source_id)
) STRICT;
CREATE INDEX transcript_pending_by_session ON transcript_pending_sources(session_id);

CREATE TRIGGER transcript_clear_deleted_session AFTER DELETE ON sessions BEGIN
  DELETE FROM transcript_state WHERE session_id = OLD.id;
  DELETE FROM transcript_pending_sources WHERE session_id = OLD.id;
END;

PRAGMA user_version=42;
