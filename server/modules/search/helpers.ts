/**
 * @file 联网搜索无状态纯函数：域名校验、权威度排序、结果合并、Gemini 思考配置与 JSON 后端请求封装。
 * @implementation 剥离与状态/缓存无关的 URL 校验、域名白黑名单策略、Gemini Flash 模型择优规则、托管搜索提示词构造与受限体积 JSON 拉取。
 * @updated 2026-12-04T14:35:00+08:00
 */
import { AppError } from '#shared/types.js';
import { redactTokenAndSecrets } from '#server/modules/providers/index.js';
import {
  parseUpstreamErrorBody,
  readBoundedResponseBytes,
} from '#server/modules/providers/index.js';
import {
  GOOGLE_GROUNDING_REDIRECT_HOST,
  GOOGLE_GROUNDING_REDIRECT_PREFIX,
  HOSTED_SEARCH_ENDPOINTS,
  MAX_SEARCH_RESPONSE_BYTES,
  TIME_RANGE_ZH,
  type GatewaySearchResult,
  type GatewaySearchSource,
  type GatewaySearchTimeRange,
  type GatewaySearchTopic,
  type RankSearchSourcesOptions,
} from './types.js';

export function currentLocalDateString(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isHostedAnthropicSearchEndpoint(rawUrl: string): boolean {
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

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function hostnameOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function addVerifiedSource(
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

export function emptySearchMessage(
  backendLabel: string | undefined,
  domain: string | undefined,
): string {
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

export function applyDomainPolicy(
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

export async function fetchJsonBackend(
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

export function buildHostedSearchPrompt(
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

export function mergeSupplementedResults(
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
