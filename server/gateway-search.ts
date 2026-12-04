/**
 * @file 提供「纯搜索后端优先 + 模型托管搜索兜底」的两层联网搜索路由、Gemini 防过期动态择优与域名来源校验。
 * @implementation 优先走零额外 LLM 调用的独立搜索后端（SearXNG / Tavily / Brave），未配置时回退至模型托管搜索；火山方舟订阅端点（/api/plan、/api/coding）视为可托管搜索的主端点，不因模型厂商画像或已启用的直连 Gemini/OpenAI Provider 被旁路；Gemini 托管搜索支持 vertexaisearch 跳转链接安全还原、groundingSupports 摘要提取、动态 Flash 择优与 404 自动降级、关思考提速以及 5 分钟短期去重缓存。
 * @updated 2026-12-04T01:10:00+08:00
 */
import { APICallError, generateText } from 'ai';
import { z } from 'zod';
import {
  AppError,
  isSafeProviderEndpointUrl,
  resolveModelProfile,
  type AppConfig,
  type ProviderEndpoint,
} from '../shared/types.js';
import {
  createGoogleProvider,
  createOpenAiProvider,
  redactTokenAndSecrets,
} from './modules/providers/ai-sdk-transports.js';
import { discoverSingleProvider } from './modules/providers/discovery.js';
import {
  buildAnthropicMessagesBody,
  defaultLlmClient,
  LlmError,
} from './modules/providers/llm-client.js';
import {
  resolveGatewayToken,
  resolveModelTarget,
  resolveProviderToken,
  type ResolvedModelTarget,
} from './modules/providers/resolver.js';
import { getStoredWebSearchSecret } from './modules/providers/secret-store.js';
import { redactSecrets } from './secret-redaction.js';
import {
  buildProviderAuthHeaders,
  parseUpstreamErrorBody,
  readBoundedResponseBytes,
} from './modules/providers/transport-types.js';
import { resolveMessagesEndpoint } from './modules/providers/resolver.js';

export const gatewayToken = resolveGatewayToken;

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
    'searxng' | 'tavily' | 'brave' | 'google-gemini' | 'openai-responses' | 'anthropic-messages';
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

const BRAVE_FRESHNESS: Record<GatewaySearchTimeRange, string> = {
  day: 'pd',
  week: 'pw',
  month: 'pm',
  year: 'py',
};

const TIME_RANGE_ZH: Record<GatewaySearchTimeRange, string> = {
  day: '24 小时',
  week: '1 周',
  month: '1 个月',
  year: '1 年',
};

function currentLocalDateString(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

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
const STANDALONE_SEARCH_TIMEOUT_MS = 45_000;
export const HOSTED_SEARCH_TIMEOUT_MS = 90_000;

const ANTHROPIC_VERSION = '2023-06-01';
const DEFAULT_TAVILY_ENDPOINT = 'https://api.tavily.com/search';
const DEFAULT_BRAVE_ENDPOINT = 'https://api.search.brave.com/res/v1/web/search';
const MAX_SEARCH_RESPONSE_BYTES = 512 * 1024;
const GOOGLE_GROUNDING_REDIRECT_HOST = 'vertexaisearch.cloud.google.com';
const GOOGLE_GROUNDING_REDIRECT_PREFIX = '/grounding-api-redirect/';
const SEARCH_CACHE_TTL_MS = 5 * 60_000;
const SEARCH_CACHE_MAX_ENTRIES = 64;
const FAILED_MODEL_COOLDOWN_MS = 10 * 60_000;
const FAILED_BACKEND_COOLDOWN_MS = 60_000;
const DISCOVERED_FLASH_TTL_MS = 30 * 60_000;

interface InFlightSearch {
  controller: AbortController;
  waiters: number;
  promise: Promise<GatewaySearchResult>;
}

const SPARSE_OPEN_WEB_THRESHOLD = 3;
const searchResultCache = new Map<string, { expiresAt: number; result: GatewaySearchResult }>();
const inFlightSearches = new Map<string, InFlightSearch>();
const failedSearchModels = new Map<string, number>();
const failedSearchBackends = new Map<string, number>();
const thinkingConfigUnsupportedModels = new Set<string>();
const discoveredGeminiFlashCache = new Map<
  string,
  { expiresAt: number; latestFlash: string | null; fastestSearch: string | null }
>();

export function clearGatewaySearchCaches(): void {
  searchResultCache.clear();
  failedSearchModels.clear();
  failedSearchBackends.clear();
  thinkingConfigUnsupportedModels.clear();
  discoveredGeminiFlashCache.clear();
}

const sourceSchema = z.object({
  url: z.string().max(4096),
  title: z.string().max(1000).nullable().optional(),
  cited_text: z.string().max(8000).optional(),
});

const searxngResponseSchema = z.object({
  results: z
    .array(
      z.object({
        url: z.string().max(4096),
        title: z.string().max(1000).nullable().optional(),
        content: z.string().max(8000).nullable().optional(),
        publishedDate: z.string().max(100).nullable().optional(),
        pubdate: z.string().max(100).nullable().optional(),
      }),
    )
    .default([]),
  unresponsive_engines: z.array(z.unknown()).optional(),
});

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

const searchBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('server_tool_use'), name: z.string() }),
  z.object({
    type: z.literal('web_search_tool_result'),
    content: z.union([z.array(z.unknown()), z.object({ error_code: z.string().optional() })]),
  }),
  z.object({
    type: z.literal('text'),
    text: z.string(),
    citations: z.array(z.unknown()).nullable().optional(),
  }),
  z.object({ type: z.literal('thinking') }),
  z.object({ type: z.literal('redacted_thinking') }),
]);

const responseContentSchema = z.array(searchBlockSchema);

const NO_HOSTED_SEARCH_VENDORS = new Set(['deepseek', 'zhipu']);
const NO_HOSTED_SEARCH_HOSTS = new Set(['api.deepseek.com', 'open.bigmodel.cn']);

// Anthropic-compatible plan endpoints implement server-side web search themselves, so any model
// routed through them can search even when the model vendor normally lacks hosted search.
const HOSTED_SEARCH_ENDPOINTS: ReadonlyArray<{ hostname: string; pathname: RegExp }> = [
  { hostname: 'ark.cn-beijing.volces.com', pathname: /^\/api\/(?:plan|coding)(?:\/|$)/u },
];

function isHostedAnthropicSearchEndpoint(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    return HOSTED_SEARCH_ENDPOINTS.some(
      (endpoint) =>
        endpoint.hostname === url.hostname.toLowerCase() && endpoint.pathname.test(url.pathname),
    );
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hostnameOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function resolveTavilyApiKey(): string {
  return getStoredWebSearchSecret('tavily') || process.env.TAVILY_API_KEY?.trim() || '';
}

function resolveBraveApiKey(): string {
  return getStoredWebSearchSecret('brave') || process.env.BRAVE_SEARCH_API_KEY?.trim() || '';
}

function isModelOnCooldown(baseUrl: string, modelId: string): boolean {
  const key = `${baseUrl}|${modelId}`;
  const expiresAt = failedSearchModels.get(key);
  if (expiresAt === undefined) return false;
  if (expiresAt <= Date.now()) {
    failedSearchModels.delete(key);
    return false;
  }
  return true;
}

function markModelFailed(baseUrl: string, modelId: string): void {
  failedSearchModels.set(`${baseUrl}|${modelId}`, Date.now() + FAILED_MODEL_COOLDOWN_MS);
}

function isBackendOnCooldown(backendKey: string): boolean {
  const expiresAt = failedSearchBackends.get(backendKey);
  if (expiresAt === undefined) return false;
  if (expiresAt <= Date.now()) {
    failedSearchBackends.delete(backendKey);
    return false;
  }
  return true;
}

function markBackendFailed(backendKey: string): void {
  failedSearchBackends.set(backendKey, Date.now() + FAILED_BACKEND_COOLDOWN_MS);
}

function readCachedSearch(key: string): GatewaySearchResult | undefined {
  const entry = searchResultCache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    searchResultCache.delete(key);
    return undefined;
  }
  return {
    ...entry.result,
    sources: entry.result.sources.map((s) => ({ ...s })),
    ...(entry.result.diagnostics
      ? { diagnostics: { ...entry.result.diagnostics, cached: true } }
      : {}),
  };
}

function writeCachedSearch(key: string, result: GatewaySearchResult): void {
  if (searchResultCache.size >= SEARCH_CACHE_MAX_ENTRIES) {
    const oldestKey = searchResultCache.keys().next().value;
    if (oldestKey !== undefined) searchResultCache.delete(oldestKey);
  }
  searchResultCache.set(key, {
    expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
    result: {
      ...result,
      sources: result.sources.map((s) => ({ ...s })),
    },
  });
}

export function supportsDirectHostedSearch(target: ResolvedModelTarget): boolean {
  if (target.protocol === 'google-gemini' || target.protocol === 'openai-responses') {
    return true;
  }
  if (target.protocol === 'openai-chat') {
    return false;
  }
  if (target.providerKind !== 'provider') {
    return true;
  }
  if (isHostedAnthropicSearchEndpoint(target.baseUrl)) {
    return true;
  }
  if (NO_HOSTED_SEARCH_VENDORS.has(target.profile.vendor)) {
    return false;
  }
  if (NO_HOSTED_SEARCH_HOSTS.has(hostnameOf(target.baseUrl))) {
    return false;
  }
  return true;
}

