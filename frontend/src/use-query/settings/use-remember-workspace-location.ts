/**
 * @file 封装持久化记录当前工作区位置的前端 Mutation Hook。
 * @implementation 通过 PATCH /api/settings/workspace-location 串行提交路径，并使用 Zod 校验返回载荷。
 * @updated 2026-12-14T21:05:00-08:00
 */
import { useMutation } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';

const workspaceLocationResponseSchema = z.object({ path: z.string() });

export function useRememberWorkspaceLocation() {
  return useMutation({
    scope: { id: 'workspace-location' },
    mutationFn: (path: string) =>
      api('/api/settings/workspace-location', {
        method: 'PATCH',
        body: { path },
        schema: workspaceLocationResponseSchema,
      }),
  }).mutate;
}
