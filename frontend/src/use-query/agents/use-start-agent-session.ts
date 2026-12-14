/**
 * @file 为指定智能体修订版本创建新会话并刷新工作区查询缓存。
 * @implementation 归口智能体目录页开启会话的 mutation，完成后失效会话列表、引导数据与项目智能体列表。
 * @updated 2026-12-14T06:52:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import type { AgentCard } from '@shared/types';
import { api } from '@/api/client';
import { sessionResponseSchema } from '@/api/session-schemas';
import { keys } from '@/use-query/workspace/keys';
import { agentKeys } from './keys';

export function useStartAgentSession(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: agentKeys.mutations(projectId),
    mutationFn: async (item: AgentCard) => {
      try {
        const result = await api('/api/sessions', {
          method: 'POST',
          body: { projectId, agentRevisionId: item.revisionId },
          schema: sessionResponseSchema,
        });
        if (!result.session.id) {
          throw new Error('创建会话响应缺少会话信息，请刷新会话列表确认结果。');
        }
        return result;
      } catch (cause) {
        if (cause instanceof z.ZodError) {
          throw new Error('创建会话响应缺少会话信息，请刷新会话列表确认结果。');
        }
        throw cause;
      }
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: keys.sessions });
      void client.invalidateQueries({ queryKey: keys.bootstrap });
    },
    onSettled: () => client.invalidateQueries({ queryKey: agentKeys.list(projectId) }),
  });
}
