/**
 * @file 读取指定会话、运行和修订的方案正文。
 * @implementation 缓存和请求均绑定完整身份，不沿用其他选中修订的数据。
 * @updated 2026-11-30T03:27:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { planRevisionDetailSchema } from '@shared/sessions/session-commands';
import { apiLegacy } from '@/api/client';
import { sessionKeys } from './keys';

export function usePlanRevision(
  sessionId: string,
  runId: string,
  revision: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: sessionKeys.planRevision(sessionId, runId, revision),
    enabled,
    retry: false,
    queryFn: async ({ signal }) => {
      const detail = planRevisionDetailSchema.parse(
        await apiLegacy<unknown>(
          `/api/sessions/${encodeURIComponent(sessionId)}/commands/plan/${encodeURIComponent(runId)}/revisions/${encodeURIComponent(revision)}`,
          { signal },
        ),
      );
      if (detail.revision !== revision) throw new Error('Unexpected plan revision');
      return detail;
    },
  });
}
