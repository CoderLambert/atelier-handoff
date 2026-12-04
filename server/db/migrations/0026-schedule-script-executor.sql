ALTER TABLE scheduled_tasks ADD COLUMN executor_kind TEXT NOT NULL DEFAULT 'agent';
ALTER TABLE scheduled_tasks ADD COLUMN script_cwd TEXT;
ALTER TABLE scheduled_tasks ADD COLUMN script_env_policy TEXT NOT NULL DEFAULT 'host_inherit';
ALTER TABLE scheduled_tasks ADD COLUMN callback_condition TEXT;
ALTER TABLE scheduled_tasks ADD COLUMN callback_task_id TEXT;
ALTER TABLE scheduled_tasks ADD COLUMN notify_telegram INTEGER NOT NULL DEFAULT 0;

ALTER TABLE scheduled_task_runs ADD COLUMN exit_code INTEGER;
ALTER TABLE scheduled_task_runs ADD COLUMN duration_ms INTEGER;
ALTER TABLE scheduled_task_runs ADD COLUMN stdout TEXT;
ALTER TABLE scheduled_task_runs ADD COLUMN stderr TEXT;
ALTER TABLE scheduled_task_runs ADD COLUMN output_truncated INTEGER NOT NULL DEFAULT 0;
ALTER TABLE scheduled_task_runs ADD COLUMN output_hash TEXT;
ALTER TABLE scheduled_task_runs ADD COLUMN output_changed INTEGER;

PRAGMA user_version=26;
