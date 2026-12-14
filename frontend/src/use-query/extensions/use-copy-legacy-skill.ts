/**
 * @file 将旧项目 Skill 的已选版本复制到应用库。
 * @implementation 发送来源项目、条目和版本，按应用库范围更新查询缓存。
 * @updated 2026-12-14T06:00:00-08:00
 */
import { extensionItemResponseSchema, type ExtensionSelection } from '@shared/types';
import { globalSkillScope } from './keys';
import { useExtensionMutation } from './use-extension-mutation';

export function useCopyLegacySkill() {
  const mutation = useExtensionMutation(globalSkillScope, extensionItemResponseSchema);
  return {
    busy: mutation.isPending,
    copy: (projectId: string, selection: Pick<ExtensionSelection, 'id' | 'version'>) =>
      mutation.mutateAsync({
        suffix: 'copy-from-project',
        method: 'POST',
        body: { projectId, id: selection.id, version: selection.version },
      }),
  };
}
