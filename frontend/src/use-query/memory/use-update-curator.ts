/**
 * @file 确认受管 Skill 保护、归档及恢复操作。
 * @implementation 与全局库串行写入，更新项目整理快照，取消旧读取并刷新全局库、技能继承与提炼建议。
 * @updated 2027-01-01T02:16:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { curatorActionSchema, type CuratorAction } from '@shared/memory/curator';
import { api } from '@/api/client';
import { curatorResponseSchema } from '@/api/curator';
import { extensionKeys, globalSkillScope } from '@/use-query/extensions/keys';
import {
  extensionMutationScope,
  invalidateScopedSkillCatalogs,
} from '@/use-query/extensions/use-extension-mutation';
import { memoryKeys } from './keys';

export function useUpdateCurator(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    scope: extensionMutationScope(globalSkillScope),
    mutationFn: (input: CuratorAction) =>
      api(`/api/projects/${encodeURIComponent(projectId)}/memory-curator`, {
        method: 'PUT',
        body: curatorActionSchema.parse(input),
        schema: curatorResponseSchema,
      }),
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    async onSuccess(view) {
      client.setQueryData(memoryKeys.curator(projectId), view);
      const refresh = async (queryKey: readonly string[]) => {
        await client.cancelQueries({ queryKey });
        await client.invalidateQueries({ queryKey });
      };
      await Promise.all([
        refresh(extensionKeys.list(globalSkillScope)),
        refresh(memoryKeys.skillViews),
        invalidateScopedSkillCatalogs(client, globalSkillScope),
      ]);
    },
  });
}
