/**
 * @file Brave Search 独立联网搜索后端实现。
 * @implementation 负责读取 Brave Search API Key、映射时间范围参数并调用 Brave Web Search 接口返回规范化来源。
 * @updated 2026-12-04T14:35:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/types.js';
import { getStoredWebSearchSecret } from '#server/modules/providers/index.js';
import { fetchJsonBackend } from './http-client.js';
import { addVerifiedSource, emptySearchMessage, rankSearchSources } from './sources.js';
import {
  BRAVE_FRESHNESS,
  DEFAULT_BRAVE_ENDPOINT,
  type GatewaySearchResult,
  type GatewaySearchSource,
  type GatewaySearchTimeRange,
} from './types.js';

const braveResponseSchema = z.object({
  web: z
    .object({
      results: z
        .array(
          z.object({
            url: z.string().max(4096),
            title: z.string().max(1000).nullable().optional(),
            description: z.string().max(8000).nullable().optional(),
            page_age: z.string().max(100).nullable().optional(),
            age: z.string().max(100).nullable().optional(),
          }),
        )
        .default([]),
    })
    .optional(),
});

export function resolveBraveApiKey(): string {
  return getStoredWebSearchSecret('brave') || process.env.BRAVE_SEARCH_API_KEY?.trim() || '';
}

export async function searchWithBrave(
  apiKey: string,
  query: string,
  domain: string | undefined,
  timeRange: GatewaySearchTimeRange | undefined,
  searchedAt: string,
  signal: AbortSignal,
  endpointUrl = DEFAULT_BRAVE_ENDPOINT,
): Promise<GatewaySearchResult> {
  const endpoint = new URL(endpointUrl);
  endpoint.searchParams.set('q', domain ? `site:${domain} ${query}` : query);
  endpoint.searchParams.set('count', '10');
  if (timeRange) {
    endpoint.searchParams.set('freshness', BRAVE_FRESHNESS[timeRange]);
  }

  const payload = await fetchJsonBackend(
    'Brave',
    endpoint,
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-Subscription-Token': apiKey,
      },
    },
    signal,
    apiKey,
  );
  const parsed = braveResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new AppError('GATEWAY_SEARCH_UNAVAILABLE', 'Brave 网页搜索响应格式无效。', 502);
  }
  const sources = new Map<string, GatewaySearchSource>();
  for (const item of parsed.data.web?.results ?? []) {
    addVerifiedSource(
      sources,
      domain,
      item.url,
      item.title,
      item.description,
      item.page_age ?? item.age,
    );
  }
  return {
    query,
    ...(domain ? { domain } : {}),
    ...(timeRange ? { timeRange } : {}),
    searchedAt,
    sources: rankSearchSources(sources.values(), 12),
    ...(sources.size ? {} : { message: emptySearchMessage('Brave', domain) }),
    diagnostics: { backend: 'brave', cached: false },
  };
}
