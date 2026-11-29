-- Each update retains its own receipt. The head points to its own id.
ALTER TABLE telegram_updates ADD COLUMN batch_id TEXT;
ALTER TABLE telegram_updates ADD COLUMN batch_session_id TEXT;
ALTER TABLE telegram_updates ADD COLUMN batch_due_at INTEGER;
ALTER TABLE telegram_updates ADD COLUMN batch_open INTEGER NOT NULL DEFAULT 0;
ALTER TABLE telegram_updates ADD COLUMN batch_pause INTEGER NOT NULL DEFAULT 0;
ALTER TABLE telegram_updates ADD COLUMN batch_control INTEGER;
ALTER TABLE telegram_updates ADD COLUMN batch_error TEXT;

CREATE INDEX telegram_updates_queue ON telegram_updates(queue_id, state);
CREATE INDEX telegram_updates_batch_members ON telegram_updates(batch_id, seq);
CREATE INDEX telegram_updates_batch_session ON telegram_updates(batch_session_id, state);
CREATE INDEX telegram_updates_batch_due ON telegram_updates(bot_id, state, batch_control, batch_due_at, seq)
  WHERE id = batch_id;
CREATE INDEX telegram_updates_batch_chat ON telegram_updates(bot_id, chat_id, state, seq)
  WHERE id = batch_id;
CREATE INDEX telegram_updates_batch_route ON telegram_updates(chat_id, route_revision, state);
PRAGMA user_version=21;
