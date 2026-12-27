CREATE TABLE pending_messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  request_key TEXT NOT NULL UNIQUE,
  body_hash TEXT NOT NULL,
  data TEXT NOT NULL CHECK(json_valid(data)),
  withdrawn INTEGER NOT NULL DEFAULT 0,
  paused INTEGER NOT NULL DEFAULT 0,
  error TEXT
) STRICT;
CREATE INDEX pending_messages_session ON pending_messages(session_id, seq) WHERE withdrawn=0;
PRAGMA user_version=4;
