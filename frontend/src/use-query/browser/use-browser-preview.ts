/**
 * @file 获取项目浏览器预览帧。
 * @implementation 通过查询定时请求预览，按是否显示画面调整轮询间隔。
 * @updated 2026-12-14T05:25:00-08:00
 */
import { skipToken, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';

export interface BrowserFrame {
  title: string;
  url: string;
  jpeg?: string;
}

const browserFrameSchema: z.ZodType<BrowserFrame> = z.object({
  title: z.string(),
  url: z.string(),
  jpeg: z.string().optional(),
});

const browserPreviewResponseSchema = z.object({
  frame: browserFrameSchema.nullable(),
});

export function useBrowserPreview(projectId: string | undefined, showImage: boolean) {
  return useQuery({
    queryKey: ['browser-preview', projectId, showImage],
    gcTime: 0,
    refetchInterval: showImage ? 700 : 1800,
    retry: false,
    queryFn: !projectId
      ? skipToken
      : ({ signal }) =>
          api(
            `/api/projects/${encodeURIComponent(projectId)}/browser-preview${showImage ? '?frame=1' : ''}`,
            { method: 'POST', signal, schema: browserPreviewResponseSchema },
          ),
  });
}
