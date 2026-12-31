-- Historical tasks have no role snapshot. Never derive identity from kind.
ALTER TABLE subagents ADD COLUMN agent_type TEXT;
ALTER TABLE subagents ADD COLUMN display_name TEXT;
ALTER TABLE subagents ADD COLUMN role_version TEXT;
ALTER TABLE subagents ADD COLUMN role_source TEXT;
PRAGMA user_version = 36;
