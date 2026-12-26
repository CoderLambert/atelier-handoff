/**
 * @file Google Gemini 模型托管联网搜索实现。
 * @implementation 通过 Vercel AI SDK 调用 Gemini googleSearch 工具，支持动态 Flash 候选择优、思考参数 400 自动回退、404 模型降级、groundingSupports 摘要拼接与 vertexaisearch 跳转安全还原。
 * @updated 2026-12-04T14:45:00+08:00
 */
import { APICallError, generateText } from 'ai';
import { AppError, type AppConfig } from '#shared/types.js';
import { createGoogleProvider, redactTokenAndSecrets } from '#server/modules/providers/index.js';
import type { ResolvedModelTarget } from '#server/modules/providers/index.js';
import { buildGeminiSearchThinkingConfig } from './gemini-models.js';
import { buildHostedSearchPrompt } from './http-client.js';
import {
  addVerifiedSource,
  emptySearchMessage,
  isGoogleGroundingRedirectUrl,
  isRecord,
  rankSearchSources,
} from './sources.js';
import {
  isThinkingConfigUnsupported,
  markModelFailed,
  markThinkingConfigUnsupported,
  resolveGeminiSearchCandidates,
} from './hosted-target.js';
import type {
  GatewaySearchOptions,
  GatewaySearchResult,
  GatewaySearchSource,
  GatewaySearchTimeRange,
  GatewaySearchTopic,
} from './types.js';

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
    const modelId = candidates[i];
    if (!modelId) continue;
    usedModelId = modelId;
    const thinkingConfig = isThinkingConfigUnsupported(target.baseUrl, modelId)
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
        markThinkingConfigUnsupported(target.baseUrl, modelId);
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
