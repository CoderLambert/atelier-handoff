/**
 * @file Anthropic Messages 协议模型托管联网搜索实现。
 * @implementation 支持 SSE 流式 web_search_20250305 在工具结果阶段完成后立即早停，并在代理未触发流式搜索时单次回退至非流式请求。
 * @updated 2026-12-04T14:45:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/types.js';
import {
  buildAnthropicMessagesBody,
  defaultLlmClient,
  LlmError,
} from '#server/modules/providers/index.js';
import {
  resolveMessagesEndpoint,
  type ResolvedModelTarget,
} from '#server/modules/providers/index.js';
import {
  buildProviderAuthHeaders,
  parseUpstreamErrorBody,
} from '#server/modules/providers/index.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import { buildHostedSearchPrompt } from './http-client.js';
import { addVerifiedSource, emptySearchMessage, rankSearchSources } from './sources.js';
import {
  ANTHROPIC_VERSION,
  type GatewaySearchResult,
  type GatewaySearchSource,
  type GatewaySearchTimeRange,
  type GatewaySearchTopic,
} from './types.js';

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
