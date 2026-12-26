/**
 * @file Tavily 独立联网搜索后端实现。
 * @implementation 负责读取 Tavily API Key 并调用 Tavily Search REST 接口、校验响应并输出规范化来源列表。
 * @updated 2026-12-04T14:35:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/types.js';
import { getStoredWebSearchSecret } from '#server/modules/providers/index.js';
import { fetchJsonBackend } from './http-client.js';
import { addVerifiedSource, emptySearchMessage, rankSearchSources } from './sources.js';
import {
  DEFAULT_TAVILY_ENDPOINT,
  type GatewaySearchResult,
  type GatewaySearchSource,
  type GatewaySearchTimeRange,
  type GatewaySearchTopic,
} from './types.js';

const tavilyResponseSchema = z.object({
  results: z
    .array(
      z.object({
        url: z.string().max(4096),
        title: z.string().max(1000).nullable().optional(),
        content: z.string().max(8000).nullable().optional(),
        published_date: z.string().max(100).nullable().optional(),
      }),
    )
    .default([]),
});

export function resolveTavilyApiKey(): string {
  return getStoredWebSearchSecret('tavily') || process.env.TAVILY_API_KEY?.trim() || '';
}

export async function searchWithTavily(
  apiKey: string,
  query: string,
  domain: string | undefined,
  timeRange: GatewaySearchTimeRange | undefined,
  topic: GatewaySearchTopic,
  searchedAt: string,
  signal: AbortSignal,
  endpointUrl = DEFAULT_TAVILY_ENDPOINT,
): Promise<GatewaySearchResult> {
  const payload = await fetchJsonBackend(
    'Tavily',
    endpointUrl,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        query,
        topic,
        search_depth: 'basic',
        ...(domain ? { include_domains: [domain] } : {}),
        ...(timeRange ? { time_range: timeRange } : {}),
        max_results: 10,
      }),
    },
    signal,
    apiKey,
  );
  const parsed = tavilyResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new AppError('GATEWAY_SEARCH_UNAVAILABLE', 'Tavily 网页搜索响应格式无效。', 502);
  }
  const sources = new Map<string, GatewaySearchSource>();
  for (const item of parsed.data.results) {
    addVerifiedSource(sources, domain, item.url, item.title, item.content, item.published_date);
  }
  return {
    query,
    ...(domain ? { domain } : {}),
    ...(timeRange ? { timeRange } : {}),
    ...(topic === 'news' ? { topic } : {}),
    searchedAt,
    sources: rankSearchSources(sources.values(), 12),
    ...(sources.size ? {} : { message: emptySearchMessage('Tavily', domain) }),
    diagnostics: { backend: 'tavily', cached: false },
  };
}
