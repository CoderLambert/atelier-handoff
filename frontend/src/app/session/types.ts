/**
 * @file 定义会话树节点、筛选条件与状态分桶类型常量。
 * @implementation 剥离 session/tree.ts 的结构类型与分桶排序常量，保持树构建逻辑纯粹。
 * @updated 2026-12-03T23:35:00-06:00
 */
import type { RunStatus, Session } from '@shared/types';

export interface SessionNode {
  session: Session;
  children: SessionNode[];
  latestActivity: string;
  priorVersion: boolean;
}

export interface SessionFilterCriteria {
  readonly running?: boolean;
  readonly unread?: boolean;
  readonly scheduled?: boolean;
  readonly archivedOnly?: boolean;
  readonly activeSessionIds?: ReadonlySet<string>;
  readonly runStatusBySession?: ReadonlyMap<string, RunStatus>;
  readonly unseenOutcomes?: Readonly<Record<string, RunStatus | undefined>>;
  readonly selectedSessionId?: string;
}

export type SessionStatusBucket = RunStatus | 'idle' | 'archived';

export const STATUS_BUCKET_ORDER: readonly SessionStatusBucket[] = [
  'awaiting_permission',
  'running',
  'queued',
  'stopping',
  'failed',
  'interrupted',
  'stopped',
  'completed',
  'idle',
  'archived',
];
