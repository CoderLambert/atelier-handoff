/**
 * @file 触发联网搜索连通性与延迟探测。
 * @implementation 通过独立 mutation 提交当前表单草稿（不持久化），返回命中后端、耗时与来源数量。
 * @updated 2026-12-01T17:04:00-08:00
 */
import { useMutation } from '@tanstack/react-query';
import { webSearchTestResultSchema } from '@shared/providers/providers';
import type { WebSearchConfig, WebSearchSecretProvider } from '@shared/types';
import { api } from '@/api/client';
import { settingsKeys } from './keys';

export interface WebSearchTestPayload {
  webSearch?: WebSearchConfig;
  webSearchSecrets?: Partial<Record<WebSearchSecretProvider, string | null>>;
}

export function useTestWebSearch() {
  return useMutation({
    mutationKey: settingsKeys.testWebSearch,
    retry: false,
    mutationFn: (payload: WebSearchTestPayload) =>
      api('/api/config/web-search-test', {
        method: 'POST',
        body: payload,
        schema: webSearchTestResultSchema,
      }),
  });
}
