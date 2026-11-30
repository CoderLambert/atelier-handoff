-- v24 assigned the reserved project ID only to the internal Telegram workspace.
-- It is evidence even for history no longer referenced by any channel route.
CREATE TEMP TABLE v25_assistant_sessions (id TEXT PRIMARY KEY NOT NULL) STRICT;
INSERT INTO temp.v25_assistant_sessions
SELECT s.id
FROM sessions AS s
WHERE json_extract(s.data, '$.projectId') = 'channel-assistant'
  AND EXISTS (SELECT 1 FROM projects WHERE id = 'channel-assistant')
  AND json_extract(s.data, '$.id') = s.id
  AND json_extract(s.data, '$.status') IN ('active', 'archived')
  AND COALESCE(json_extract(s.data, '$.creatingFork'), 0) = 0
  AND json_extract(s.data, '$.agentRevisionId') IS NULL
  AND NOT EXISTS (SELECT 1 FROM project_session_refs WHERE session_id = s.id)
  AND NOT EXISTS (SELECT 1 FROM session_deletion_members WHERE session_id = s.id)
  AND NOT EXISTS (SELECT 1 FROM side_chats WHERE session_id = s.id AND promoted = 0)
  AND NOT EXISTS (SELECT 1 FROM git_session_worktrees WHERE session_id = s.id)
  AND s.id NOT IN (
    SELECT session_id FROM git_worktree_operations
    WHERE state = 'pending' AND session_id IS NOT NULL
  )
  AND NOT EXISTS (
    SELECT 1 FROM channel_sessions AS r
    WHERE r.atelier_session_id = s.id AND (r.channel <> 'telegram' OR r.project_id <> 'channel-assistant')
  );

-- Snapshot the exact paired route before changing its revision. Only routes that
-- v24 could have written as an active assistant or a deliberate deletion marker
-- are authoritative. A project route can retain an assistant reference but is
-- not itself an assistant. A dangling reference is not a deletion marker.
CREATE TEMP TABLE v25_assistant_routes (
  chat_id TEXT PRIMARY KEY NOT NULL,
  binding_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  old_revision TEXT NOT NULL,
  new_revision TEXT NOT NULL,
  detached INTEGER NOT NULL
) STRICT;
INSERT INTO temp.v25_assistant_routes
SELECT r.chat_id, b.id, r.atelier_session_id, r.route_revision,
  lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' ||
    substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (random() & 3), 1) ||
    substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))),
  r.atelier_session_id = 'deleted-route:' || r.route_revision
FROM channel_sessions AS r
JOIN channel_bindings AS b ON b.channel = r.channel AND b.chat_id = r.chat_id
JOIN projects AS p ON p.id = r.project_id
WHERE r.channel = 'telegram' AND r.project_id = 'channel-assistant'
  AND r.target_kind = 'project' AND r.execution_mode = 'readonly'
  AND r.workspace_path <> '' AND r.workspace_path = json_extract(p.data, '$.path')
  AND r.chat_id <> '' AND b.id <> ''
  -- RFC UUID layout, version, and variant; the legacy empty/invalid marker stays invalid.
  AND length(r.route_revision) = 36 AND length(CAST(r.route_revision AS BLOB)) = 36
  AND substr(r.route_revision, 9, 1) = '-' AND substr(r.route_revision, 14, 1) = '-'
  AND substr(r.route_revision, 19, 1) = '-' AND substr(r.route_revision, 24, 1) = '-'
  AND length(replace(r.route_revision, '-', '')) = 32
  AND replace(r.route_revision, '-', '') NOT GLOB '*[^0-9a-fA-F]*'
  AND substr(r.route_revision, 15, 1) GLOB '[1-8]'
  AND substr(r.route_revision, 20, 1) GLOB '[89abAB]'
  AND (
    (r.assistant_session_id = r.atelier_session_id AND EXISTS (
      SELECT 1 FROM temp.v25_assistant_sessions AS eligible
      JOIN sessions AS s ON s.id = eligible.id
      WHERE eligible.id = r.atelier_session_id AND json_extract(s.data, '$.status') = 'active'
    ))
    OR (r.assistant_session_id IS NULL
      AND r.atelier_session_id = 'deleted-route:' || r.route_revision
      AND NOT EXISTS (SELECT 1 FROM sessions WHERE id = r.atelier_session_id))
  );

