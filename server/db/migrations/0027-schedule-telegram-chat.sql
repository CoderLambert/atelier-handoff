ALTER TABLE scheduled_tasks ADD COLUMN notify_telegram_chat_id TEXT;

PRAGMA user_version=27;