function defaultSearchModelForProvider(provider: ProviderEndpoint): string {
  const configured = provider.models?.find((m) => m.trim().length > 0);
  if (configured) return configured;
  if (provider.protocol === 'google-gemini') return 'gemini-flash-latest';
  if (provider.protocol === 'openai-responses') return 'gpt-4.1-mini';
  return 'claude-sonnet-4-5';
}

function providerToSearchTarget(provider: ProviderEndpoint): ResolvedModelTarget {
  const upstreamModelId = defaultSearchModelForProvider(provider);
  return {
    rawModelId: `${provider.id}:${upstreamModelId}`,
    upstreamModelId,
    providerKind: 'provider',
    providerId: provider.id,
    protocol: provider.protocol,
    baseUrl: provider.baseUrl,
    authScheme: provider.authScheme,
    token: resolveProviderToken(provider),
    managedGateway: false,
    profile: resolveModelProfile(upstreamModelId),
  };
}

function providerHasUsableAuth(provider: ProviderEndpoint): boolean {
  if (provider.authScheme === 'none') return true;
  return resolveProviderToken(provider).length > 0;
}

export interface HostedSearchProviderEntry {
  id: string;
  name: string;
  protocol: ProviderEndpoint['protocol'];
}

/**
 * Lists the enabled providers that can actually serve model-hosted web search with the current
 * credentials. Capability rules (vendor/host blocklists, plan endpoint allowlist) stay server-side;
 * the settings UI renders this list instead of duplicating that knowledge.
 */
export function listHostedSearchProviders(config: AppConfig): HostedSearchProviderEntry[] {
  return (config.providers ?? [])
    .filter(
      (provider) =>
        provider.enabled &&
        providerHasUsableAuth(provider) &&
        supportsDirectHostedSearch(providerToSearchTarget(provider)),
    )
    .map((provider) => ({
      id: provider.id,
      name: provider.name,
      protocol: provider.protocol,
    }));
}

function applyHostedModelOverride(
  target: ResolvedModelTarget,
  overrideModel: string | undefined,
): ResolvedModelTarget {
  const modelId = overrideModel?.trim();
  if (!modelId) return target;
  return {
    ...target,
    rawModelId: `${target.providerId ?? 'gateway'}:${modelId}`,
    upstreamModelId: modelId,
    profile: resolveModelProfile(modelId),
  };
}

export function resolveSearchTarget(config: AppConfig): ResolvedModelTarget | undefined {
  // Explicit user choice wins over every implicit borrowing rule and never silently falls back.
  const explicitHostedId = config.webSearch?.hostedProviderId?.trim();
  if (explicitHostedId) {
    const provider = (config.providers ?? []).find((entry) => entry.id === explicitHostedId);
    if (!provider || !provider.enabled || !providerHasUsableAuth(provider)) {
      throw new AppError(
        'GATEWAY_SEARCH_UNAVAILABLE',
        `托管搜索提供商「${explicitHostedId}」不可用：请确认该 Provider 已启用且密钥有效。`,
        502,
      );
    }
    const target = providerToSearchTarget(provider);
    if (!supportsDirectHostedSearch(target)) {
      throw new AppError(
        'GATEWAY_SEARCH_UNAVAILABLE',
        `模型提供方「${provider.name}」不支持模型托管网页搜索，请改选其他提供商或使用独立搜索后端。`,
        502,
      );
    }
    return applyHostedModelOverride(target, config.webSearch?.model);
  }

  const primary = resolveModelTarget(config);
  const providers = (config.providers ?? []).filter(
    (provider) => provider.enabled && provider.id !== primary.providerId,
  );

  // When a non-Anthropic model (e.g. Gemini/OpenAI via LiteLLM) is routed over anthropic-messages,
  // prefer a configured direct google-gemini / openai-responses provider so native search is used.
  const isProxiedNonAnthropic =
    primary.protocol === 'anthropic-messages' &&
    !primary.managedGateway &&
    primary.profile.vendor !== 'anthropic' &&
    !isHostedAnthropicSearchEndpoint(primary.baseUrl);
  if (isProxiedNonAnthropic) {
    for (const protocol of ['google-gemini', 'openai-responses'] as const) {
      for (const provider of providers) {
        if (provider.protocol !== protocol || !providerHasUsableAuth(provider)) continue;
        return providerToSearchTarget(provider);
      }
    }
  }

  if (supportsDirectHostedSearch(primary)) {
    return primary;
  }

  const priorityOrder: ReadonlyArray<ProviderEndpoint['protocol']> = [
    'google-gemini',
    'openai-responses',
    'anthropic-messages',
  ];

  for (const protocol of priorityOrder) {
    for (const provider of providers) {
      if (provider.protocol !== protocol) continue;
      if (!providerHasUsableAuth(provider)) continue;
      const candidate = providerToSearchTarget(provider);
      if (supportsDirectHostedSearch(candidate)) {
        return candidate;
      }
    }
  }

  if (config.gateway && config.gateway !== primary.baseUrl) {
    return {
      rawModelId: config.model,
      upstreamModelId: config.model.includes(':')
        ? config.model.slice(config.model.indexOf(':') + 1)
        : config.model,
      providerKind: config.managedGateway ? 'shunt' : 'external',
      protocol: 'anthropic-messages',
      baseUrl: config.gateway,
      authScheme: 'bearer',
      token: resolveGatewayToken(config),
      managedGateway: Boolean(config.managedGateway),
      profile: resolveModelProfile(config.model),
    };
  }

  return undefined;
}

function addVerifiedSource(
  sources: Map<string, GatewaySearchSource>,
  domain: string | undefined,
  rawUrl: string | undefined,
  rawTitle?: string | null,
  rawExcerpt?: string | null,
  rawPublishedDate?: string | null,
): void {
  if (!rawUrl) return;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return;
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    (domain && host !== domain && !host.endsWith(`.${domain}`))
  ) {
    return;
  }
  const existing = sources.get(url.href);
  const title = rawTitle?.trim() || existing?.title || host;
  const excerpt = rawExcerpt?.trim() ? rawExcerpt.trim().slice(0, 800) : existing?.excerpt;
  const publishedDate = rawPublishedDate?.trim()
    ? rawPublishedDate.trim().slice(0, 64)
    : existing?.publishedDate;
  sources.set(url.href, {
    url: url.href,
    title,
    ...(excerpt ? { excerpt } : {}),
    ...(publishedDate ? { publishedDate } : {}),
  });
}

function emptySearchMessage(backendLabel: string | undefined, domain: string | undefined): string {
  const prefix = backendLabel ? `已通过 ${backendLabel} 执行` : '已执行';
  return domain
    ? `${prefix}搜索，未返回可核对的 ${domain} 域名来源；请勿编造结果。`
    : `${prefix}全网搜索，未返回可核对的公开网页来源；请勿编造结果。`;
}

export function isGoogleGroundingRedirectUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase() === GOOGLE_GROUNDING_REDIRECT_HOST &&
      parsed.pathname.startsWith(GOOGLE_GROUNDING_REDIRECT_PREFIX)
    );
  } catch {
    return false;
  }
}

const PRIMARY_AUTHORITY_DOMAINS = new Set([
  'openai.com',
  'anthropic.com',
  'claude.com',
  'blog.google',
  'deepmind.google',
  'ai.google.dev',
  'deepseek.com',
  'qwen.ai',
  'qwenlm.github.io',
  'aliyun.com',
  'alibabacloud.com',
  'meta.com',
  'ai.meta.com',
  'x.ai',
  'mistral.ai',
  'cohere.com',
  'github.com',
  'arxiv.org',
  'huggingface.co',
  'pytorch.org',
  'nodejs.org',
  'developer.mozilla.org',
]);

const AUTHORITATIVE_NEWS_DOMAINS = new Set([
  'reuters.com',
  'bloomberg.com',
  'apnews.com',
  'techcrunch.com',
  'theverge.com',
  'arstechnica.com',
  'wired.com',
  'venturebeat.com',
  'theinformation.com',
  'wsj.com',
  'ft.com',
  'cnbc.com',
  'bbc.com',
  'nytimes.com',
  'thenewstack.io',
  '36kr.com',
  'jiqizhixin.com',
  'qbitai.com',
  'infoq.cn',
]);

const LOW_SIGNAL_DOMAINS = new Set([
  'reddit.com',
  'quora.com',
  'pinterest.com',
  'sohu.com',
  'baijiahao.baidu.com',
  'csdn.net',
]);

function matchesDomainSet(host: string, set: ReadonlySet<string>): boolean {
  if (set.has(host)) return true;
  for (const domain of set) {
    if (host.endsWith(`.${domain}`)) return true;
  }
  return false;
}

export interface RankSearchSourcesOptions {
  preferredDomains?: readonly string[];
  blockedDomains?: readonly string[];
}

