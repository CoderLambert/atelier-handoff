/**
 * @file 联网搜索来源校验、权威度排序、域名策略过滤与结果合并纯函数。
 * @implementation 提供日期格式化、URL/域名校验、权威度分层排序、域名白黑名单过滤及补充来源去重合并。
 * @updated 2026-12-26T10:10:00-06:00
 */
import {
  GOOGLE_GROUNDING_REDIRECT_HOST,
  GOOGLE_GROUNDING_REDIRECT_PREFIX,
  HOSTED_SEARCH_ENDPOINTS,
  type GatewaySearchResult,
  type GatewaySearchSource,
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
