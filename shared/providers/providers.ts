/**
 * @file 定义多 ProviderEndpoint 与独立联网搜索配置契约、协议枚举及端点安全校验。
 * @implementation 支持 Anthropic Messages、DeepSeek、OpenAI Chat/Responses 与 Google Gemini 协议、多鉴权方式、模型发现模式、端点级 MCP 延迟加载覆盖及独立搜索配置（SearXNG/Tavily/Brave/自动/模型托管，含显式托管搜索提供商选择），确保外网端点强制 HTTPS 且不含内嵌凭据。
 * @updated 2026-12-31T15:35:00+08:00
 */
import { z } from 'zod';
import { modelPricingSchema } from './pricing.js';

export const providerProtocols = [
  'anthropic-messages',
  'deepseek',
  'openai-chat',
  'openai-responses',
  'google-gemini',
] as const;
export type ProviderProtocol = (typeof providerProtocols)[number];

export const providerAuthSchemes = ['bearer', 'x-api-key', 'none'] as const;
export type ProviderAuthScheme = (typeof providerAuthSchemes)[number];

export const providerDiscoveryModes = [
  'openai-models',
  'google-models',
  'shunt-routes',
  'static',
] as const;
export type ProviderDiscoveryMode = (typeof providerDiscoveryModes)[number];

export const webSearchProviders = ['auto', 'searxng', 'tavily', 'brave', 'model'] as const;
export type WebSearchProvider = (typeof webSearchProviders)[number];

export const webSearchSecretProviders = ['tavily', 'brave'] as const;
export type WebSearchSecretProvider = (typeof webSearchSecretProviders)[number];

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

export function isLoopbackHostname(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase());
}

export function isSafeProviderEndpointUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.username || url.password || url.search || url.hash) return false;
    if (isLoopbackHostname(url.hostname)) {
      return url.protocol === 'http:' || url.protocol === 'https:';
    }
    return url.protocol === 'https:';
  } catch {
    return false;
  }
}

export const webSearchDomainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value) => value.replace(/^\*\./u, '').replace(/\.$/u, ''))
  .refine(
    (value) =>
      value.length >= 3 &&
      value.length <= 253 &&
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/u.test(
        value,
      ),
    'Domain entries must be valid hostnames such as docs.python.org or reuters.com.',
  );

export const webSearchDomainListSchema = z
  .array(webSearchDomainSchema)
  .max(50)
  .transform((items) => [...new Set(items)]);

export function parseWebSearchDomainInput(raw: string): string[] {
  return raw
    .split(/[,，;；\s]+/u)
    .map((item) => item.trim())
    .filter(Boolean);
}

export const providerEndpointIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9_-]*$/u)
  .refine((id) => id !== 'magpie', 'Provider ID "magpie" is reserved.');

export const webSearchConfigSchema = z.object({
  provider: z.enum(webSearchProviders).default('auto'),
  searxngUrl: z
    .string()
    .trim()
    .url()
    .max(2048)
    .refine(
      isSafeProviderEndpointUrl,
      'Remote SearXNG endpoints must use HTTPS without embedded credentials or query strings.',
    )
    .optional(),
  model: z.string().trim().min(1).max(200).regex(/^\S+$/u).optional(),
  hostedProviderId: providerEndpointIdSchema.optional(),
  preferredDomains: webSearchDomainListSchema.optional(),
  blockedDomains: webSearchDomainListSchema.optional(),
});

export type WebSearchConfig = z.infer<typeof webSearchConfigSchema>;

export const webSearchTestResultSchema = z.object({
  ok: z.boolean(),
  backend: z.string().optional(),
  model: z.string().optional(),
  latencyMs: z.number(),
  sourceCount: z.number(),
  message: z.string().optional(),
});
export type WebSearchTestResult = z.infer<typeof webSearchTestResultSchema>;

