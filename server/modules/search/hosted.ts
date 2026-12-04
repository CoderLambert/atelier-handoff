/**
 * @file 模型托管联网搜索实现（Google Gemini / OpenAI Responses / Anthropic Messages）。
 * @implementation 负责托管搜索目标解析与跨提供商借用策略、Gemini Flash 动态发现/404 降级/跳转还原与 grounding 摘要提取、OpenAI Responses 搜索以及 Anthropic SSE 流式早停与非流式回退。
 * @updated 2026-12-04T14:35:00+08:00
 */
import { APICallError, generateText } from 'ai';
import { z } from 'zod';
import {
  AppError,
  resolveModelProfile,
  type AppConfig,
  type ProviderEndpoint,
} from '../../../shared/types.js';
import {
  createGoogleProvider,
  createOpenAiProvider,
  redactTokenAndSecrets,
} from '../providers/ai-sdk-transports.js';
import { discoverSingleProvider } from '../providers/discovery.js';
import { buildAnthropicMessagesBody, defaultLlmClient, LlmError } from '../providers/llm-client.js';
import {
  resolveGatewayToken,
  resolveMessagesEndpoint,
  resolveModelTarget,
  resolveProviderToken,
  type ResolvedModelTarget,
} from '../providers/resolver.js';
import { buildProviderAuthHeaders, parseUpstreamErrorBody } from '../providers/transport-types.js';
import { redactSecrets } from '../../secret-redaction.js';
import {
  addVerifiedSource,
  buildGeminiSearchThinkingConfig,
  buildHostedSearchPrompt,
  emptySearchMessage,
  hostnameOf,
  isGoogleGroundingRedirectUrl,
  isHostedAnthropicSearchEndpoint,
  isRecord,
  pickFastestGeminiSearchModel,
  pickLatestGeminiFlashModel,
  rankSearchSources,
  supportsMinimalOrOffThinking,
} from './helpers.js';
import {
  ANTHROPIC_VERSION,
  DISCOVERED_FLASH_TTL_MS,
  FAILED_MODEL_COOLDOWN_MS,
  NO_HOSTED_SEARCH_HOSTS,
  NO_HOSTED_SEARCH_VENDORS,
  type GatewaySearchOptions,
  type GatewaySearchResult,
  type GatewaySearchSource,
  type GatewaySearchTimeRange,
  type GatewaySearchTopic,
  type HostedSearchProviderEntry,
} from './types.js';

const failedSearchModels = new Map<string, number>();
const thinkingConfigUnsupportedModels = new Set<string>();
const discoveredGeminiFlashCache = new Map<
  string,
  { expiresAt: number; latestFlash: string | null; fastestSearch: string | null }
>();

export function clearHostedSearchCaches(): void {
  failedSearchModels.clear();
  thinkingConfigUnsupportedModels.clear();
  discoveredGeminiFlashCache.clear();
}

const sourceSchema = z.object({
  url: z.string().max(4096),
  title: z.string().max(1000).nullable().optional(),
  cited_text: z.string().max(8000).optional(),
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

export function applyHostedModelOverride(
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

function isThinkingConfigRejection(error: unknown): boolean {
  if (!APICallError.isInstance(error) || error.statusCode !== 400) return false;
  const detail = `${error.message ?? ''} ${error.responseBody ?? ''}`;
  return /\bthinking\b/iu.test(detail);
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

export async function searchWithGoogleGemini(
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

export async function searchWithOpenAIResponses(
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

export async function searchWithAnthropic(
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
