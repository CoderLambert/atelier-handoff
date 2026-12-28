/**
 * @file 提供应用级和项目扩展目录的修改与缓存同步。
 * @implementation 按范围串行修改并更新目录缓存；应用库修改取消并刷新会话 Skill 查询，项目修改刷新补全目录。
 * @updated 2026-12-28T12:40:00-08:00
 */
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { extensionSchema, type Extension } from '@shared/types';
import { api } from '@/api/client';
import { invalidateSkillCatalogs, skillInheritanceKeys } from '@/use-query/skill-inheritance/keys';
import { endpoint, extensionKeys, type ExtensionScope } from './keys';
import { invalidateExtensionPickers } from './picker-cache';

export type ItemResponse = { item?: Extension; extension?: Extension } | Extension | undefined;

export const extensionMutationItemResponseSchema: z.ZodType<ItemResponse> = z
  .union([
    extensionSchema,
    z.object({
      item: extensionSchema.optional(),
      extension: extensionSchema.optional(),
    }),
  ])
  .optional();

export function returnedItem(result: ItemResponse) {
  if (!result) return undefined;
  if ('id' in result) return result;
  return result.item ?? result.extension;
}

interface ExtensionOperation {
  suffix?: string;
  method: 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  removeId?: string;
}

export function extensionMutationScope(scope: ExtensionScope) {
  return { id: scope.type === 'global' ? 'global-skills' : `extensions:${scope.projectId}` };
}

export async function invalidateScopedSkillCatalogs(client: QueryClient, scope: ExtensionScope) {
  if (scope.type === 'project') return invalidateSkillCatalogs(client, scope.projectId);
  const filters = { queryKey: skillInheritanceKeys.all };
  // An in-flight first load might hold the catalog from before the mutation.
  await client.cancelQueries(filters);
  await client.invalidateQueries(filters);
}

function createExtensionMutationOptions<T>(
  client: QueryClient,
  target: ExtensionScope | string,
  schema: z.ZodType<T>,
) {
  const scope: ExtensionScope =
    typeof target === 'string' ? { type: 'project', projectId: target } : target;
  const list = extensionKeys.list(scope);
  return {
    mutationKey: extensionKeys.mutations(scope),
    scope: extensionMutationScope(scope),
    mutationFn: (operation: ExtensionOperation) =>
      api(endpoint(scope, operation.suffix), {
        method: operation.method,
        body: operation.body,
        schema,
      }),
    onMutate: async () => {
      await client.cancelQueries({ queryKey: list });
    },
    onSuccess: (result: T, operation: ExtensionOperation) => {
      const parsed = extensionMutationItemResponseSchema.safeParse(result);
      const item = parsed.success ? returnedItem(parsed.data) : undefined;
      if (item)
        client.setQueryData<Extension[]>(list, (items) => {
          if (!items) return [item];
          return items.some((old) => old.id === item.id)
            ? items.map((old) => (old.id === item.id ? item : old))
            : [...items, item];
        });
      if (operation.removeId)
        client.setQueryData<Extension[]>(list, (items) =>
          items?.filter((old) => old.id !== operation.removeId),
        );
    },
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: list }),
        scope.type === 'global'
          ? invalidateScopedSkillCatalogs(client, scope)
          : invalidateExtensionPickers(client),
      ]),
  };
}

// Cache updates are tied to the operation's scope even if the initiating dialog unmounts.
export function useExtensionMutation(
  target: ExtensionScope | string,
): ReturnType<typeof useMutation<ItemResponse, Error, ExtensionOperation>>;
export function useExtensionMutation<T>(
  target: ExtensionScope | string,
  schema: z.ZodType<T>,
): ReturnType<typeof useMutation<T, Error, ExtensionOperation>>;
export function useExtensionMutation<T>(target: ExtensionScope | string, schema?: z.ZodType<T>) {
  const client = useQueryClient();
  const resolvedSchema = (schema ?? extensionMutationItemResponseSchema) as z.ZodType<T>;
  return useMutation(createExtensionMutationOptions(client, target, resolvedSchema));
}

export function extensionMutationOptions(
  client: QueryClient,
  target: ExtensionScope | string,
): ReturnType<typeof createExtensionMutationOptions<ItemResponse>>;
export function extensionMutationOptions<T>(
  client: QueryClient,
  target: ExtensionScope | string,
  schema: z.ZodType<T>,
): ReturnType<typeof createExtensionMutationOptions<T>>;
export function extensionMutationOptions<T>(
  client: QueryClient,
  target: ExtensionScope | string,
  schema?: z.ZodType<T>,
) {
  return schema
    ? createExtensionMutationOptions(client, target, schema)
    : createExtensionMutationOptions(client, target, extensionMutationItemResponseSchema);
}
