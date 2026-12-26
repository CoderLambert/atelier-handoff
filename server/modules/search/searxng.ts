/**
 * @file SearXNG 独立联网搜索后端实现。
 * @implementation 负责 SearXNG URL 安全校验、按源站并发闸门控制、CJK 语言路由与空结果放宽重试，以及不可用上游引擎诊断汇总。
 * @updated 2026-12-04T14:35:00+08:00
 */
import { z } from 'zod';
import { AppError, isSafeProviderEndpointUrl } from '#shared/types.js';
import { fetchJsonBackend } from './http-client.js';
import { addVerifiedSource, emptySearchMessage, rankSearchSources } from './sources.js';
import type {
  GatewaySearchResult,
  GatewaySearchSource,
  GatewaySearchTimeRange,
  GatewaySearchTopic,
} from './types.js';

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
    const waitingState = state;
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        const idx = waitingState.waiters.indexOf(wake);
        if (idx >= 0) waitingState.waiters.splice(idx, 1);
        reject(signal.reason instanceof Error ? signal.reason : new Error('Aborted'));
      };
      const wake = () => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      };
      signal.addEventListener('abort', onAbort, { once: true });
      waitingState.waiters.push(wake);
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

export async function searchWithSearxng(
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
