ALTER TABLE channel_sessions ADD COLUMN execution_mode TEXT NOT NULL DEFAULT 'edit'
  CHECK (execution_mode IN ('readonly', 'edit', 'automatic', 'native'));

UPDATE channel_sessions SET execution_mode = 'readonly'
WHERE project_id = 'channel-assistant'
  OR atelier_session_id IN (
    SELECT id
    FROM sessions
    WHERE json_extract(data, '$.agentRevisionId') IS NOT NULL
      AND json_extract(data, '$.draft.mode') = 'readonly'
  );

PRAGMA user_version = 18;
