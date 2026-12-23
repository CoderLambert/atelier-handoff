-- Level 2 Monaco Built-in: SQL
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

SELECT id, name FROM projects ORDER BY created_at DESC LIMIT 10;