function authorityTier(rawUrl: string, preferredSet?: ReadonlySet<string>): number {
  const host = hostnameOf(rawUrl);
  if (!host) return 0;
  if (preferredSet && preferredSet.size > 0 && matchesDomainSet(host, preferredSet)) return 3;
  if (matchesDomainSet(host, LOW_SIGNAL_DOMAINS)) return -2;
  if (
    matchesDomainSet(host, PRIMARY_AUTHORITY_DOMAINS) ||
    /^(?:docs|blog|api-docs|platform|developer|developers|research|newsroom)\./u.test(host) ||
    /\.(?:gov|edu)(?:\.[a-z]{2})?$/u.test(host)
  ) {
    return 2;
  }
  if (matchesDomainSet(host, AUTHORITATIVE_NEWS_DOMAINS)) return 1;
  return 0;
}

export function rankSearchSources(
  sources: Iterable<GatewaySearchSource>,
  limit = 12,
  options: RankSearchSourcesOptions = {},
): GatewaySearchSource[] {
  const blockedSet =
    options.blockedDomains && options.blockedDomains.length > 0
      ? new Set(options.blockedDomains.map((d) => d.toLowerCase()))
      : undefined;
  const preferredSet =
    options.preferredDomains && options.preferredDomains.length > 0
      ? new Set(options.preferredDomains.map((d) => d.toLowerCase()))
      : undefined;
  const list = [...sources].filter((source) => {
    if (!blockedSet) return true;
    const host = hostnameOf(source.url);
    return !host || !matchesDomainSet(host, blockedSet);
  });
  list.sort((a, b) => authorityTier(b.url, preferredSet) - authorityTier(a.url, preferredSet));
  return list.slice(0, limit);
}

function applyDomainPolicy(
  result: GatewaySearchResult,
  preferredDomains: readonly string[],
  blockedDomains: readonly string[],
  domain: string | undefined,
): GatewaySearchResult {
  if (preferredDomains.length === 0 && blockedDomains.length === 0) return result;
  const ranked = rankSearchSources(result.sources, 12, { preferredDomains, blockedDomains });
  const message =
    ranked.length === 0 && result.sources.length > 0
      ? emptySearchMessage(result.diagnostics?.backend, domain)
      : result.message;
  return {
    ...result,
    ...(message ? { message } : {}),
    sources: ranked,
  };
}

async function defaultResolveGoogleRedirect(
  redirectUrl: string,
  signal: AbortSignal,
): Promise<string | undefined> {
  const attempt = async (timeoutMs: number): Promise<string | undefined> => {
    const timeoutSignal = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
    const response = await fetch(redirectUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: timeoutSignal,
    });
    const location = response.headers.get('location');
    void response.body?.cancel();
    if (!location) return undefined;
    try {
      return new URL(location, redirectUrl).href;
    } catch {
      return undefined;
    }
  };
  try {
    const first = await attempt(3500);
    if (first) return first;
  } catch {
    if (signal.aborted) return undefined;
  }
  try {
    return await attempt(1500);
  } catch {
    return undefined;
  }
}

export function supportsMinimalOrOffThinking(modelId: string): boolean {
  const normalized = modelId.includes(':') ? modelId.slice(modelId.indexOf(':') + 1) : modelId;
  if (/flash-lite/iu.test(normalized)) return true;
  if (/^gemini-2\.5-flash(?:$|[-.])/iu.test(normalized)) return true;
  if (/^gemini-3(?:\.[0-6])?-flash(?:$|[-.])/iu.test(normalized)) return true;
  return false;
}

export function buildGeminiSearchThinkingConfig(
  modelId: string,
): { thinkingLevel: 'minimal' | 'low' } | { thinkingBudget: 0 } | undefined {
  const normalized = modelId.includes(':') ? modelId.slice(modelId.indexOf(':') + 1) : modelId;
  // Flash-Lite models default to minimal/off thinking; keep their native minimum.
  if (/flash-lite/iu.test(normalized)) {
    return undefined;
  }
  // Gemini 3.0 - 3.6 Flash officially support thinkingLevel: 'minimal'.
  if (/^gemini-3(?:\.[0-6])?-flash(?:$|[-.])/iu.test(normalized)) {
    return { thinkingLevel: 'minimal' };
  }
  // Gemini 3.7+, Gemini 4+, and Pro models support thinkingLevel: 'low' as minimum.
  if (/^gemini-(?:[3-9]|\d{2,})(?:\.\d+)?(?=$|[-.])/iu.test(normalized)) {
    return { thinkingLevel: 'low' };
  }
  if (/^gemini-2\.5(?=$|[-.])/iu.test(normalized)) {
    return /flash/iu.test(normalized) ? { thinkingBudget: 0 } : { thinkingLevel: 'low' };
  }
  return undefined;
}

function isThinkingConfigRejection(error: unknown): boolean {
  if (!APICallError.isInstance(error) || error.statusCode !== 400) return false;
  const detail = `${error.message ?? ''} ${error.responseBody ?? ''}`;
  return /\bthinking\b/iu.test(detail);
}

export function pickLatestGeminiFlashModel(modelIds: readonly string[]): string | undefined {
  const excludedPattern = /(?:embedding|image|audio|tts|live|robotics|computer-use|vision|aqa)/iu;
  const flashPattern = /^gemini-(\d+(?:\.\d+)?)-flash(?:$|[-.])/iu;
  const scored: Array<{
    id: string;
    major: number;
    minor: number;
    isLite: boolean;
    isPreview: boolean;
  }> = [];

  for (const rawId of modelIds) {
    const id = rawId.includes(':') ? rawId.slice(rawId.indexOf(':') + 1) : rawId;
    if (excludedPattern.test(id)) continue;
    const match = flashPattern.exec(id);
    if (!match?.[1]) continue;
    const [majorStr, minorStr = '0'] = match[1].split('.');
    const major = Number(majorStr);
    const minor = Number(minorStr);
    if (!Number.isFinite(major) || !Number.isFinite(minor)) continue;
    scored.push({
      id,
      major,
      minor,
      isLite: /lite/iu.test(id),
      isPreview: /(?:preview|exp|beta|alpha)/iu.test(id),
    });
  }

  scored.sort((a, b) => {
    if (a.major !== b.major) return b.major - a.major;
    if (a.minor !== b.minor) return b.minor - a.minor;
    if (a.isLite !== b.isLite) return a.isLite ? 1 : -1;
    if (a.isPreview !== b.isPreview) return a.isPreview ? 1 : -1;
    return a.id.length - b.id.length;
  });
  return scored[0]?.id;
}

export function pickFastestGeminiSearchModel(modelIds: readonly string[]): string | undefined {
  const excludedPattern = /(?:embedding|image|audio|tts|live|robotics|computer-use|vision|aqa)/iu;
  const flashPattern = /^gemini-(\d+(?:\.\d+)?)-flash(?:$|[-.])/iu;
  const scored: Array<{
    id: string;
    tier: number;
    major: number;
    minor: number;
    isPreview: boolean;
  }> = [];

  for (const rawId of modelIds) {
    const id = rawId.includes(':') ? rawId.slice(rawId.indexOf(':') + 1) : rawId;
    if (excludedPattern.test(id)) continue;
    if (!supportsMinimalOrOffThinking(id)) continue;
    const match = flashPattern.exec(id);
    if (!match?.[1]) continue;
    const [majorStr, minorStr = '0'] = match[1].split('.');
    const major = Number(majorStr);
    const minor = Number(minorStr);
    if (!Number.isFinite(major) || !Number.isFinite(minor)) continue;
    const isLite = /lite/iu.test(id);
    // Prefer Gemini 3+ flash-lite (default minimal) > Gemini 3.0-3.6 flash (minimal) > Gemini 2.5 flash-lite/flash (off/budget 0)
    const tier = major >= 3 ? (isLite ? 3 : 2) : isLite ? 1 : 0;
    scored.push({
      id,
      tier,
      major,
      minor,
      isPreview: /(?:preview|exp|beta|alpha)/iu.test(id),
    });
  }

  scored.sort((a, b) => {
    if (a.tier !== b.tier) return b.tier - a.tier;
    if (a.major !== b.major) return b.major - a.major;
    if (a.minor !== b.minor) return b.minor - a.minor;
    if (a.isPreview !== b.isPreview) return a.isPreview ? 1 : -1;
    return a.id.length - b.id.length;
  });
  return scored[0]?.id;
}

async function discoverGeminiSearchModels(
  config: AppConfig,
  target: ResolvedModelTarget,
  signal: AbortSignal,
): Promise<{ latestFlash?: string; fastestSearch?: string }> {
  const cacheKey = `${target.baseUrl}|${target.providerId ?? ''}`;
  const cached = discoveredGeminiFlashCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      latestFlash: cached.latestFlash ?? undefined,
      fastestSearch: cached.fastestSearch ?? undefined,
    };
  }
  const provider = (config.providers ?? []).find((p) => p.id === target.providerId);
  if (!provider || provider.discovery !== 'google-models') {
    return {};
  }
  try {
    const discoverySignal = AbortSignal.any([signal, AbortSignal.timeout(2500)]);
    const discovered = await discoverSingleProvider(provider, discoverySignal);
    const ids = discovered.models.map((m) => m.id);
    const latestFlash = pickLatestGeminiFlashModel(ids);
    const fastestSearch = pickFastestGeminiSearchModel(ids);
    discoveredGeminiFlashCache.set(cacheKey, {
      expiresAt: Date.now() + DISCOVERED_FLASH_TTL_MS,
      latestFlash: latestFlash ?? null,
      fastestSearch: fastestSearch ?? null,
    });
    return { latestFlash, fastestSearch };
  } catch {
    return {};
  }
}