export const providerEndpointSchema = z.object({
  id: providerEndpointIdSchema,
  name: z.string().trim().min(1).max(120),
  enabled: z.boolean().default(true),
  protocol: z.enum(providerProtocols),
  baseUrl: z
    .string()
    .trim()
    .url()
    .max(2048)
    .refine(
      isSafeProviderEndpointUrl,
      'Remote provider endpoints must use HTTPS without embedded credentials or query strings.',
    ),
  authScheme: z.enum(providerAuthSchemes).default('bearer'),
  apiKeyEnv: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[A-Z_][A-Z0-9_]*$/u)
    .optional(),
  discovery: z.enum(providerDiscoveryModes).default('openai-models'),
  models: z.array(z.string().trim().min(1).max(200).regex(/^\S+$/u)).max(200).optional(),
  modelContextWindows: z
    .record(
      z.string().trim().min(1).max(200).regex(/^\S+$/u),
      z.number().int().min(4_000).max(10_000_000),
    )
    .optional(),
  modelPricingOverrides: z
    .record(z.string().trim().min(1).max(200).regex(/^\S+$/u), modelPricingSchema)
    .optional(),
  fastModel: z.string().trim().min(1).max(200).regex(/^\S+$/u).optional(),
  subagentModel: z.string().trim().min(1).max(200).regex(/^\S+$/u).optional(),
  deferredToolLoading: z.boolean().optional(),
});

export type ProviderEndpoint = z.infer<typeof providerEndpointSchema>;

export function parseProviderModelRef(
  modelId: string,
  providerIds: ReadonlySet<string>,
): { providerId: string; upstreamModelId: string } | undefined {
  const separator = modelId.indexOf(':');
  if (separator <= 0) return undefined;
  const providerId = modelId.slice(0, separator);
  const upstreamModelId = modelId.slice(separator + 1);
  if (!upstreamModelId || !providerIds.has(providerId)) return undefined;
  return { providerId, upstreamModelId };
}

export const voiceSttProtocols = ['auto', 'google-gemini', 'openai-whisper'] as const;
export type VoiceSttProtocol = (typeof voiceSttProtocols)[number];

export const voiceSttConfigSchema = z.object({
  protocol: z.enum(voiceSttProtocols).default('auto'),
  providerId: providerEndpointIdSchema.optional(),
  baseUrl: z
    .string()
    .trim()
    .url()
    .max(2048)
    .refine(
      isSafeProviderEndpointUrl,
      'Remote STT endpoints must use HTTPS without embedded credentials or query strings.',
    )
    .optional(),
  model: z.string().trim().min(1).max(200).regex(/^\S+$/u).optional(),
  language: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .regex(/^[a-zA-Z0-9_-]+$/u)
    .optional(),
});

export type VoiceSttConfig = z.infer<typeof voiceSttConfigSchema>;

export const voiceSttTestResultSchema = z.object({
  ok: z.boolean(),
  protocol: z.string().optional(),
  model: z.string().optional(),
  latencyMs: z.number(),
  message: z.string().optional(),
});
export type VoiceSttTestResult = z.infer<typeof voiceSttTestResultSchema>;

/**
 * Structural wire schemas for stored/returned provider, search, and voice STT configs.
 * Avoids enforcing form-submission URL/hostname/regex rules when reading persisted server configs.
 */
export const webSearchConfigWireSchema: z.ZodType<WebSearchConfig> = z.looseObject({
  provider: z.enum(webSearchProviders).default('auto'),
  searxngUrl: z.string().optional(),
  model: z.string().optional(),
  hostedProviderId: z.string().optional(),
  preferredDomains: z.array(z.string()).optional(),
  blockedDomains: z.array(z.string()).optional(),
});

export const providerEndpointWireSchema: z.ZodType<ProviderEndpoint> = z.looseObject({
  id: z.string(),
  name: z.string(),
  enabled: z.boolean().default(true),
  protocol: z.enum(providerProtocols),
  baseUrl: z.string(),
  authScheme: z.enum(providerAuthSchemes).default('bearer'),
  apiKeyEnv: z.string().optional(),
  discovery: z.enum(providerDiscoveryModes).default('openai-models'),
  models: z.array(z.string()).optional(),
  modelContextWindows: z.record(z.string(), z.number()).optional(),
  modelPricingOverrides: z.record(z.string(), modelPricingSchema).optional(),
  fastModel: z.string().optional(),
  subagentModel: z.string().optional(),
  deferredToolLoading: z.boolean().optional(),
});

export const voiceSttConfigWireSchema: z.ZodType<VoiceSttConfig> = z.looseObject({
  protocol: z.enum(voiceSttProtocols).default('auto'),
  providerId: z.string().optional(),
  baseUrl: z.string().optional(),
  model: z.string().optional(),
  language: z.string().optional(),
});
