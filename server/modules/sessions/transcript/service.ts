/**
 * @file 组合会话历史、增量、工具详情与审批的授权边界。
 * @implementation 读前验证实时项目引用，异步读完成后再核对授权与代次。裁决复用统一审批服务。接入同一授权作用域的窗口资料与提问目录。
 * @updated 2027-01-01T13:42:28+08:00
 */
import { readTranscriptContext } from './context.js';
import { randomUUID } from 'node:crypto';
import type { Store } from '#server/store.js';
import type { FileRecords } from '#server/infra/attachments/artifacts.js';
import type { PermissionService } from '#server/infra/agent/permissions.js';
import type { TranscriptScope } from '#shared/sessions/performance/identity.js';
import { authorizeTranscript, transcriptError } from './access.js';
import { getTranscriptGeneration, readTranscriptChanges } from './changes.js';
import { readTranscriptPage } from './history.js';
import { readTranscriptToolDetail, requireTranscriptPermission } from './receipts.js';
import { readTranscriptContent } from './content.js';
import { readTranscriptMedia } from './media.js';

export function createTranscriptService(
  store: Store,
  files: Pick<FileRecords, 'toolOutput'>,
  permissions: Pick<PermissionService, 'decide'>,
) {
  const instanceId = randomUUID();
  function scope(sessionId: string, projectId: string | null): TranscriptScope {
    authorizeTranscript(store, sessionId, projectId);
    return {
      sessionId,
      projectId,
      instanceId,
      generation: getTranscriptGeneration(store, sessionId, projectId),
    };
  }
  function check(
    selected: TranscriptScope,
    token: Pick<TranscriptScope, 'instanceId' | 'generation'>,
  ) {
    if (token.instanceId !== selected.instanceId || token.generation !== selected.generation)
      throw transcriptError('SESSION_TRANSCRIPT_CURSOR_EXPIRED');
  }
  async function finish<T>(selected: TranscriptScope, result: Promise<T>, signal: AbortSignal) {
    const value = await result;
    signal.throwIfAborted();
    check(scope(selected.sessionId, selected.projectId), selected);
    return value;
  }
  return {
    scope,
    questions(selected: TranscriptScope, before?: number) {
      return {
        ...store.repos.transcriptHistory.questions(selected.sessionId, before),
        scope: selected,
      };
    },
    async context(
      selected: TranscriptScope,
      input: Parameters<typeof readTranscriptContext>[2],
      snapshot: Parameters<typeof readTranscriptContext>[3],
      worktrees: Parameters<typeof readTranscriptContext>[4],
    ) {
      check(selected, input);
      const data = await readTranscriptContext(store, selected, input, snapshot, worktrees);
      check(scope(selected.sessionId, selected.projectId), selected);
      return data;
    },
    page: (selected: TranscriptScope, query: Parameters<typeof readTranscriptPage>[2]) =>
      readTranscriptPage(store, selected, query),
    changes(selected: TranscriptScope, query: Parameters<typeof readTranscriptChanges>[2]) {
      check(selected, query);
      return readTranscriptChanges(store, selected, query);
    },
    detail(
      selected: TranscriptScope,
      id: string,
      query: Parameters<typeof readTranscriptToolDetail>[3],
      signal: AbortSignal,
    ) {
      return finish(
        selected,
        readTranscriptToolDetail(store, selected, id, query, files, signal),
        signal,
      );
    },
    content(
      selected: TranscriptScope,
      id: string,
      query: Parameters<typeof readTranscriptContent>[3],
      signal: AbortSignal,
    ) {
      check(selected, query);
      return finish(
        selected,
        readTranscriptContent(store, selected, id, query, files, signal),
        signal,
      );
    },
    media(
      selected: TranscriptScope,
      id: string,
      query: Parameters<typeof readTranscriptMedia>[3],
      signal: AbortSignal,
    ) {
      check(selected, query);
      return finish(
        selected,
        readTranscriptMedia(store, selected, id, query, files, signal),
        signal,
      );
    },
    async decide(
      selected: TranscriptScope,
      id: string,
      permissionId: string,
      decision: 'allow' | 'deny',
      version: string,
    ) {
      const authorize = () => {
        const permission = requireTranscriptPermission(store, selected, id, permissionId);
        if (permission.version !== version)
          throw transcriptError('SESSION_TRANSCRIPT_CONTENT_CHANGED');
      };
      authorize();
      await permissions.decide(permissionId, decision, version, {
        source: 'transcript',
        authorize,
      });
    },
  };
}