async function resolveGeminiSearchCandidates(
  config: AppConfig,
  target: ResolvedModelTarget,
  signal: AbortSignal,
): Promise<string[]> {
  const rawCandidates: string[] = [];
  const add = (id: string | undefined) => {
    const trimmed = id?.trim();
    if (trimmed && !rawCandidates.includes(trimmed)) {
      rawCandidates.push(trimmed);
    }
  };

  // Layer 1: Explicit user override in AppConfig.webSearch.model
  add(config.webSearch?.model);

  // Layer 2: Prefer minimal/zero-thinking Flash models discovered from the account's /v1beta/models
  const primary = target.upstreamModelId;
  const primaryIsFlash = /flash/iu.test(primary) && !/(?:image|audio|tts)/iu.test(primary);
  if (primaryIsFlash && supportsMinimalOrOffThinking(primary)) {
    add(primary);
  } else if (primaryIsFlash) {
    // Models like gemini-3.8-flash require thinkingLevel 'low'; prefer an available minimal/off Flash model first.
    const discovered = await discoverGeminiSearchModels(config, target, signal);
    add(discovered.fastestSearch);
    add(primary);
  } else {
    if (/-pro(?=$|[-.])/iu.test(primary)) {
      add(primary.replace(/-pro(?=$|[-.])/iu, '-flash'));
    }
    const discovered = await discoverGeminiSearchModels(config, target, signal);
    add(discovered.fastestSearch);
    add(discovered.latestFlash);
    add('gemini-flash-latest');
    add(primary);
  }

  // Layer 3: Filter cooled-down dead models, always keeping at least the final fallback
  const active = rawCandidates.filter((id) => !isModelOnCooldown(target.baseUrl, id));
  return active.length > 0 ? active : [primary];
}

function resolveOpenAiSearchCandidates(config: AppConfig, target: ResolvedModelTarget): string[] {
  const rawCandidates: string[] = [];
  const add = (id: string | undefined) => {
    const trimmed = id?.trim();
    if (trimmed && !rawCandidates.includes(trimmed)) rawCandidates.push(trimmed);
  };
  add(config.webSearch?.model);
  const primary = target.upstreamModelId;
  if (!/(?:mini|nano)/iu.test(primary) && /^(?:gpt-5|gpt-4\.1|o3|o4)/iu.test(primary)) {
    add('gpt-4.1-mini');
  }
  add(primary);
  const active = rawCandidates.filter((id) => !isModelOnCooldown(target.baseUrl, id));
  return active.length > 0 ? active : [primary];
}

async function fetchJsonBackend(
  label: string,
  url: string | URL,
  init: RequestInit,
  signal: AbortSignal,
  secretToRedact?: string,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, redirect: 'error', signal });
  } catch (error) {
    signal.throwIfAborted();
    const detail =
      error instanceof Error
        ? redactTokenAndSecrets(error.message, secretToRedact).slice(0, 300)
        : '';
    throw new AppError(
      'GATEWAY_SEARCH_UNAVAILABLE',
      `${label} 网页搜索网络请求失败${detail ? `：${detail}` : ''}。`,
      502,
    );
  }

  if (!response.ok) {
    const err = await parseUpstreamErrorBody(response);
    signal.throwIfAborted();
    const rawDetail = err.upstreamMessage
      ? redactTokenAndSecrets(err.upstreamMessage, secretToRedact).slice(0, 400)
      : '';
    throw new AppError(
      'GATEWAY_SEARCH_UNAVAILABLE',
      `${label} 网页搜索失败（HTTP ${response.status}）${rawDetail ? `：${rawDetail}` : ''}。`,
      502,
    );
  }

  const rawBody = await readBoundedResponseBytes(response, MAX_SEARCH_RESPONSE_BYTES);
  signal.throwIfAborted();
  if (!rawBody.ok) {
    throw new AppError(
      'GATEWAY_SEARCH_UNAVAILABLE',
      `${label} 网页搜索返回超出限制或无效流。`,
      502,
    );
  }
  try {
    return JSON.parse(rawBody.text);
  } catch {
    throw new AppError('GATEWAY_SEARCH_UNAVAILABLE', `${label} 网页搜索响应不是有效 JSON。`, 502);
  }
}

const MAX_SEARXNG_CONCURRENCY = 2;
const searxngConcurrencyState = new Map<string, { active: number; waiters: Array<() => void> }>();

function containsCjkCharacters(text: string): boolean {
  return /\p{Script=Han}/u.test(text);
}

function formatSearxngUnresponsiveEngines(raw: readonly unknown[] | undefined): string[] {
  if (!raw?.length) return [];
  const seen = new Set<string>();
  const formatted: string[] = [];
  for (const entry of raw) {
    let label = '';
    if (Array.isArray(entry)) {
      const engine = typeof entry[0] === 'string' ? entry[0].trim() : '';
      const reason = typeof entry[1] === 'string' ? entry[1].trim() : '';
      label = engine && reason ? `${engine}: ${reason}` : engine;
    } else if (typeof entry === 'string') {
      label = entry.trim();
    }
    if (!label) continue;
    const clipped = label.slice(0, 80);
    if (seen.has(clipped)) continue;
    seen.add(clipped);
    formatted.push(clipped);
    if (formatted.length >= 8) break;
  }
  return formatted;
}

async function withSearxngConcurrencySlot<T>(
  originKey: string,
  signal: AbortSignal,
  run: () => Promise<T>,
): Promise<T> {
  signal.throwIfAborted();
  let state = searxngConcurrencyState.get(originKey);
  if (!state) {
    state = { active: 0, waiters: [] };
    searxngConcurrencyState.set(originKey, state);
  }
  if (state.active >= MAX_SEARXNG_CONCURRENCY) {
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        const idx = state!.waiters.indexOf(wake);
        if (idx >= 0) state!.waiters.splice(idx, 1);
        reject(signal.reason instanceof Error ? signal.reason : new Error('Aborted'));
      };
      const wake = () => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      };
      signal.addEventListener('abort', onAbort, { once: true });
      state!.waiters.push(wake);
    });
    signal.throwIfAborted();
  }
  state.active += 1;
  try {
    return await run();
  } finally {
    state.active -= 1;
    const next = state.waiters.shift();
    if (next) {
      next();
    } else if (state.active === 0) {
      searxngConcurrencyState.delete(originKey);
    }
  }
}

async function searchWithSearxng(
  searxngUrl: string,
  query: string,
  domain: string | undefined,
  timeRange: GatewaySearchTimeRange | undefined,
  topic: GatewaySearchTopic,
  searchedAt: string,
  signal: AbortSignal,
): Promise<GatewaySearchResult> {
  if (!isSafeProviderEndpointUrl(searxngUrl)) {
    throw new AppError(
      'GATEWAY_SEARCH_UNAVAILABLE',
      'SearXNG 搜索地址无效，远端地址必须使用 HTTPS 且不含内嵌凭据。',
      502,
    );
  }
  const baseEndpoint = new URL(searxngUrl);
  const originKey = baseEndpoint.origin;

  const querySearxng = async (
    useTimeRange: GatewaySearchTimeRange | undefined,
    useNewsCategory: boolean,
    language: string | undefined,
  ): Promise<{ sources: Map<string, GatewaySearchSource>; unresponsiveEngines: string[] }> => {
    const endpoint = new URL(searxngUrl);
    const trimmedPath = endpoint.pathname.replace(/\/+$/u, '');
    endpoint.pathname = trimmedPath.endsWith('/search') ? trimmedPath : `${trimmedPath}/search`;
    endpoint.searchParams.set('q', domain ? `site:${domain} ${query}` : query);
    endpoint.searchParams.set('format', 'json');
    if (language) {
      endpoint.searchParams.set('language', language);
    }
    if (useTimeRange) {
      endpoint.searchParams.set('time_range', useTimeRange);
    }
    if (useNewsCategory) {
      endpoint.searchParams.set('categories', 'news');
    }

    const payload = await fetchJsonBackend(
      'SearXNG',
      endpoint,
      { method: 'GET', headers: { Accept: 'application/json' } },
      signal,
    );
    const parsed = searxngResponseSchema.safeParse(payload);
    if (!parsed.success) {
      throw new AppError('GATEWAY_SEARCH_UNAVAILABLE', 'SearXNG 网页搜索响应格式无效。', 502);
    }
    const found = new Map<string, GatewaySearchSource>();
    for (const item of parsed.data.results) {
      addVerifiedSource(
        found,
        domain,
        item.url,
        item.title,
        item.content,
        item.publishedDate ?? item.pubdate,
      );
    }
    return {
      sources: found,
      unresponsiveEngines: formatSearxngUnresponsiveEngines(parsed.data.unresponsive_engines),
    };
  };

  const initialLanguage = containsCjkCharacters(query) ? 'zh-CN' : undefined;
  const outcome = await withSearxngConcurrencySlot(originKey, signal, async () => {
    let attempt = await querySearxng(timeRange, topic === 'news', initialLanguage);
    if (
      attempt.sources.size === 0 &&
      (topic === 'news' || timeRange !== undefined || initialLanguage !== undefined)
    ) {
      const relaxed = await querySearxng(undefined, false, initialLanguage ? 'all' : undefined);
      attempt = {
        sources: relaxed.sources,
        unresponsiveEngines: relaxed.unresponsiveEngines.length
          ? relaxed.unresponsiveEngines
          : attempt.unresponsiveEngines,
      };
    }
    return attempt;
  });

  const { sources, unresponsiveEngines } = outcome;
  const baseEmptyMessage = emptySearchMessage('SearXNG', domain);
  const emptyMessage =
    unresponsiveEngines.length > 0
      ? `${baseEmptyMessage.replace(/。$/u, '')}（上游不可用引擎：${unresponsiveEngines.slice(0, 4).join('、')}）。`
      : baseEmptyMessage;

  return {
    query,
    ...(domain ? { domain } : {}),
    ...(timeRange ? { timeRange } : {}),
    ...(topic === 'news' ? { topic } : {}),
    searchedAt,
    sources: rankSearchSources(sources.values(), 12),
    ...(sources.size ? {} : { message: emptyMessage }),
    diagnostics: {
      backend: 'searxng',
      cached: false,
      ...(unresponsiveEngines.length ? { unresponsiveEngines } : {}),
    },
  };
}

