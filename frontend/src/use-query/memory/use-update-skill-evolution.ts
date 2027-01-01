/**
 * @file 提交 Skill 审批、拒绝和撤销。
 * @implementation 绑定项目、语言与用户审核的版本，写入后刷新应用级手动 Skill 库和各会话继承目录。
 * @updated 2027-01-01T02:05:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  skillEvolutionActionSchema,
  type SkillEvolutionAction,
} from '@shared/memory/skill-evolution';
import { api } from '@/api/client';
import { skillEvolutionResponseSchema } from '@/api/skill-evolution';
import { extensionKeys, globalSkillScope } from '@/use-query/extensions/keys';
import {
  extensionMutationScope,
  invalidateScopedSkillCatalogs,
} from '@/use-query/extensions/use-extension-mutation';
import { memoryKeys } from './keys';

export function useUpdateSkillEvolution(projectId: string, locale: 'zh' | 'en') {
  const client = useQueryClient();
  return useMutation({
    scope: extensionMutationScope(globalSkillScope),
    mutationFn: (input: SkillEvolutionAction) =>
      api(`/api/projects/${encodeURIComponent(projectId)}/memory-skills?locale=${locale}`, {
        method: 'PUT',
        body: skillEvolutionActionSchema.parse(input),
        schema: skillEvolutionResponseSchema,
      }),
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    async onSuccess(view, input) {
      client.setQueryData(memoryKeys.skills(projectId, locale), view);
      if (input.action === 'reject') return;
      const list = { queryKey: extensionKeys.list(globalSkillScope) };
      await client.cancelQueries(list);
      await Promise.all([
        client.invalidateQueries(list),
        invalidateScopedSkillCatalogs(client, globalSkillScope),
      ]);
    },
  });
}
