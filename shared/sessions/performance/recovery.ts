/**
 * @file 定义会话协议协商、增量页接续和有限重建决策。
 * @implementation 区分旧端、迟到响应、跨代次、重复页与实际缺口，恢复周期内只允许一次自动重建。
 * @updated 2027-01-01T03:07:24+08:00
 */
import { z } from 'zod';
import type { TranscriptChanges } from './change-feed.js';
import type { TranscriptErrorCode } from './errors.js';
import type { TranscriptScope } from './identity.js';

const transcriptCapabilitySchema = z.looseObject({ sessionTranscriptVersion: z.literal(1) });

export function supportsSessionTranscript(bootstrap: unknown): boolean {
  return transcriptCapabilitySchema.safeParse(bootstrap).success;
}

type RequestEpoch = { issued: number; active: number };

export function classifyTranscriptReplay(
  scope: TranscriptScope,
  applied: number,
  page: TranscriptChanges,
  request: RequestEpoch,
): 'discard' | 'duplicate' | 'catch-up' | 'current' | 'apply' {
  if (
    request.issued !== request.active ||
    page.scope.projectId !== scope.projectId ||
    page.scope.sessionId !== scope.sessionId ||
    page.scope.instanceId !== scope.instanceId ||
    page.scope.generation !== scope.generation
  ) {
    return 'discard';
  }
  if (page.after === applied && page.through === applied) return 'current';
  if (page.through <= applied) return 'duplicate';
  if (page.after !== applied) return 'catch-up';
  return 'apply';
}

export function transcriptRecoveryAction(
  code: TranscriptErrorCode,
  rebuilding: boolean,
  request: RequestEpoch,
): 'discard' | 'clear-scope' | 'clear-target' | 'rebuild' | 'stop' | 'retry' {
  if (request.issued !== request.active) return 'discard';
  switch (code) {
    case 'SESSION_TRANSCRIPT_UNAVAILABLE':
      return 'clear-scope';
    case 'SESSION_TRANSCRIPT_TARGET_UNAVAILABLE':
    case 'SESSION_TRANSCRIPT_CONTENT_CHANGED':
      return 'clear-target';
    case 'SESSION_TRANSCRIPT_CURSOR_EXPIRED':
      return rebuilding ? 'stop' : 'rebuild';
    case 'SESSION_TRANSCRIPT_NOT_READY':
      return 'retry';
  }
}
