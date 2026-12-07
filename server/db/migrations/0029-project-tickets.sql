CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY NOT NULL,
  seq INTEGER NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  base_branch TEXT NOT NULL,
  branch TEXT NOT NULL,
  use_worktree INTEGER NOT NULL DEFAULT 1,
  worktree_id TEXT REFERENCES git_worktrees(id) ON DELETE SET NULL,
  worktree_cleaned INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  attention_kind TEXT,
  skip_plan INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT
) STRICT;

CREATE INDEX IF NOT EXISTS idx_tickets_project_status ON tickets(project_id, status, sort_order);
CREATE INDEX IF NOT EXISTS idx_tickets_status_updated ON tickets(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS ticket_stages (
  id TEXT PRIMARY KEY NOT NULL,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  status TEXT NOT NULL,
  permission_tier TEXT NOT NULL,
  summary TEXT,
  feedback TEXT,
  session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(ticket_id, seq)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_ticket_stages_ticket_seq ON ticket_stages(ticket_id, seq);

CREATE TABLE IF NOT EXISTS ticket_session_refs (
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  stage_id TEXT NOT NULL REFERENCES ticket_stages(id) ON DELETE CASCADE,
  session_id TEXT PRIMARY KEY NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  worktree_id TEXT REFERENCES git_worktrees(id) ON DELETE SET NULL,
  role TEXT NOT NULL DEFAULT 'primary',
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_ticket_session_refs_ticket ON ticket_session_refs(ticket_id);
CREATE INDEX IF NOT EXISTS idx_ticket_session_refs_project ON ticket_session_refs(project_id);

PRAGMA user_version=29;
