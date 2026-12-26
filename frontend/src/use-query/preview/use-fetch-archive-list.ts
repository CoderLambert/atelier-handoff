/**
 * @file 请求压缩包归档目录列表接口。
 * @implementation 将压缩包列表拉取封装在 use-query/preview 边界内，供归档预览组件调用。
 * @updated 2026-12-26T01:23:00-06:00
 */
import { apiRawResponse } from '@/api/client';

export async function fetchArchiveListingResponse(
  listUrl: string,
  signal?: AbortSignal,
): Promise<Response> {
  return apiRawResponse(listUrl, { signal });
}
