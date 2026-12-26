/**
 * @file OpenAI Responses 模型托管联网搜索实现。
 * @implementation 通过 Vercel AI SDK 调用 OpenAI Responses webSearch 工具，支持轻量候选模型回退、错误脱敏与域名来源校验。
 * @updated 2026-12-04T14:45:00+08:00
 */
import { APICallError, generateText } from 'ai';
import { AppError, type AppConfig } from '#shared/types.js';
import { createOpenAiProvider, redactTokenAndSecrets } from '#server/modules/providers/index.js';
import type { ResolvedModelTarget } from '#server/modules/providers/index.js';
import { buildHostedSearchPrompt } from './http-client.js';
import { addVerifiedSource, emptySearchMessage, rankSearchSources } from './sources.js';
import { markModelFailed, resolveOpenAiSearchCandidates } from './hosted-target.js';
import type {
  GatewaySearchResult,
  GatewaySearchSource,
  GatewaySearchTimeRange,
  GatewaySearchTopic,
} from './types.js';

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
    const modelId = candidates[i];
    if (!modelId) continue;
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
