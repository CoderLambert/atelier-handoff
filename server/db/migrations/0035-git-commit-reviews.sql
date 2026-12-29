-- v35: Add SQLite STRICT git_commit_file_reviews and git_commit_review_comments tables for persistent per-commit file review state and extensible review comments.
CREATE TABLE IF NOT EXISTS git_commit_file_reviews (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  commit_oid TEXT NOT NULL,
  file_path TEXT NOT NULL,
  viewed INTEGER NOT NULL DEFAULT 1 CHECK (viewed IN (0, 1)),
  note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (project_id, commit_oid, file_path)
) STRICT;

CREATE INDEX IF NOT EXISTS idx_git_commit_file_reviews_commit
  ON git_commit_file_reviews (project_id, commit_oid);

CREATE TABLE IF NOT EXISTS git_commit_review_comments (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  commit_oid TEXT NOT NULL,
  file_path TEXT NOT NULL DEFAULT '',
  line_side TEXT CHECK (line_side IS NULL OR line_side IN ('old', 'new')),
  line_number INTEGER CHECK (line_number IS NULL OR line_number >= 1),
  body TEXT NOT NULL CHECK (length(trim(body)) > 0),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX IF NOT EXISTS idx_git_commit_review_comments_commit
  ON git_commit_review_comments (project_id, commit_oid, file_path);

PRAGMA user_version = 35;
