/**
 * @file 联网搜索模块共享契约、Zod 参数校验与超时/缓存/后端常量。
 * @implementation 集中定义搜索参数 Schema、结果与诊断数据结构、选项接口、以及各独立/托管搜索后端的默认端点与冷却配置。
 * @updated 2026-12-04T14:35:00+08:00
 */
import { z } from 'zod';
import type { ProviderEndpoint } from '#shared/types.js';

export const gatewaySearchTimeRangeSchema = z.enum(['day', 'week', 'month', 'year']);
export type GatewaySearchTimeRange = z.infer<typeof gatewaySearchTimeRangeSchema>;
export const gatewaySearchTopicSchema = z.enum(['general', 'news']);
export type GatewaySearchTopic = z.infer<typeof gatewaySearchTopicSchema>;

export const gatewaySearchArgs = {
  query: z.string().trim().min(1).max(500),
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .max(253)
    .regex(
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
      '请填写网站域名，例如 baidu.com。',
    )
    .optional(),
  timeRange: gatewaySearchTimeRangeSchema.optional(),
  topic: gatewaySearchTopicSchema.optional(),
};

export interface GatewaySearchSource {
  url: string;
  title: string;
  excerpt?: string;
  publishedDate?: string;
}

export interface GatewaySearchDiagnostics {
  backend:
    | 'searxng'
    | 'tavily'
    | 'brave'
    | 'google-gemini'
    | 'openai-responses'
    | 'anthropic-messages';
  model?: string;
  cached: boolean;
  supplementedBy?: string;
  redirectResolved?: number;
  redirectTotal?: number;
  unresponsiveEngines?: string[];
}

export interface GatewaySearchResult {
  query: string;
  domain?: string;
  timeRange?: GatewaySearchTimeRange;
  topic?: GatewaySearchTopic;
  searchedAt: string;
  sources: GatewaySearchSource[];
  message?: string;
  diagnostics?: GatewaySearchDiagnostics;
}

export const BRAVE_FRESHNESS: Record<GatewaySearchTimeRange, string> = {
  day: 'pd',
  week: 'pw',
  month: 'pm',
  year: 'py',
};

export const TIME_RANGE_ZH: Record<GatewaySearchTimeRange, string> = {
  day: '24 小时',
  week: '1 周',
  month: '1 个月',
  year: '1 年',
};

export interface GatewaySearchOptions {
  tavilyEndpoint?: string;
  braveEndpoint?: string;
  tavilyApiKey?: string | null;
  braveApiKey?: string | null;
  resolveRedirect?: (redirectUrl: string, signal: AbortSignal) => Promise<string | undefined>;
  disableCache?: boolean;
  /** Override the model-hosted search timeout (tests only). */
  hostedTimeoutMs?: number;
}

/**
 * Standalone search APIs (SearXNG/Tavily/Brave) are pure search calls and stay on a tight window.
 * Model-hosted search bundles a provider-side search plus an LLM summary round-trip; the Ark
 * subscription endpoint routinely takes 30-40s for a successful call, so it needs a larger window.
 */
export const STANDALONE_SEARCH_TIMEOUT_MS = 45_000;
export const HOSTED_SEARCH_TIMEOUT_MS = 90_000;

export const ANTHROPIC_VERSION = '2023-06-01';
export const DEFAULT_TAVILY_ENDPOINT = 'https://api.tavily.com/search';
export const DEFAULT_BRAVE_ENDPOINT = 'https://api.search.brave.com/res/v1/web/search';
export const MAX_SEARCH_RESPONSE_BYTES = 512 * 1024;
export const GOOGLE_GROUNDING_REDIRECT_HOST = 'vertexaisearch.cloud.google.com';
export const GOOGLE_GROUNDING_REDIRECT_PREFIX = '/grounding-api-redirect/';
export const SEARCH_CACHE_TTL_MS = 5 * 60_000;
export const SEARCH_CACHE_MAX_ENTRIES = 64;
export const FAILED_MODEL_COOLDOWN_MS = 10 * 60_000;
export const FAILED_BACKEND_COOLDOWN_MS = 60_000;
export const DISCOVERED_FLASH_TTL_MS = 30 * 60_000;

export interface InFlightSearch {
  controller: AbortController;
  waiters: number;
  promise: Promise<GatewaySearchResult>;
}

export const SPARSE_OPEN_WEB_THRESHOLD = 3;

export const NO_HOSTED_SEARCH_VENDORS = new Set(['deepseek', 'zhipu']);
export const NO_HOSTED_SEARCH_HOSTS = new Set(['api.deepseek.com', 'open.bigmodel.cn']);

// Anthropic-compatible plan endpoints implement server-side web search themselves, so any model
// routed through them can search even when the model vendor normally lacks hosted search.
export const HOSTED_SEARCH_ENDPOINTS: ReadonlyArray<{ hostname: string; pathname: RegExp }> = [
  { hostname: 'ark.cn-beijing.volces.com', pathname: /^\/api\/(?:plan|coding)(?:\/|$)/u },
];

export interface HostedSearchProviderEntry {
  id: string;
  name: string;
  protocol: ProviderEndpoint['protocol'];
}

export interface RankSearchSourcesOptions {
  preferredDomains?: readonly string[];
  blockedDomains?: readonly string[];
}