-- Require both directions of evidence: the durable receipt names the queue ID,
-- and that queue's stored origin names the same receipt, pairing and revision.
-- Never clear a desktop payload or a queue whose delivery is already uncertain.
CREATE TEMP TABLE v25_assistant_queues (id TEXT PRIMARY KEY NOT NULL) STRICT;
INSERT INTO temp.v25_assistant_queues
SELECT q.id
FROM temp.v25_assistant_routes AS r
JOIN telegram_updates AS u ON u.chat_id = r.chat_id AND u.route_revision = r.old_revision
JOIN pending_messages AS q ON q.id = u.queue_id AND q.session_id = r.session_id
WHERE r.detached = 0 AND u.binding_id = r.binding_id
  AND u.state = 'queued' AND u.delivery = 'pending'
  AND (u.batch_id IS NULL OR u.batch_id = u.id)
  AND (u.batch_session_id IS NULL OR u.batch_session_id = r.session_id)
  AND u.run_id IS NULL AND u.message_id IS NULL AND u.next_part = 0 AND u.acknowledgement_unknown = 0
  AND q.withdrawn = 0 AND q.delivery IS NULL AND q.target_run_id IS NULL
  AND json_extract(q.data, '$.intent.channelRoute.channel') = 'telegram'
  AND json_extract(q.data, '$.intent.channelRoute.chatId') = r.chat_id
  AND json_extract(q.data, '$.intent.channelRoute.bindingId') = r.binding_id
  AND json_extract(q.data, '$.intent.channelRoute.routeRevision') = r.old_revision
  AND json_extract(q.data, '$.intent.channelRoute.sourceId') = u.id
  AND NOT EXISTS (
    SELECT 1 FROM telegram_updates AS member
    WHERE member.queue_id = q.id AND member.id <> u.id
      AND (member.batch_id IS NOT u.id OR member.bot_id <> u.bot_id
        OR member.chat_id <> u.chat_id OR member.binding_id IS NOT u.binding_id
        OR member.route_revision IS NOT u.route_revision OR member.batch_session_id IS NOT r.session_id
        OR member.state <> 'queued' OR member.delivery <> 'suppressed'
        OR member.run_id IS NOT NULL OR member.message_id IS NOT NULL
        OR member.next_part <> 0 OR member.acknowledgement_unknown <> 0)
  );

UPDATE pending_messages
SET withdrawn = 1, data = '{}', error = NULL
WHERE id IN (SELECT id FROM temp.v25_assistant_queues);

-- Keep IDs, offsets, queue linkage and batch membership as deduplication evidence.
UPDATE telegram_updates AS u
SET state = 'rejected', delivery = 'suppressed', text = NULL,
  batch_open = 0, batch_control = NULL, batch_error = 'CHANNEL_ROUTE_CHANGED'
WHERE u.queue_id IN (SELECT id FROM temp.v25_assistant_queues);

-- Resolve batch membership against the pre-update heads, not a head already
-- changed by this statement. Unbatched legacy receipts have no session column.
WITH received AS MATERIALIZED (
  SELECT u.id
  FROM temp.v25_assistant_routes AS r
  JOIN telegram_updates AS u ON u.chat_id = r.chat_id AND u.route_revision = r.old_revision
  WHERE u.binding_id = r.binding_id
    AND u.state = 'received' AND u.delivery IN ('pending', 'suppressed')
    AND u.queue_id IS NULL AND u.run_id IS NULL AND u.message_id IS NULL
    AND u.next_part = 0 AND u.acknowledgement_unknown = 0
    AND (
      (u.batch_id IS NULL AND u.batch_session_id IS NULL)
      OR (r.detached = 0 AND u.batch_session_id = r.session_id AND EXISTS (
        SELECT 1 FROM telegram_updates AS head
        WHERE head.id = u.batch_id AND head.batch_id = head.id
          AND head.state = 'received' AND head.delivery = 'pending'
          AND head.queue_id IS NULL AND head.run_id IS NULL AND head.message_id IS NULL
          AND head.next_part = 0 AND head.acknowledgement_unknown = 0
          AND head.bot_id = u.bot_id AND head.chat_id = u.chat_id
          AND head.binding_id = u.binding_id AND head.route_revision = u.route_revision
          AND head.batch_session_id = r.session_id
      ))
    )
)
UPDATE telegram_updates
SET state = 'rejected', delivery = 'suppressed', text = NULL,
  batch_open = 0, batch_control = NULL, batch_error = 'CHANNEL_ROUTE_CHANGED'
WHERE id IN (SELECT id FROM received);

-- Runs, project directory, historical relationships and raw SDK fields stay as
-- they were. SDK resume keys and legacy anchors must match the new RunScope.
UPDATE sessions SET data = json_set(data, '$.projectId', NULL)
WHERE id IN (SELECT id FROM temp.v25_assistant_sessions);

UPDATE channel_sessions AS r
SET target_kind = 'assistant', workspace_path = '', route_revision = cutover.new_revision,
  atelier_session_id = CASE WHEN cutover.detached = 1 THEN 'deleted-route:' || cutover.new_revision
    ELSE r.atelier_session_id END
FROM temp.v25_assistant_routes AS cutover
WHERE r.channel = 'telegram' AND r.chat_id = cutover.chat_id;

DROP TABLE temp.v25_assistant_queues;
DROP TABLE temp.v25_assistant_routes;
DROP TABLE temp.v25_assistant_sessions;
PRAGMA user_version = 25;
