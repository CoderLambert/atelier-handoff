/**
 * @file 统一有界会话读取的授权与错误。
 * @implementation 复核当前项目引用和侧聊绑定，缺省项目严格按独立会话处理。拒权不透露目标是否存在。
 * @updated 2027-01-01T13:00:00+08:00
 */
import { AppError } from '#shared/errors.js';
import {
  transcriptErrorMessages,
  type TranscriptErrorCode,
} from '#shared/sessions/performance/errors.js';
import { resolveConsumerRunScope } from '#server/infra/store/consumer-scope.js';
import type { Store } from '#server/store.js';

const statuses = {
  SESSION_TRANSCRIPT_UNAVAILABLE: 404,
  SESSION_TRANSCRIPT_TARGET_UNAVAILABLE: 404,
  SESSION_TRANSCRIPT_CURSOR_EXPIRED: 410,
  SESSION_TRANSCRIPT_CONTENT_CHANGED: 409,
  SESSION_TRANSCRIPT_NOT_READY: 503,
} satisfies Record<TranscriptErrorCode, number>;

export function transcriptError(code: TranscriptErrorCode) {
  return new AppError(
    code,
    transcriptErrorMessages[code]['zh-CN'],
    statuses[code],
    statuses[code] === 503,
  );
}

export function authorizeTranscript(store: Store, sessionId: string, projectId: string | null) {
  try {
    resolveConsumerRunScope(
      {
        get: store.get.bind(store),
        repos: store.repos,
        sideChats: store.sideChats,
        gitWorktrees: store.gitWorktrees,
        scopeSession(id) {
          const record = store.repos.transcriptHistory.scopeSession(id);
          if (!record) throw transcriptError('SESSION_TRANSCRIPT_UNAVAILABLE');
          return record;
        },
      },
      sessionId,
      projectId,
    );
  } catch (error) {
    if (
      error instanceof AppError &&
      (error.status === 404 ||
        error.code === 'RUN_SCOPE_MISMATCH' ||
        error.code === 'SESSION_DELETING')
    )
      throw transcriptError('SESSION_TRANSCRIPT_UNAVAILABLE');
    throw error;
  }
}
