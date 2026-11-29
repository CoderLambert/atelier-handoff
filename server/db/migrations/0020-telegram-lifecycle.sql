CREATE TABLE telegram_updates (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  bot_id TEXT NOT NULL,
  update_id INTEGER NOT NULL CHECK(update_id BETWEEN 0 AND 9007199254740991),
  chat_id TEXT NOT NULL,
  sender_id TEXT,
  source_message_id TEXT,
  private_chat INTEGER NOT NULL CHECK(private_chat IN (0, 1)),
  -- Historical links survive removal of the binding, queue entry, or run.
  binding_id TEXT,
  route_revision TEXT,
  digest TEXT NOT NULL,
  text TEXT,
  state TEXT NOT NULL DEFAULT 'received'
    CHECK(state IN ('received', 'ignored', 'rejected', 'queued', 'running', 'outcome')),
  queue_id TEXT,
  run_id TEXT,
  delivery TEXT NOT NULL DEFAULT 'pending'
    CHECK(delivery IN ('pending', 'sending', 'sent', 'unknown', 'suppressed')),
  next_part INTEGER NOT NULL DEFAULT 0 CHECK(next_part BETWEEN 0 AND 9007199254740991),
  message_id TEXT,
  retry_at INTEGER NOT NULL DEFAULT 0 CHECK(retry_at >= 0),
  acknowledgement_unknown INTEGER NOT NULL DEFAULT 0 CHECK(acknowledgement_unknown IN (0, 1)),
  created_at TEXT NOT NULL,
  CHECK(state <> 'queued' OR queue_id IS NOT NULL),
  CHECK(state <> 'running' OR run_id IS NOT NULL),
  CHECK(state NOT IN ('ignored', 'rejected') OR (text IS NULL AND delivery = 'suppressed'))
) STRICT;

CREATE UNIQUE INDEX telegram_updates_bot_update ON telegram_updates(bot_id, update_id);
CREATE INDEX telegram_updates_run ON telegram_updates(bot_id, run_id);
CREATE INDEX telegram_updates_tracking ON telegram_updates(bot_id, delivery, seq);
PRAGMA user_version=20;
