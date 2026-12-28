/**
 * @file 两级联网搜索路由编排与短期去重缓存。
 * @implementation 维护搜索结果缓存、并发在途去重与后端冷却状态；优先按模式或 auto 顺序调度独立搜索后端（SearXNG/Tavily/Brave，含稀疏结果补充），未配置或失败时回退至模型托管搜索。
 * @updated 2026-12-28T13:02:00-08:00
 */
import { z } from 'zod';
import { AppError, type AppConfig } from '#shared/types.js';
import { resolveBraveApiKey, searchWithBrave } from './brave.js';
import { applyDomainPolicy, currentLocalDateString, mergeSupplementedResults } from './sources.js';
import {
  applyHostedModelOverride,
  clearHostedSearchCaches,
  resolveSearchTarget,
  searchWithAnthropic,
  searchWithGoogleGemini,
  searchWithOpenAIResponses,
} from './hosted.js';
import { searchWithSearxng } from './searxng.js';
import { resolveTavilyApiKey, searchWithTavily } from './tavily.js';
import {
  DEFAULT_BRAVE_ENDPOINT,
  DEFAULT_TAVILY_ENDPOINT,
  FAILED_BACKEND_COOLDOWN_MS,
  gatewaySearchArgs,
  HOSTED_SEARCH_TIMEOUT_MS,
  SEARCH_CACHE_MAX_ENTRIES,
  SEARCH_CACHE_TTL_MS,
  SPARSE_OPEN_WEB_THRESHOLD,
  STANDALONE_SEARCH_TIMEOUT_MS,
  type GatewaySearchOptions,
  type GatewaySearchResult,
  type GatewaySearchTopic,
  type InFlightSearch,
} from './types.js';

const searchResultCache = new Map<string, { expiresAt: number; result: GatewaySearchResult }>();
const inFlightSearches = new Map<string, InFlightSearch>();
const failedSearchBackends = new Map<string, number>();

export function clearGatewaySearchCaches(): void {
  searchResultCache.clear();
  failedSearchBackends.clear();
  clearHostedSearchCaches();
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
      const backend = standaloneBackends[i];
      if (!backend) continue;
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
            } catch {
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
    if (lastError) throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  // Layer 2: Model-hosted search fallback (Gemini / OpenAI / Anthropic / DeepSeek auto-borrow)
  return runModelHostedSearch();
}
