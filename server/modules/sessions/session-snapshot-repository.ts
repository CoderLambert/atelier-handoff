/**
 * @file 定义会话快照的持久化读取契约。
 * @implementation 定义完整会话快照及恢复专用读取，后者按会话返回有序运行、消息与工具记录。可选的窗口选择器限制运行与关联实体。
 * @updated 2027-01-01T13:42:28+08:00
 */
import type { TranscriptContextRequest } from '#shared/sessions/performance/context.js';
import type { Tables, RunEvent } from '#shared/types.js';
import type { Subagent } from '#shared/run/subagents.js';

export interface SessionSnapshotRecords {
  session: Tables['sessions'];
  project: Tables['projects'] | null;
  runs: Tables['runs'][];
  subagents: Subagent[];
  messages: Tables['messages'][];
  tools: Tables['tools'][];
  permissions: Tables['permissions'][];
  artifacts: Tables['artifacts'][];
  attachments: Tables['attachments'][];
  events: RunEvent[];
  cursor: number;
}

export interface SessionSnapshotRepository {
  read(sessionId: string, selection?: TranscriptContextRequest): SessionSnapshotRecords;
  readRecovery(sessionId: string): Pick<SessionSnapshotRecords, 'runs' | 'messages' | 'tools'>;
}
