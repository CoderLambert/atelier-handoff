/**
 * @file 请求压缩包内单个条目内容接口。
 * @implementation 将压缩包条目内容拉取封装在 use-query/preview 边界内，供归档预览组件调用。
 * @updated 2026-12-26T01:23:00-06:00
 */
import { apiRawResponse } from '@/api/client';

export async function fetchArchiveEntryResponse(
  entryUrl: string,
  signal?: AbortSignal,
): Promise<Response> {
  return apiRawResponse(entryUrl, { signal });
}
