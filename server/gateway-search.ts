/**
 * @file 请求当前网关或已配置提供方的托管网页搜索，并验证结果网址。
 * @implementation 支持 Google Gemini 原生 googleSearch、OpenAI Responses 原生 webSearch 与 Anthropic web_search_20250305；当主模型不支持内置搜索时自动借道已启用的托管搜索提供方，严格校验返回来源的真实域名。
 * @updated 2026-12-01T03:45:00-06:00
 */
import { APICallError, generateText } from 'ai';
import { z } from 'zod';
import {
  AppError,
  resolveModelProfile,
  type AppConfig,
  type ProviderEndpoint,
} from '../shared/types.js';
import {
  createGoogleProvider,
  createOpenAiProvider,
  redactTokenAndSecrets,
} from './modules/providers/ai-sdk-transports.js';
import { defaultLlmClient, LlmError } from './modules/providers/llm-client.js';
import {
  resolveGatewayToken,
  resolveModelTarget,
  resolveProviderToken,
  type ResolvedModelTarget,
} from './modules/providers/resolver.js';

export const gatewayToken = resolveGatewayToken;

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
    ),
};

export interface GatewaySearchSource {
  url: string;
  title: string;
  excerpt?: string;
}

export interface GatewaySearchResult {
  query: string;
  domain: string;
  sources: GatewaySearchSource[];
  message?: string;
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

const NO_HOSTED_SEARCH_VENDORS = new Set(['deepseek', 'zhipu']);
const NO_HOSTED_SEARCH_HOSTS = new Set(['api.deepseek.com', 'open.bigmodel.cn']);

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

export function supportsDirectHostedSearch(target: ResolvedModelTarget): boolean {
  if (target.protocol === 'google-gemini' || target.protocol === 'openai-responses') {
    return true;
  }
  if (target.protocol === 'openai-chat') {
    return false;
  }
  // anthropic-messages: Shunt / Magpie / external gateways support hosted web_search_20250305;
  // direct DeepSeek and Zhipu Anthropic-compatible APIs do not provide hosted web search.
  if (target.providerKind !== 'provider') {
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
  if (provider.protocol === 'google-gemini') return 'gemini-2.5-flash';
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

export function resolveSearchTarget(config: AppConfig): ResolvedModelTarget | undefined {
  const primary = resolveModelTarget(config);
  if (supportsDirectHostedSearch(primary)) {
    return primary;
  }

  const providers = (config.providers ?? []).filter(
    (provider) => provider.enabled && provider.id !== primary.providerId,
  );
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

  // Fallback to legacy Shunt / external Anthropic gateway if configured and distinct from primary.
  if (config.gateway && config.gateway !== primary.baseUrl) {
    const legacyTarget: ResolvedModelTarget = {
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
    return legacyTarget;
  }

  return undefined;
}

function addVerifiedSource(
  sources: Map<string, GatewaySearchSource>,
  domain: string,
  rawUrl: string | undefined,
  rawTitle?: string | null,
  rawExcerpt?: string | null,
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
    (host !== domain && !host.endsWith(`.${domain}`))
  ) {
    return;
  }
  const existing = sources.get(url.href);
  const title = rawTitle?.trim() || existing?.title || host;
  const excerpt = rawExcerpt?.trim() ? rawExcerpt.trim().slice(0, 800) : existing?.excerpt;
  sources.set(url.href, {
    url: url.href,
    title,
    ...(excerpt ? { excerpt } : {}),
  });
}

async function searchWithGoogleGemini(
  target: ResolvedModelTarget,
  query: string,
  domain: string,
  signal: AbortSignal,
): Promise<GatewaySearchResult> {
  const google = createGoogleProvider(target);
  let result;
  try {
    result = await generateText({
      model: google(target.upstreamModelId),
      tools: {
        google_search: google.tools.googleSearch({}),
      },
      prompt: `在 site:${domain} 域名范围内联网搜索以下内容，并引用来自 ${domain} 的原始网页来源。不要使用其他网站。\n用户查询：${query}`,
      maxOutputTokens: 1200,
      abortSignal: signal,
    });
  } catch (error) {
    signal.throwIfAborted();
    if (APICallError.isInstance(error)) {
      const detail = redactTokenAndSecrets(error.message, target.token).slice(0, 400);
      throw new AppError(
        'GATEWAY_SEARCH_UNAVAILABLE',
        `Google Gemini 网页搜索失败（HTTP ${error.statusCode ?? 'unknown'}）${detail ? `：${detail}` : ''}。`,
        502,
      );
    }
    throw new AppError('GATEWAY_SEARCH_UNAVAILABLE', 'Google Gemini 网页搜索失败。', 502);
  }

  signal.throwIfAborted();
  const sources = new Map<string, GatewaySearchSource>();
  for (const source of result.sources ?? []) {
    if (source.sourceType === 'url') {
      addVerifiedSource(sources, domain, source.url, source.title);
    }
  }
  const googleMeta = result.providerMetadata?.google;
  if (isRecord(googleMeta) && isRecord(googleMeta.groundingMetadata)) {
    const chunks = googleMeta.groundingMetadata.groundingChunks;
    if (Array.isArray(chunks)) {
      for (const chunk of chunks) {
        if (isRecord(chunk) && isRecord(chunk.web) && typeof chunk.web.uri === 'string') {
          addVerifiedSource(
            sources,
            domain,
            chunk.web.uri,
            typeof chunk.web.title === 'string' ? chunk.web.title : undefined,
          );
        }
      }
    }
  }

  return {
    query,
    domain,
    sources: [...sources.values()].slice(0, 12),
    ...(sources.size ? {} : { message: `已执行搜索，未返回可以核对的 ${domain} 域名来源。` }),
  };
}

async function searchWithOpenAIResponses(
  target: ResolvedModelTarget,
  query: string,
  domain: string,
  signal: AbortSignal,
): Promise<GatewaySearchResult> {
  const openai = createOpenAiProvider(target);
  let result;
  try {
    result = await generateText({
      model: openai.responses(target.upstreamModelId),
      tools: {
        web_search: openai.tools.webSearch({}),
      },
      prompt: `在 site:${domain} 域名范围内联网搜索以下内容，并引用来自 ${domain} 的原始网页来源。不要使用其他网站。\n用户查询：${query}`,
      maxOutputTokens: 1200,
      abortSignal: signal,
    });
  } catch (error) {
    signal.throwIfAborted();
    if (APICallError.isInstance(error)) {
      const detail = redactTokenAndSecrets(error.message, target.token).slice(0, 400);
      throw new AppError(
        'GATEWAY_SEARCH_UNAVAILABLE',
        `OpenAI 网页搜索失败（HTTP ${error.statusCode ?? 'unknown'}）${detail ? `：${detail}` : ''}。`,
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
    domain,
    sources: [...sources.values()].slice(0, 12),
    ...(sources.size ? {} : { message: `已执行搜索，未返回可以核对的 ${domain} 域名来源。` }),
  };
}

async function searchWithAnthropic(
  target: ResolvedModelTarget,
  query: string,
  domain: string,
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
          content: `在 ${domain} 域名范围内联网搜索。返回几条可核对的结果，每一条都必须带托管搜索给出的原始引用网址。不要使用其他网站。用户查询：${query}`,
        },
      ],
      tools: [
        { type: 'web_search_20250305', name: 'web_search', max_uses: 1, allowed_domains: [domain] },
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

  const sources = new Map<string, GatewaySearchSource>();
  for (const block of parsed.data) {
    if (block.type === 'web_search_tool_result' && !Array.isArray(block.content)) {
      throw new AppError('GATEWAY_SEARCH_FAILED', '当前模型网关未能完成网页搜索。', 502);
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
  return {
    query,
    domain,
    sources: [...sources.values()].slice(0, 12),
    ...(sources.size ? {} : { message: `已执行搜索，网关未返回可以核对的 ${domain} 域名来源。` }),
  };
}

export async function searchGateway(
  config: AppConfig,
  input: z.infer<z.ZodObject<typeof gatewaySearchArgs>>,
  signal: AbortSignal,
): Promise<GatewaySearchResult> {
  const { query, domain } = z.object(gatewaySearchArgs).parse(input);
  const searchTarget = resolveSearchTarget(config);
  if (!searchTarget) {
    throw new AppError(
      'GATEWAY_SEARCH_UNAVAILABLE',
      '当前模型提供方不支持内置网页搜索，且未配置可用的联网搜索提供方（如 Google Gemini、OpenAI 或 Anthropic）。',
      502,
    );
  }
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(45_000)]);
  if (searchTarget.protocol === 'google-gemini') {
    return searchWithGoogleGemini(searchTarget, query, domain, requestSignal);
  }
  if (searchTarget.protocol === 'openai-responses') {
    return searchWithOpenAIResponses(searchTarget, query, domain, requestSignal);
  }
  return searchWithAnthropic(searchTarget, query, domain, requestSignal);
}
