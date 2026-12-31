-- v37: One bounded, revision-checked learning snapshot per project.
CREATE TABLE IF NOT EXISTS memory_learning (
  project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  state_json TEXT NOT NULL CHECK (
    length(CAST(state_json AS BLOB)) <= 16384
    AND json_valid(state_json)
    AND json_type(state_json, '$.revision') IS 'integer'
    AND json_extract(state_json, '$.revision') = revision
  )
) STRICT;

PRAGMA user_version = 37;
