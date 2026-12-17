/**
 * @file 调用外部插件隔离后端 Worker 的 JSON-RPC 方法。
 * @implementation 封装 POST /api/plugins/:pluginId/worker/call 传输与响应校验，供沙箱 Bridge 与页面按需调用。
 * @updated 2026-12-17T17:15:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';

const workerCallResponseSchema = z.looseObject({
  result: z.unknown(),
});

export async function callExternalPluginWorker(
  pluginId: string,
  method: string,
  params?: unknown,
  projectId?: string | null,
): Promise<unknown> {
  const res = await api(`/api/plugins/${encodeURIComponent(pluginId)}/worker/call`, {
    method: 'POST',
    body: JSON.stringify({
      method,
      params: params ?? null,
      projectId: projectId ?? null,
    }),
    schema: workerCallResponseSchema,
  });
  return res.result;
}

export function useCallPluginWorker(pluginId: string) {
  return useMutation({
    mutationFn: ({
      method,
      params,
      projectId,
    }: {
      method: string;
      params?: unknown;
      projectId?: string | null;
    }) => callExternalPluginWorker(pluginId, method, params, projectId),
  });
}
