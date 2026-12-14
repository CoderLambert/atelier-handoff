/**
 * @file 请求项目目录选择并返回选择结果。
 * @implementation 桌面环境调用 preload 文件桥，其他环境调用项目 API；在异步操作前后处理取消信号。
 * @updated 2026-12-14T05:25:00-08:00
 */
import { useMutation } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';
import { resolveDesktopFilesBridge as desktopFilesBridge } from '@/desktop-rpc/files';
import { projectKeys } from './keys';

const pickDirectoryResponseSchema = z.object({
  path: z.string().nullable(),
});

export function usePickProjectDirectory() {
  return useMutation({
    mutationKey: projectKeys.pickDirectory,
    retry: false,
    mutationFn: async (signal: AbortSignal) => {
      signal.throwIfAborted();
      const bridge = desktopFilesBridge();
      if (bridge) {
        const path = await bridge.pickDirectory();
        signal.throwIfAborted();
        return { path };
      }
      return api('/api/projects/pick-directory', {
        method: 'POST',
        body: {},
        signal,
        schema: pickDirectoryResponseSchema,
      });
    },
  });
}
