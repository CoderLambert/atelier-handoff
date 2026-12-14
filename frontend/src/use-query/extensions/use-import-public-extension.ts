/**
 * @file 向指定范围安装或更新公开扩展。
 * @implementation 提交预览所选版本，更新对应目录缓存，并在结果为 Skill 时刷新相应会话 Skill 查询。
 * @updated 2026-12-14T06:00:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { PublicImportInput } from '@shared/extensions/public-extensions';
import { publicImportExtensionResponseSchema, type Extension } from '@shared/types';
import { extensionMutationScope, invalidateScopedSkillCatalogs } from './use-extension-mutation';
import { endpoint, extensionKeys, type ExtensionScope } from './keys';

export function useImportPublicExtension(scope: ExtensionScope) {
  const client = useQueryClient();
  const list = extensionKeys.list(scope);
  return useMutation({
    mutationKey: extensionKeys.mutations(scope),
    scope: extensionMutationScope(scope),
    mutationFn: (body: PublicImportInput) =>
      api(endpoint(scope, 'public-import'), {
        method: 'POST',
        body,
        schema: publicImportExtensionResponseSchema,
      }),
    onMutate: async () => client.cancelQueries({ queryKey: list }),
    onSuccess: async ({ item }) => {
      client.setQueryData<Extension[]>(list, (items) =>
        items?.some((old) => old.id === item.id)
          ? items.map((old) => (old.id === item.id ? item : old))
          : [...(items ?? []), item],
      );
      await Promise.all([
        client.invalidateQueries({ queryKey: list }),
        ...(item.kind === 'skill' ? [invalidateScopedSkillCatalogs(client, scope)] : []),
      ]);
    },
  });
}
