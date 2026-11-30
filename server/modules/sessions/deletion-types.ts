import type { SessionDeletionImpact } from '../../../shared/session-deletion.js';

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
