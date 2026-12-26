-- v33: Add wave coordinator_session_id and SQLite STRICT branch_orchestration_events timeline table.
ALTER TABLE branch_orchestration_waves
  ADD COLUMN coordinator_session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS branch_orchestration_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wave_id TEXT NOT NULL REFERENCES branch_orchestration_waves(id) ON DELETE CASCADE,
  task_id TEXT REFERENCES branch_orchestration_tasks(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (category IN ('git', 'verify', 'execution', 'coordination')),
  kind TEXT NOT NULL,
  actor TEXT NOT NULL CHECK (actor IN ('system', 'user', 'cloud-agent', 'coordinator-agent')),
  title TEXT NOT NULL,
  summary TEXT,
  commit_sha TEXT,
  log_stream_id TEXT,
  session_id TEXT,
  payload_json TEXT,
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_branch_events_wave_id
  ON branch_orchestration_events(wave_id, id DESC);

CREATE INDEX IF NOT EXISTS idx_branch_events_wave_task_id
  ON branch_orchestration_events(wave_id, task_id, id DESC);

PRAGMA user_version = 33;
