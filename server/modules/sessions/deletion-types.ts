/**
 * @file 定义会话删除参与者与清理摘要契约类型。
 * @implementation 供终端、通道、附件等子域实现统一会话删除钩子。
 * @updated 2026-12-04T09:15:00Z
 */
import type { SessionDeletionImpact } from '#shared/sessions/session-deletion.js';

export type DeletionImpact = SessionDeletionImpact & { revision?: string };

export interface SessionDeletionParticipant {
  inspect(sessionId: string): readonly DeletionImpact[];
  detach?(sessionId: string): void;
  afterCommit?(): void;
}

export interface SessionDeletionMember {
  sessionId: string;
  parentSessionId: string | null;
}

export interface SessionDeletionOperation {
  id: string;
  rootSessionId: string;
  requestParentSessionId: string | null;
  version: string;
  requestedAt: string;
  retryAt: string;
  attempts: number;
  lastError: string | null;
  completedAt: string | null;
}
