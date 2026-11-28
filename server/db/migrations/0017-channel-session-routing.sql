ALTER TABLE channel_sessions ADD COLUMN route_revision TEXT NOT NULL DEFAULT '';
ALTER TABLE channel_sessions ADD COLUMN assistant_session_id TEXT;

PRAGMA user_version = 17;
