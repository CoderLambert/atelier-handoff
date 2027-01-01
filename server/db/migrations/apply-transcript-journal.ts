/**
 * @file 安装 v42 转录日志和源表触发器。
 * @implementation 仅对固定源表登记事务内变更，审批变更同时刷新对应工具的详情修订。
 * @updated 2027-01-01T17:15:00+08:00
 */
import { readFileSync } from 'node:fs';

const documentTables = [
  'sessions',
  'runs',
  'messages',
  'tools',
  'permissions',
  'artifacts',
  'attachments',
] as const;

function enqueue(table: string, sessionId: string, sourceId: string): string {
  return `
    INSERT INTO transcript_pending_sources(session_id, source_table, source_id)
    SELECT ${sessionId}, '${table}', ${sourceId}
    WHERE ${sessionId} IS NOT NULL AND ${sourceId} IS NOT NULL
    ON CONFLICT(session_id, source_table, source_id) DO NOTHING;
  `;
}

export function applyTranscriptJournal(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0042-transcript-journal.sql', import.meta.url), 'utf8'));
  for (const table of [...documentTables, 'subagents'] as const) {
    const scope = table === 'sessions' ? 'id' : 'session_id';
    const collect = (row: 'OLD' | 'NEW') => {
      const source = enqueue(table, `${row}.${scope}`, `${row}.id`);
      return table === 'permissions'
        ? source + enqueue('tools', `${row}.${scope}`, `json_extract(${row}.data, '$.toolCallId')`)
        : source;
    };
    const updated = table === 'subagents' ? 'UPDATE' : 'UPDATE OF data, id';
    const predicate =
      table === 'subagents'
        ? ''
        : table === 'sessions'
          ? "WHEN OLD.id IS NOT NEW.id OR json_extract(OLD.data, '$.inheritedMessages') IS NOT json_extract(NEW.data, '$.inheritedMessages')"
          : 'WHEN OLD.id IS NOT NEW.id OR OLD.data IS NOT NEW.data';
    executeSql(`
      CREATE TRIGGER transcript_${table}_insert AFTER INSERT ON ${table} BEGIN
        ${collect('NEW')}
      END;
      CREATE TRIGGER transcript_${table}_update AFTER ${updated} ON ${table} ${predicate} BEGIN
        ${collect('OLD')}
        ${collect('NEW')}
      END;
      ${
        table === 'sessions'
          ? ''
          : `
        CREATE TRIGGER transcript_${table}_delete AFTER DELETE ON ${table} BEGIN
          ${collect('OLD')}
        END;
      `
      }
    `);
  }
}
