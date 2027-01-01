/**
 * @file 为会话授权关系写入安装持久失效通知队列。
 * @implementation 事务内只采集会话 ID，覆盖项目引用、子侧聊、绑定和工单授权；队列随会话删除。
 * @updated 2027-01-01T13:30:00+08:00
 */
type Row = 'OLD' | 'NEW';

function enqueueExistingSession(id: string) {
  return `
    INSERT INTO transcript_authorization_pending(session_id)
    SELECT id FROM sessions WHERE id = ${id} ON CONFLICT(session_id) DO NOTHING;
  `;
}

function enqueueDependentChats(id: string) {
  return `
    INSERT INTO transcript_authorization_pending(session_id)
    SELECT session_id FROM side_chats WHERE parent_session_id = ${id} AND promoted = 0 ON CONFLICT(session_id) DO NOTHING;
  `;
}

const relations = [
  {
    table: 'project_session_refs',
    columns: ['session_id', 'project_id'],
    affected: (row: Row) =>
      enqueueExistingSession(`${row}.session_id`) + enqueueDependentChats(`${row}.session_id`),
  },
  {
    table: 'side_chats',
    columns: ['session_id', 'parent_session_id', 'project_id', 'promoted'],
    affected: (row: Row) =>
      enqueueExistingSession(`${row}.session_id`) + enqueueDependentChats(`${row}.session_id`),
  },
  {
    table: 'ticket_session_refs',
    columns: ['session_id', 'project_id'],
    affected: (row: Row) => enqueueExistingSession(`${row}.session_id`),
  },
  {
    table: 'git_session_worktrees',
    columns: ['session_id', 'worktree_id'],
    affected: (row: Row) => enqueueExistingSession(`${row}.session_id`),
  },
] as const;

export function applyTranscriptAuthorization(executeSql: (source: string) => unknown): void {
  executeSql(`
    CREATE TABLE transcript_authorization_pending (
      session_id TEXT PRIMARY KEY NOT NULL REFERENCES sessions(id) ON DELETE CASCADE
    ) STRICT;

    CREATE TRIGGER transcript_auth_session_state
    AFTER UPDATE OF data ON sessions
    WHEN OLD.transcript_project_id IS NOT NEW.transcript_project_id
      OR OLD.transcript_creating_fork IS NOT NEW.transcript_creating_fork
    BEGIN
      ${enqueueExistingSession('NEW.id')}
      ${enqueueDependentChats('NEW.id')}
    END;

    CREATE TRIGGER transcript_auth_missing_parent AFTER DELETE ON sessions BEGIN
      ${enqueueDependentChats('OLD.id')}
    END;

    CREATE TRIGGER transcript_auth_worktree_project AFTER UPDATE OF project_id ON git_worktrees
    WHEN OLD.project_id IS NOT NEW.project_id
    BEGIN
      INSERT INTO transcript_authorization_pending(session_id)
      SELECT session_id FROM git_session_worktrees WHERE worktree_id = NEW.id ON CONFLICT(session_id) DO NOTHING;
    END;
  `);

  for (const { table, columns, affected } of relations) {
    const changed = columns.map((column) => `OLD.${column} IS NOT NEW.${column}`).join(' OR ');
    executeSql(`
      CREATE TRIGGER transcript_auth_${table}_insert AFTER INSERT ON ${table} BEGIN
        ${affected('NEW')}
      END;
      CREATE TRIGGER transcript_auth_${table}_delete AFTER DELETE ON ${table} BEGIN
        ${affected('OLD')}
      END;
      CREATE TRIGGER transcript_auth_${table}_update AFTER UPDATE OF ${columns.join(', ')} ON ${table}
      WHEN ${changed}
      BEGIN
        ${affected('OLD')}
        ${affected('NEW')}
      END;
    `);
  }
}
