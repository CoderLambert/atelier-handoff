-- v38: Keep reviewed experience separate from the learning budget.
CREATE TABLE IF NOT EXISTS memory_experience (
  project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  state_json TEXT NOT NULL CHECK (
    length(CAST(state_json AS BLOB)) <= 131072
    AND json_valid(state_json)
    AND json_type(state_json, '$.revision') IS 'integer'
    AND json_extract(state_json, '$.revision') = revision
  )
) STRICT;

-- SQLite orders equal run IDs by rowid, so a reverse scan stops at LIMIT.
CREATE INDEX IF NOT EXISTS tools_run_order ON tools(run_id);

PRAGMA user_version = 38;
