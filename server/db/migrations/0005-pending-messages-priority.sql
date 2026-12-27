ALTER TABLE pending_messages ADD COLUMN priority INTEGER NOT NULL DEFAULT 0;
ALTER TABLE pending_messages ADD COLUMN delivery TEXT CHECK(delivery IN ('waiting','sending','unknown'));
ALTER TABLE pending_messages ADD COLUMN target_run_id TEXT;
PRAGMA user_version=5;
