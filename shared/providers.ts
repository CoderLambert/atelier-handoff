/**
 * @file 定义多 ProviderEndpoint 与独立联网搜索配置契约、协议枚举及端点安全校验。
 * @implementation 支持 Anthropic Messages、OpenAI Chat/Responses 与 Google Gemini 协议、多鉴权方式、模型发现模式及独立搜索配置（SearXNG/Tavily/Brave/自动/模型托管），确保外网端点强制 HTTPS 且不含内嵌凭据。
 * @updated 2026-12-01T06:12:00-06:00
 */
import { z } from 'zod';

export const providerProtocols = [
  'anthropic-messages',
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
});

export type WebSearchConfig = z.infer<typeof webSearchConfigSchema>;

export const providerEndpointIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9_-]*$/u)
  .refine((id) => id !== 'magpie', 'Provider ID "magpie" is reserved.');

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
