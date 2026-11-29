CREATE TABLE side_chats (
  session_id TEXT PRIMARY KEY NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  -- Kept as provenance after promotion and subsequent deletion of the parent.
  parent_session_id TEXT NOT NULL CHECK(parent_session_id <> session_id),
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  mode TEXT NOT NULL CHECK(mode IN ('discussion', 'project')),
  created_at TEXT NOT NULL,
  anchor_message_id TEXT,
  context_state TEXT NOT NULL CHECK(context_state IN ('none', 'ready', 'limited')),
  promoted INTEGER NOT NULL CHECK(promoted IN (0, 1)),
  empty INTEGER NOT NULL CHECK(empty IN (0, 1)),
  requested_anchor_message_id TEXT,
  seed TEXT NOT NULL CHECK(json_valid(seed)),
  route_key TEXT
) STRICT;

CREATE INDEX side_chats_parent ON side_chats(parent_session_id, promoted, created_at DESC, session_id DESC);
CREATE INDEX side_chats_visibility ON side_chats(promoted, session_id);
CREATE INDEX side_chats_project ON side_chats(project_id);
PRAGMA user_version=19;