async function searchWithTavily(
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

async function searchWithBrave(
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

function buildHostedSearchPrompt(
  query: string,
  domain: string | undefined,
  timeRange: GatewaySearchTimeRange | undefined,
  topic: GatewaySearchTopic,
  searchedAt: string,
): string {
  const scope = domain
    ? `在 site:${domain} 域名范围内联网搜索以下内容，并引用来自 ${domain} 的原始网页来源。不要使用其他网站。`
    : '联网搜索以下内容，并返回可核对的原始网页来源。';
  const recency = timeRange ? `优先检索最近 ${TIME_RANGE_ZH[timeRange]} 内的最新信息。` : '';
  const channel = topic === 'news' ? '重点关注近期权威新闻、官方公告与版本发布动态。' : '';
  return `当前日期：${searchedAt}。${scope}${recency}${channel}请用 3-5 条极简要点列出最相关的核实事实与日期，不要展开长文。\n用户查询：${query}`;
}

async function searchWithGoogleGemini(
  config: AppConfig,
  target: ResolvedModelTarget,
  query: string,
  domain: string | undefined,
  timeRange: GatewaySearchTimeRange | undefined,
  topic: GatewaySearchTopic,
  searchedAt: string,
  signal: AbortSignal,
  options: GatewaySearchOptions,
): Promise<GatewaySearchResult> {
  const google = createGoogleProvider(target);
  const candidates = await resolveGeminiSearchCandidates(config, target, signal);
  const resolveRedirect = options.resolveRedirect ?? defaultResolveGoogleRedirect;

  let result:
    | {
        sources?: ReadonlyArray<{ sourceType: string; url?: string; title?: string }>;
        providerMetadata?: Record<string, unknown>;
      }
    | undefined;
  let lastError: unknown;
  let usedModelId: string | undefined;

  for (let i = 0; i < candidates.length; i++) {
    const modelId = candidates[i]!;
    usedModelId = modelId;
    const thinkingCacheKey = `${target.baseUrl}|${modelId}`;
    const thinkingConfig = thinkingConfigUnsupportedModels.has(thinkingCacheKey)
      ? undefined
      : buildGeminiSearchThinkingConfig(modelId);
    const runGeminiCall = (cfg: ReturnType<typeof buildGeminiSearchThinkingConfig>) =>
      generateText({
        model: google(modelId),
        tools: {
          google_search: google.tools.googleSearch({}),
        },
        ...(cfg
          ? {
              providerOptions: {
                google: {
                  thinkingConfig: cfg,
                },
              },
            }
          : {}),
        prompt: buildHostedSearchPrompt(query, domain, timeRange, topic, searchedAt),
        // Gemini counts thinking tokens inside maxOutputTokens; leave headroom so low thinking
        // does not truncate output text / groundingSupports excerpts.
        maxOutputTokens: 1024,
        abortSignal: signal,
      });
    try {
      result = await runGeminiCall(thinkingConfig);
      break;
    } catch (error) {
      signal.throwIfAborted();
      if (thinkingConfig && isThinkingConfigRejection(error)) {
        thinkingConfigUnsupportedModels.add(thinkingCacheKey);
        try {
          result = await runGeminiCall(undefined);
          break;
        } catch (retryError) {
          signal.throwIfAborted();
          lastError = retryError;
          const canFallback =
            i < candidates.length - 1 &&
            APICallError.isInstance(retryError) &&
            (retryError.statusCode === 404 || retryError.statusCode === 400);
          if (canFallback) {
            markModelFailed(target.baseUrl, modelId);
            continue;
          }
          break;
        }
      }
      lastError = error;
      const canFallback =
        i < candidates.length - 1 &&
        APICallError.isInstance(error) &&
        (error.statusCode === 404 || error.statusCode === 400);
      if (canFallback) {
        markModelFailed(target.baseUrl, modelId);
        continue;
      }
      break;
    }
  }

  if (!result) {
    if (APICallError.isInstance(lastError)) {
      const detail = redactTokenAndSecrets(lastError.message, target.token).slice(0, 400);
      throw new AppError(
        'GATEWAY_SEARCH_UNAVAILABLE',
        `Google Gemini 网页搜索失败（HTTP ${lastError.statusCode ?? 'unknown'}）${detail ? `：${detail}` : ''}。`,
        502,
      );
    }
    throw new AppError('GATEWAY_SEARCH_UNAVAILABLE', 'Google Gemini 网页搜索失败。', 502);
  }

  signal.throwIfAborted();

  // Extract and merge multi-segment groundingSupports excerpts indexed by groundingChunk index
  const segmentsByChunkIndex = new Map<number, string[]>();
  const googleMeta = result.providerMetadata?.google;
  const groundingMeta =
    isRecord(googleMeta) && isRecord(googleMeta.groundingMetadata)
      ? googleMeta.groundingMetadata
      : undefined;
  if (groundingMeta && Array.isArray(groundingMeta.groundingSupports)) {
    for (const support of groundingMeta.groundingSupports) {
      if (!isRecord(support) || !isRecord(support.segment)) continue;
      const text = typeof support.segment.text === 'string' ? support.segment.text.trim() : '';
      if (!text || !Array.isArray(support.groundingChunkIndices)) continue;
      for (const idx of support.groundingChunkIndices) {
        if (typeof idx !== 'number') continue;
        const list = segmentsByChunkIndex.get(idx) ?? [];
        if (list.length < 3 && !list.includes(text)) {
          list.push(text);
          segmentsByChunkIndex.set(idx, list);
        }
      }
    }
  }
  const excerptByChunkIndex = new Map<number, string>();
  for (const [idx, segments] of segmentsByChunkIndex) {
    const joined = segments.join(' ').trim();
    if (joined) excerptByChunkIndex.set(idx, joined.slice(0, 600));
  }

  const rawCandidates: Array<{ url: string; title?: string; excerpt?: string }> = [];
  const seenRawUrls = new Set<string>();
  const pushRaw = (url: string | undefined, title?: string, excerpt?: string) => {
    if (!url || seenRawUrls.has(url)) return;
    seenRawUrls.add(url);
    rawCandidates.push({ url, title, excerpt });
  };

  if (groundingMeta && Array.isArray(groundingMeta.groundingChunks)) {
    groundingMeta.groundingChunks.forEach((chunk, index) => {
      if (isRecord(chunk) && isRecord(chunk.web) && typeof chunk.web.uri === 'string') {
        pushRaw(
          chunk.web.uri,
          typeof chunk.web.title === 'string' ? chunk.web.title : undefined,
          excerptByChunkIndex.get(index),
        );
      }
    });
  }
  for (const source of result.sources ?? []) {
    if (source.sourceType === 'url') {
      pushRaw(source.url, source.title);
    }
  }

  const bounded = rawCandidates.slice(0, 10);
  let redirectTotal = 0;
  let redirectResolved = 0;
  const resolvedUrls = await Promise.all(
    bounded.map(async (item) => {
      if (isGoogleGroundingRedirectUrl(item.url)) {
        redirectTotal += 1;
        const resolved = await resolveRedirect(item.url, signal);
        if (resolved) redirectResolved += 1;
        return resolved;
      }
      return item.url;
    }),
  );

  const sources = new Map<string, GatewaySearchSource>();
  bounded.forEach((item, index) => {
    addVerifiedSource(sources, domain, resolvedUrls[index], item.title, item.excerpt);
  });

  return {
    query,
    ...(domain ? { domain } : {}),
    ...(timeRange ? { timeRange } : {}),
    searchedAt,
    sources: rankSearchSources(sources.values(), 10),
    ...(sources.size ? {} : { message: emptySearchMessage(undefined, domain) }),
    diagnostics: {
      backend: 'google-gemini',
      ...(usedModelId ? { model: usedModelId } : {}),
      cached: false,
      ...(redirectTotal > 0 ? { redirectResolved, redirectTotal } : {}),
    },
  };
}

async function searchWithOpenAIResponses(
  config: AppConfig,
  target: ResolvedModelTarget,
  query: string,
  domain: string | undefined,
  timeRange: GatewaySearchTimeRange | undefined,
  topic: GatewaySearchTopic,
  searchedAt: string,
  signal: AbortSignal,
): Promise<GatewaySearchResult> {
  const openai = createOpenAiProvider(target);
  const candidates = resolveOpenAiSearchCandidates(config, target);

  let result:
    | {
        sources?: ReadonlyArray<{ sourceType: string; url?: string; title?: string }>;
        providerMetadata?: Record<string, unknown>;
      }
    | undefined;
  let lastError: unknown;
  let usedModelId: string | undefined;

  for (let i = 0; i < candidates.length; i++) {
    const modelId = candidates[i]!;
    usedModelId = modelId;
    try {
      result = await generateText({
        model: openai.responses(modelId),
        tools: {
          web_search: openai.tools.webSearch({}),
        },
        prompt: buildHostedSearchPrompt(query, domain, timeRange, topic, searchedAt),
        maxOutputTokens: 512,
        abortSignal: signal,
      });
      break;
    } catch (error) {
      signal.throwIfAborted();
      lastError = error;
      const canFallback =
        i < candidates.length - 1 &&
        APICallError.isInstance(error) &&
        (error.statusCode === 404 || error.statusCode === 400);
      if (canFallback) {
        markModelFailed(target.baseUrl, modelId);
        continue;
      }
      break;
    }
  }

  if (!result) {
    if (APICallError.isInstance(lastError)) {
      const detail = redactTokenAndSecrets(lastError.message, target.token).slice(0, 400);
      throw new AppError(
        'GATEWAY_SEARCH_UNAVAILABLE',
        `OpenAI 网页搜索失败（HTTP ${lastError.statusCode ?? 'unknown'}）${detail ? `：${detail}` : ''}。`,
        502,
      );
    }
    throw new AppError('GATEWAY_SEARCH_UNAVAILABLE', 'OpenAI 网页搜索失败。', 502);
  }

  signal.throwIfAborted();
  const sources = new Map<string, GatewaySearchSource>();
  for (const source of result.sources ?? []) {
    if (source.sourceType === 'url') {
      addVerifiedSource(sources, domain, source.url, source.title);
    }
  }

  return {
    query,
    ...(domain ? { domain } : {}),
    ...(timeRange ? { timeRange } : {}),
    searchedAt,
    sources: rankSearchSources(sources.values(), 12),
    ...(sources.size ? {} : { message: emptySearchMessage(undefined, domain) }),
    diagnostics: {
      backend: 'openai-responses',
      ...(usedModelId ? { model: usedModelId } : {}),
      cached: false,
    },
  };
}

interface AnthropicSearchBlock {
  type: string;
  name?: string;
  // web_search_tool_result content is either a source array or a terminal error object.
  content?: unknown;
  citations?: unknown;
}

function collectAnthropicSearchSources(
  blocks: readonly AnthropicSearchBlock[],
  domain: string | undefined,
): { sources: Map<string, GatewaySearchSource>; sawToolUse: boolean; sawToolResultError: boolean } {
  const sources = new Map<string, GatewaySearchSource>();
  let sawToolUse = false;
  let sawToolResultError = false;
  for (const block of blocks) {
    if (block.type === 'server_tool_use' && block.name === 'web_search') {
      sawToolUse = true;
    }
    if (block.type === 'web_search_tool_result' && !Array.isArray(block.content)) {
      // Terminating error blocks (e.g. Ark's web_search_tool_result_error/max_uses_exceeded) can
      // follow a valid result block. Keep the sources already collected instead of failing the run.
      sawToolResultError = true;
      continue;
    }
    const candidates =
      block.type === 'text'
        ? (block.citations ?? [])
        : block.type === 'web_search_tool_result'
          ? block.content
          : [];
    if (!Array.isArray(candidates)) continue;
    for (const candidate of candidates) {
      const source = sourceSchema.safeParse(candidate);
      if (!source.success) continue;
      addVerifiedSource(
        sources,
        domain,
        source.data.url,
        source.data.title,
        source.data.cited_text,
      );
    }
  }
  return { sources, sawToolUse, sawToolResultError };
}

function buildAnthropicSearchResult(
  target: ResolvedModelTarget,
  query: string,
  domain: string | undefined,
  timeRange: GatewaySearchTimeRange | undefined,
  searchedAt: string,
  sources: Map<string, GatewaySearchSource>,
): GatewaySearchResult {
  return {
    query,
    ...(domain ? { domain } : {}),
    ...(timeRange ? { timeRange } : {}),
    searchedAt,
    sources: rankSearchSources(sources.values(), 12),
    ...(sources.size ? {} : { message: emptySearchMessage(undefined, domain) }),
    diagnostics: {
      backend: 'anthropic-messages',
      model: target.upstreamModelId,
      cached: false,
    },
  };
}

const sseBlockStartSchema = z
  .object({
    type: z.literal('content_block_start'),
    index: z.number().int().nonnegative(),
    content_block: z.object({ type: z.string() }).passthrough(),
  })
  .passthrough();

const sseErrorSchema = z
  .object({
    type: z.literal('error'),
    error: z.object({ message: z.string().optional(), type: z.string().optional() }).passthrough(),
  })
  .passthrough();

/**
 * Streaming variant: server-side web_search tool results arrive in content_block_start events long
 * before the model finishes its summary. We resolve as soon as the tool-result phase ends (the next
 * thinking/text block starts) and cancel the remaining upstream stream, matching CLI latency.
 */
async function searchWithAnthropicStream(
  target: ResolvedModelTarget,
  query: string,
  domain: string | undefined,
  timeRange: GatewaySearchTimeRange | undefined,
  topic: GatewaySearchTopic,
  searchedAt: string,
  signal: AbortSignal,
): Promise<GatewaySearchResult> {
  const endpoint = resolveMessagesEndpoint(target.baseUrl);
  if (!endpoint) {
    throw new AppError('GATEWAY_SEARCH_UNAVAILABLE', '模型网关地址无效。', 502);
  }
  const upstreamController = new AbortController();
  const onAbort = () => upstreamController.abort(signal.reason);
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: upstreamController.signal,
      headers: {
        'Content-Type': 'application/json',
        'anthropic-version': ANTHROPIC_VERSION,
        ...buildProviderAuthHeaders(target.authScheme, target.token),
      },
      body: JSON.stringify(
        buildAnthropicMessagesBody({
          target,
          taskKind: 'utility',
          maxTokens: 1200,
          stream: true,
          messages: [
            {
              role: 'user',
              content: buildHostedSearchPrompt(query, domain, timeRange, topic, searchedAt),
            },
          ],
          tools: [
            {
              type: 'web_search_20250305',
              name: 'web_search',
              max_uses: 1,
              ...(domain ? { allowed_domains: [domain] } : {}),
            },
          ],
          signal: upstreamController.signal,
        }),
      ),
    });
    if (!response.ok) {
      const errorDetails = await parseUpstreamErrorBody(response);
      const detail = errorDetails.upstreamMessage ? `：${errorDetails.upstreamMessage}` : '';
      throw new AppError(
        'GATEWAY_SEARCH_UNAVAILABLE',
        `当前模型网关的网页搜索失败（HTTP ${response.status}）${detail}。`,
        502,
      );
    }

    // Some proxies ignore stream:true and answer with a plain JSON message.
    if (!response.headers.get('content-type')?.includes('text/event-stream') || !response.body) {
      const data = (await response.json()) as { content?: AnthropicSearchBlock[] };
      return finalizeAnthropicBlocks(
        target,
        query,
        domain,
        timeRange,
        searchedAt,
        data.content ?? [],
      );
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const blocks: AnthropicSearchBlock[] = [];
    let sawToolResultPhase = false;

    const consumeEvent = (rawEvent: string): boolean => {
      const dataLine = rawEvent.split('\n').find((line) => line.startsWith('data:'));
      if (!dataLine) return false;
      let evt: unknown;
      try {
        evt = JSON.parse(dataLine.slice(5).trim());
      } catch {
        return false;
      }
      const errorEvent = sseErrorSchema.safeParse(evt);
      if (errorEvent.success) {
        throw new AppError(
          'GATEWAY_SEARCH_FAILED',
          `模型网关网页搜索错误：${errorEvent.data.error.message ?? errorEvent.data.error.type ?? 'unknown'}。`,
          502,
        );
      }
      const blockStart = sseBlockStartSchema.safeParse(evt);
      if (!blockStart.success) return false;
      const block = blockStart.data.content_block as AnthropicSearchBlock;
      blocks.push(block);
      if (block.type === 'web_search_tool_result') {
        sawToolResultPhase = true;
        return false;
      }
      // Tool-result phase finished: sources are complete, the remaining stream is only summary.
      return sawToolResultPhase;
    };

    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let separator: number;
      while ((separator = buffer.indexOf('\n\n')) >= 0) {
        const rawEvent = buffer.slice(0, separator);
        buffer = buffer.slice(separator + 2);
        if (consumeEvent(rawEvent)) {
          upstreamController.abort();
          return finalizeAnthropicBlocks(target, query, domain, timeRange, searchedAt, blocks);
        }
      }
    }
    return finalizeAnthropicBlocks(target, query, domain, timeRange, searchedAt, blocks);
  } catch (error) {
    if (signal.aborted) signal.throwIfAborted();
    if (error instanceof AppError) throw error;
    if (upstreamController.signal.aborted) {
      // Our own early-cancel must not surface as an error once sources were collected.
      throw new AppError('GATEWAY_SEARCH_UNAVAILABLE', '当前模型网关的网页搜索失败。', 502);
    }
    throw new AppError(
      'GATEWAY_SEARCH_UNAVAILABLE',
      `当前模型网关的网页搜索失败：${error instanceof Error ? redactSecrets(error.message, 'diagnostic') : '网络错误'}。`,
      502,
    );
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

function finalizeAnthropicBlocks(
  target: ResolvedModelTarget,
  query: string,
  domain: string | undefined,
  timeRange: GatewaySearchTimeRange | undefined,
  searchedAt: string,
  blocks: readonly AnthropicSearchBlock[],
): GatewaySearchResult {
  const { sources, sawToolUse, sawToolResultError } = collectAnthropicSearchSources(blocks, domain);
  if (!sawToolUse && sources.size === 0) {
    // Distinguishes "gateway did not exercise web search over SSE" (worth a non-stream retry)
    // from genuine upstream failures, which must propagate without a second billable call.
    throw new AppError(
      'GATEWAY_SEARCH_STREAM_SHAPE',
      '流式响应中没有网页搜索调用，回退非流式请求。',
      502,
    );
  }
  if (sources.size === 0 && sawToolResultError) {
    throw new AppError('GATEWAY_SEARCH_FAILED', '当前模型网关未能完成网页搜索。', 502);
  }
  return buildAnthropicSearchResult(target, query, domain, timeRange, searchedAt, sources);
}

async function searchWithAnthropic(
  target: ResolvedModelTarget,
  query: string,
  domain: string | undefined,
  timeRange: GatewaySearchTimeRange | undefined,
  topic: GatewaySearchTopic,
  searchedAt: string,
  signal: AbortSignal,
): Promise<GatewaySearchResult> {
  try {
    return await searchWithAnthropicStream(
      target,
      query,
      domain,
      timeRange,
      topic,
      searchedAt,
      signal,
    );
  } catch (streamError) {
    // Only the "SSE carried no search call" shape triggers a single non-streaming retry; HTTP and
    // tool-level failures propagate directly to avoid a second billable upstream request.
    if (
      streamError instanceof AppError &&
      streamError.code === 'GATEWAY_SEARCH_STREAM_SHAPE' &&
      !signal.aborted
    ) {
      return searchWithAnthropicNonStream(
        target,
        query,
        domain,
        timeRange,
        topic,
        searchedAt,
        signal,
      );
    }
    throw streamError;
  }
}

async function searchWithAnthropicNonStream(
  target: ResolvedModelTarget,
  query: string,
  domain: string | undefined,
  timeRange: GatewaySearchTimeRange | undefined,
  topic: GatewaySearchTopic,
  searchedAt: string,
  signal: AbortSignal,
): Promise<GatewaySearchResult> {
  let response;
  try {
    response = await defaultLlmClient.send({
      target,
      taskKind: 'utility',
      maxTokens: 1200,
      messages: [
        {
          role: 'user',
          content: buildHostedSearchPrompt(query, domain, timeRange, topic, searchedAt),
        },
      ],
      tools: [
        {
          type: 'web_search_20250305',
          name: 'web_search',
          max_uses: 1,
          ...(domain ? { allowed_domains: [domain] } : {}),
        },
      ],
      signal,
    });
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof LlmError && error.kind === 'http') {
      const detail = error.details.upstreamMessage ? `：${error.details.upstreamMessage}` : '';
      throw new AppError(
        'GATEWAY_SEARCH_UNAVAILABLE',
        `当前模型网关的网页搜索失败（HTTP ${error.details.httpStatus ?? 'unknown'}）${detail}。`,
        502,
      );
    }
    throw new AppError('GATEWAY_SEARCH_UNAVAILABLE', '当前模型网关的网页搜索失败。', 502);
  }

  signal.throwIfAborted();
  const parsed = responseContentSchema.safeParse(response.content);
  if (
    !parsed.success ||
    !parsed.data.some((block) => block.type === 'server_tool_use' && block.name === 'web_search')
  ) {
    throw new AppError('GATEWAY_SEARCH_UNAVAILABLE', '当前模型网关没有返回网页搜索调用。', 502);
  }

  const { sources, sawToolResultError } = collectAnthropicSearchSources(
    parsed.data as AnthropicSearchBlock[],
    domain,
  );
  if (sources.size === 0 && sawToolResultError) {
    throw new AppError('GATEWAY_SEARCH_FAILED', '当前模型网关未能完成网页搜索。', 502);
  }
  return buildAnthropicSearchResult(target, query, domain, timeRange, searchedAt, sources);
}

