/**
 * @file 按项目和当前对话框查看本轮记忆。
 * @implementation 只请求已组装版本的正文，不持久缓存，关闭时释放，丢弃已失效请求的结果。
 * @updated 2027-01-01T01:06:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import {
  memoryRevisionSchema,
  projectMemoryPluginId,
  matchReasonSchema,
  type MemoryTrace,
} from '@shared/run/memory';
import { callExternalPluginWorker } from './use-call-plugin-worker';
import { pluginKeys } from './keys';

const responseSchema = z.looseObject({
  items: z
    .array(
      z.looseObject({
        revision: memoryRevisionSchema,
        id: z.string().min(1),
        title: z.string(),
        updatedAt: z.string(),
        line: z.string().max(1800).optional(),
      }),
    )
    .max(64),
});

export function useMemoryRevisions(projectId: string, runId: string, trace: MemoryTrace) {
  const revisions = trace.entries.map((entry) => entry.revision);
  const include = trace.entries
    .filter((entry) => matchReasonSchema.safeParse(entry.reason).success)
    .map((entry) => entry.revision);
  return useQuery({
    queryKey: pluginKeys.memory(projectId, runId, revisions, include),
    queryFn: async ({ signal }) => {
      const result = await callExternalPluginWorker(
        projectMemoryPluginId,
        'memory.inspect',
        { revisions, include },
        projectId,
        signal,
      );
      return responseSchema.parse(result).items;
    },
    gcTime: 0,
    retry: false,
    staleTime: 0,
  });
}
