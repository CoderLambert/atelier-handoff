CREATE TABLE IF NOT EXISTS branch_orchestration_waves (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  parent_branch TEXT NOT NULL,
  base_commit TEXT NOT NULL,
  checkpoint_commit TEXT,
  design_doc_path TEXT,
  status TEXT NOT NULL DEFAULT 'planning',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_branch_waves_project_updated
  ON branch_orchestration_waves(project_id, updated_at DESC, id);

CREATE TABLE IF NOT EXISTS branch_orchestration_tasks (
  id TEXT PRIMARY KEY NOT NULL,
  wave_id TEXT NOT NULL REFERENCES branch_orchestration_waves(id) ON DELETE CASCADE,
  ticket_id TEXT REFERENCES tickets(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  branch_name TEXT NOT NULL,
  base_commit TEXT NOT NULL,
  executor TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  exclusive_paths_json TEXT NOT NULL DEFAULT '[]',
  shared_append_paths_json TEXT NOT NULL DEFAULT '[]',
  verification_commands_json TEXT NOT NULL DEFAULT '[]',
  prompt_text TEXT NOT NULL DEFAULT '',
  depends_on_task_ids_json TEXT NOT NULL DEFAULT '[]',
  local_binding_json TEXT,
  cloud_binding_json TEXT,
  pending_approval_json TEXT,
  git_state_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(wave_id, branch_name)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_branch_tasks_wave_status
  ON branch_orchestration_tasks(wave_id, status, id);
CREATE INDEX IF NOT EXISTS idx_branch_tasks_ticket
  ON branch_orchestration_tasks(ticket_id);

PRAGMA user_version=32;
