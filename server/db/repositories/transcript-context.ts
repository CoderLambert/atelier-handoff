/**
 * @file 按可见时间线条目读取工作区操作元数据。
 * @implementation 仅按窗口内主键补齐实体，转录和工具正文始终由分页路径负责。
 * @updated 2027-01-01T13:26:00+08:00
 */
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type { TranscriptContextRequest } from '#shared/sessions/performance/context.js';
import type { SessionSnapshotRecords } from '#server/modules/sessions/session-snapshot-repository.js';
import { decodeRecord, records } from '../mappers/session-records.js';
import * as schema from '../schema/session-snapshot.js';
import { subagents } from '../schema/subagents.js';
import { decodeSubagent } from './subagents.js';

export function readWindowRecords(
  db: BetterSQLite3Database,
  session: SessionSnapshotRecords['session'],
  input: TranscriptContextRequest,
): SessionSnapshotRecords {
  const id = session.id;
  const ordered = asc(sql.identifier('rowid'));
  const runs = db
    .select({ id: schema.runs.id, data: schema.runs.data })
    .from(schema.runs)
    .where(and(inArray(schema.runs.id, input.runIds), eq(schema.runs.sessionId, id)))
    .orderBy(ordered)
    .all()
    .map((row) => {
      const { telegramReply: _reply, transcript, prompt, ...run } = decodeRecord(records.runs, row);
      return {
        ...run,
        prompt: prompt.slice(0, 512),
        ...(transcript ? { transcript: { version: 1 as const, notices: [] } } : {}),
      };
    });
  const messages = db
    .select({ id: schema.messages.id, data: schema.messages.data })
    .from(schema.messages)
    .where(and(inArray(schema.messages.id, input.userIds), eq(schema.messages.sessionId, id)))
    .all()
    .map((row) => decodeRecord(records.messages, row))
    .filter((m) => m.role === 'user' && m.forkAnchor)
    .map(({ id, runId, sessionId, role, createdAt, forkAnchor }) => ({
      id,
      runId,
      sessionId,
      role,
      createdAt,
      forkAnchor,
      text: '',
    }));
  const attachments = schema.attachments;
  const artifacts = schema.artifacts;
  return {
    session,
    project: null,
    runs,
    messages,
    tools: [],
    permissions: [],
    events: [],
    cursor: 0,
    attachments: db
      .select({ id: attachments.id, data: attachments.data })
      .from(attachments)
      .where(
        and(
          eq(attachments.sessionId, id),
          eq(attachments.visible, 1),
          inArray(attachments.id, [
            ...input.attachmentIds,
            ...session.draft.attachmentIds,
            ...runs.flatMap((r) => r.attachmentIds),
          ]),
        ),
      )
      .orderBy(ordered)
      .all()
      .map((row) => decodeRecord(records.attachments, row)),
    artifacts: db
      .select({ id: artifacts.id, data: artifacts.data })
      .from(artifacts)
      .where(and(eq(artifacts.sessionId, id), inArray(artifacts.id, input.artifactIds)))
      .orderBy(ordered)
      .all()
      .map((row) => decodeRecord(records.artifacts, row)),
    subagents: db
      .select()
      .from(subagents)
      .where(and(eq(subagents.sessionId, id), inArray(subagents.id, input.subagentIds)))
      .orderBy(asc(subagents.startedAt))
      .all()
      .map(decodeSubagent),
  };
}
