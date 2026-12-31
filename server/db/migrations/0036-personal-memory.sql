-- v36: Store confirmed, closed personal choices once per data root and opt-outs per project.
CREATE TABLE IF NOT EXISTS personal_memory (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL CHECK (revision >= 0),
  choices_json TEXT NOT NULL CHECK (json_valid(choices_json) AND json_type(choices_json) = 'array')
) STRICT;

INSERT INTO personal_memory (id, revision, choices_json) VALUES (1, 0, '[]')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS personal_memory_projects (
  project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1))
) STRICT;

PRAGMA user_version = 36;