function mergeSupplementedResults(
  primary: GatewaySearchResult,
  supplement: GatewaySearchResult,
): GatewaySearchResult {
  const merged = new Map<string, GatewaySearchSource>();
  for (const s of [...primary.sources, ...supplement.sources]) {
    const existing = merged.get(s.url);
    if (!existing) {
      merged.set(s.url, { ...s });
    } else if (!existing.publishedDate && s.publishedDate) {
      merged.set(s.url, { ...existing, publishedDate: s.publishedDate });
    }
  }
  return {
    ...primary,
    sources: rankSearchSources(merged.values(), 12),
    ...(primary.diagnostics
      ? {
          diagnostics: {
            ...primary.diagnostics,
            ...(supplement.diagnostics?.backend
              ? { supplementedBy: supplement.diagnostics.backend }
              : {}),
          },
        }
      : {}),
  };
}

export async function searchGateway(
  config: AppConfig,
  input: z.infer<z.ZodObject<typeof gatewaySearchArgs>>,
  signal: AbortSignal,
  options: GatewaySearchOptions = {},
): Promise<GatewaySearchResult> {
  const normalizedInput =
    typeof input.domain === 'string' && input.domain.trim() === ''
      ? { ...input, domain: undefined }
      : input;
  const { query, domain, timeRange, topic } = z.object(gatewaySearchArgs).parse(normalizedInput);
  const effectiveTopic: GatewaySearchTopic =
    topic ?? (timeRange === 'day' || timeRange === 'week' ? 'news' : 'general');
  const searchedAt = currentLocalDateString();
  const requestSignal = AbortSignal.any([
    signal,
    AbortSignal.timeout(STANDALONE_SEARCH_TIMEOUT_MS),
  ]);
  const hostedSignal = AbortSignal.any([
    signal,
    AbortSignal.timeout(options.hostedTimeoutMs ?? HOSTED_SEARCH_TIMEOUT_MS),
  ]);
  const mode = config.webSearch?.provider ?? 'auto';
  const searxngUrl = config.webSearch?.searxngUrl?.trim() || '';
  const preferredDomains = config.webSearch?.preferredDomains ?? [];
  const blockedDomains = config.webSearch?.blockedDomains ?? [];
  const tavilyKey =
    options.tavilyApiKey !== undefined ? options.tavilyApiKey?.trim() || '' : resolveTavilyApiKey();
  const braveKey =
    options.braveApiKey !== undefined ? options.braveApiKey?.trim() || '' : resolveBraveApiKey();
  const normalizedQuery = query.trim().toLowerCase();
  const domainPolicyKey = `${preferredDomains.join(',')}|${blockedDomains.join(',')}`;

  const runWithCache = async (
    scope: string,
    execute: (execSignal: AbortSignal) => Promise<GatewaySearchResult>,
    scopeSignal: AbortSignal = requestSignal,
  ): Promise<GatewaySearchResult> => {
    scopeSignal.throwIfAborted();
    const cacheKey = `${scope}|${domain ?? '*'}|${timeRange ?? '*'}|${effectiveTopic}|${domainPolicyKey}|${normalizedQuery}`;
    if (!options.disableCache) {
      const cached = readCachedSearch(cacheKey);
      if (cached) return cached;
    }
    if (options.disableCache) {
      return applyDomainPolicy(
        await execute(scopeSignal),
        preferredDomains,
        blockedDomains,
        domain,
      );
    }

    let entry = inFlightSearches.get(cacheKey);
    if (!entry) {
      const controller = new AbortController();
      const promise = execute(controller.signal)
        .then((rawResult) => {
          const result = applyDomainPolicy(rawResult, preferredDomains, blockedDomains, domain);
          if (result.sources.length > 0) {
            writeCachedSearch(cacheKey, result);
          }
          return result;
        })
        .finally(() => {
          if (inFlightSearches.get(cacheKey)?.promise === promise) {
            inFlightSearches.delete(cacheKey);
          }
        });
      entry = { controller, waiters: 0, promise };
      inFlightSearches.set(cacheKey, entry);
    }

    entry.waiters += 1;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      entry.waiters -= 1;
      if (entry.waiters <= 0) {
        entry.controller.abort();
        if (inFlightSearches.get(cacheKey) === entry) {
          inFlightSearches.delete(cacheKey);
        }
      }
    };

    return await new Promise<GatewaySearchResult>((resolve, reject) => {
      const onAbort = () => {
        release();
        reject(scopeSignal.reason ?? new DOMException('Aborted', 'AbortError'));
      };
      if (scopeSignal.aborted) {
        onAbort();
        return;
      }
      scopeSignal.addEventListener('abort', onAbort, { once: true });
      entry.promise.then(
        (result) => {
          scopeSignal.removeEventListener('abort', onAbort);
          if (!released) {
            released = true;
            entry.waiters -= 1;
            resolve({
              ...result,
              sources: result.sources.map((s) => ({ ...s })),
              ...(result.diagnostics ? { diagnostics: { ...result.diagnostics } } : {}),
            });
          }
        },
        (error) => {
          scopeSignal.removeEventListener('abort', onAbort);
          if (!released) {
            released = true;
            entry.waiters -= 1;
            reject(error);
          }
        },
      );
    });
  };

  const runModelHostedSearch = (): Promise<GatewaySearchResult> => {
    const resolvedTarget = resolveSearchTarget(config);
    if (!resolvedTarget) {
      throw new AppError(
        'GATEWAY_SEARCH_UNAVAILABLE',
        '当前模型提供方不支持内置网页搜索，且未配置可用的独立搜索（SearXNG/Tavily/Brave）或托管搜索提供方（Google Gemini / OpenAI / Anthropic）。',
        502,
      );
    }
    // Gemini/OpenAI paths consume webSearch.model inside their own candidate selection; the
    // Anthropic path needs the override applied here so a lightweight search model actually takes
    // effect instead of silently falling back to the chat model.
    const overrideModel = config.webSearch?.model?.trim();
    const searchTarget =
      overrideModel && resolvedTarget.protocol === 'anthropic-messages'
        ? applyHostedModelOverride(resolvedTarget, overrideModel)
        : resolvedTarget;
    const modelScope = `model:${searchTarget.protocol}:${searchTarget.baseUrl}:${config.webSearch?.model ?? searchTarget.upstreamModelId}`;
    return runWithCache(
      modelScope,
      (execSignal) => {
        if (searchTarget.protocol === 'google-gemini') {
          return searchWithGoogleGemini(
            config,
            searchTarget,
            query,
            domain,
            timeRange,
            effectiveTopic,
            searchedAt,
            execSignal,
            options,
          );
        }
        if (searchTarget.protocol === 'openai-responses') {
          return searchWithOpenAIResponses(
            config,
            searchTarget,
            query,
            domain,
            timeRange,
            effectiveTopic,
            searchedAt,
            execSignal,
          );
        }
        return searchWithAnthropic(
          searchTarget,
          query,
          domain,
          timeRange,
          effectiveTopic,
          searchedAt,
          execSignal,
        );
      },
      hostedSignal,
    ).catch((error: unknown) => {
      if (hostedSignal.aborted && !signal.aborted) {
        throw new AppError(
          'GATEWAY_SEARCH_TIMEOUT',
          `模型托管网页搜索在 ${Math.round((options.hostedTimeoutMs ?? HOSTED_SEARCH_TIMEOUT_MS) / 1000)} 秒内未返回；该路径包含提供商侧搜索与模型总结，耗时通常高于独立搜索后端，可改用 SearXNG/Tavily/Brave 或稍后重试。`,
          504,
        );
      }
      throw error;
    });
  };

  // Layer 1: Dedicated pure-search backends (zero extra LLM round-trip)
  if (mode === 'searxng') {
    if (!searxngUrl) {
      throw new AppError(
        'GATEWAY_SEARCH_UNAVAILABLE',
        '已选择 SearXNG 联网搜索，但未配置 SearXNG 地址。',
        502,
      );
    }
    return runWithCache(`searxng:${searxngUrl}`, (execSignal) =>
      searchWithSearxng(
        searxngUrl,
        query,
        domain,
        timeRange,
        effectiveTopic,
        searchedAt,
        execSignal,
      ),
    );
  }
  if (mode === 'tavily') {
    if (!tavilyKey) {
      throw new AppError(
        'GATEWAY_SEARCH_UNAVAILABLE',
        '已选择 Tavily 联网搜索，但未配置 Tavily API Key。',
        502,
      );
    }
    return runWithCache(
      `tavily:${options.tavilyEndpoint ?? DEFAULT_TAVILY_ENDPOINT}`,
      (execSignal) =>
        searchWithTavily(
          tavilyKey,
          query,
          domain,
          timeRange,
          effectiveTopic,
          searchedAt,
          execSignal,
          options.tavilyEndpoint,
        ),
    );
  }
  if (mode === 'brave') {
    if (!braveKey) {
      throw new AppError(
        'GATEWAY_SEARCH_UNAVAILABLE',
        '已选择 Brave 联网搜索，但未配置 Brave API Key。',
        502,
      );
    }
    return runWithCache(`brave:${options.braveEndpoint ?? DEFAULT_BRAVE_ENDPOINT}`, (execSignal) =>
      searchWithBrave(
        braveKey,
        query,
        domain,
        timeRange,
        searchedAt,
        execSignal,
        options.braveEndpoint,
      ),
    );
  }
  if (mode === 'auto') {
    const standaloneBackends: Array<{
      kind: 'searxng' | 'tavily' | 'brave';
      key: string;
      execute: () => Promise<GatewaySearchResult>;
    }> = [];
    if (searxngUrl) {
      const scope = `searxng:${searxngUrl}`;
      standaloneBackends.push({
        kind: 'searxng',
        key: scope,
        execute: () =>
          runWithCache(scope, (execSignal) =>
            searchWithSearxng(
              searxngUrl,
              query,
              domain,
              timeRange,
              effectiveTopic,
              searchedAt,
              execSignal,
            ),
          ),
      });
    }
    if (tavilyKey) {
      const scope = `tavily:${options.tavilyEndpoint ?? DEFAULT_TAVILY_ENDPOINT}`;
      standaloneBackends.push({
        kind: 'tavily',
        key: scope,
        execute: () =>
          runWithCache(scope, (execSignal) =>
            searchWithTavily(
              tavilyKey,
              query,
              domain,
              timeRange,
              effectiveTopic,
              searchedAt,
              execSignal,
              options.tavilyEndpoint,
            ),
          ),
      });
    }
    if (braveKey) {
      const scope = `brave:${options.braveEndpoint ?? DEFAULT_BRAVE_ENDPOINT}`;
      standaloneBackends.push({
        kind: 'brave',
        key: scope,
        execute: () =>
          runWithCache(scope, (execSignal) =>
            searchWithBrave(
              braveKey,
              query,
              domain,
              timeRange,
              searchedAt,
              execSignal,
              options.braveEndpoint,
            ),
          ),
      });
    }

    const hasModelFallback = Boolean(resolveSearchTarget(config));
    let lastEmptyResult: GatewaySearchResult | undefined;
    let lastError: unknown;

    for (let i = 0; i < standaloneBackends.length; i++) {
      const backend = standaloneBackends[i]!;
      const hasSubsequentFallback = i < standaloneBackends.length - 1 || hasModelFallback;
      if (hasSubsequentFallback && isBackendOnCooldown(backend.key)) {
        continue;
      }
      try {
        const result = await backend.execute();
        if (result.sources.length > 0) {
          // Sparse open-web supplement: when SearXNG returns only 1-2 results on an open-web query,
          // supplement from the next available fallback backend and merge deduplicated sources.
          if (
            backend.kind === 'searxng' &&
            !domain &&
            result.sources.length < SPARSE_OPEN_WEB_THRESHOLD &&
            hasSubsequentFallback
          ) {
            const nextStandalone = standaloneBackends
              .slice(i + 1)
              .find((candidate) => !isBackendOnCooldown(candidate.key));
            try {
              const supplement = nextStandalone
                ? await nextStandalone.execute()
                : hasModelFallback
                  ? await runModelHostedSearch()
                  : undefined;
              if (supplement && supplement.sources.length > 0) {
                return applyDomainPolicy(
                  mergeSupplementedResults(result, supplement),
                  preferredDomains,
                  blockedDomains,
                  domain,
                );
              }
            } catch (suppError) {
              requestSignal.throwIfAborted();
              if (nextStandalone) markBackendFailed(nextStandalone.key);
            }
          }
          return result;
        }
        lastEmptyResult = result;
      } catch (error) {
        requestSignal.throwIfAborted();
        markBackendFailed(backend.key);
        lastError = error;
      }
    }

    if (hasModelFallback) {
      return runModelHostedSearch();
    }
    if (lastEmptyResult) return lastEmptyResult;
    if (lastError) throw lastError;
  }

  // Layer 2: Model-hosted search fallback (Gemini / OpenAI / Anthropic / DeepSeek auto-borrow)
  return runModelHostedSearch();
}
