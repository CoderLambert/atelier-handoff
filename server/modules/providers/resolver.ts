/**
 * @file 统一解析模型调用目标、端点地址、认证令牌与能力画像。
 * @implementation 支持多 ProviderEndpoint（含 LiteLLM、直连厂商）、Magpie 与 Shunt 路由解析，并提供标准化的 Messages、Chat Completions 与模型发现端点拼接。
 * @updated 2026-12-01T00:16:00-06:00
 */
import {
  isSafeProviderEndpointUrl,
  parseProviderModelRef,
  resolveModelProfile,
  type AppConfig,
  type ModelProfile,
  type ProviderAuthScheme,
  type ProviderEndpoint,
  type ProviderProtocol,
} from '../../../shared/types.js';
import { magpieModel } from '../../magpie-models.js';

export type { ProviderAuthScheme, ProviderProtocol };
export type ProviderKind = 'shunt' | 'magpie' | 'provider' | 'external';

export interface ResolvedModelTarget {
  readonly rawModelId: string;
  readonly upstreamModelId: string;
  readonly providerKind: ProviderKind;
  readonly providerId?: string;
  readonly protocol: ProviderProtocol;
  readonly baseUrl: string;
  readonly authScheme: ProviderAuthScheme;
  readonly token: string;
  readonly managedGateway: boolean;
  readonly profile: ModelProfile;
}

export interface ResolveModelTargetOptions {
  model?: string;
  magpieOrigin?: string;
  profileOverrides?: Partial<ModelProfile>;
}

export function resolveGatewayToken(
  config: Pick<AppConfig, 'gateway' | 'managedGateway' | 'model'>,
): string {
  if (magpieModel(config.model) !== undefined) {
    return process.env.ATELIER_MAGPIE_TOKEN || 'local-placeholder';
  }
  return (
    (config.managedGateway && config.gateway === process.env.ATELIER_MANAGED_GATEWAY
      ? process.env.ATELIER_MANAGED_GATEWAY_TOKEN
      : process.env.ATELIER_GATEWAY_TOKEN) || 'local-placeholder'
  );
}

export function resolveProviderToken(
  endpoint: Pick<ProviderEndpoint, 'authScheme' | 'apiKeyEnv'>,
): string {
  if (endpoint.authScheme === 'none') return '';
  if (!endpoint.apiKeyEnv) return '';
  return process.env[endpoint.apiKeyEnv]?.trim() ?? '';
}

function parseCleanBaseUrl(baseUrl: string, requireSafePolicy = false): URL | undefined {
  if (requireSafePolicy && !isSafeProviderEndpointUrl(baseUrl)) return undefined;
  try {
    const endpoint = new URL(baseUrl);
    if (
      !['http:', 'https:'].includes(endpoint.protocol) ||
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      endpoint.hash
    ) {
      return undefined;
    }
    return endpoint;
  } catch {
    return undefined;
  }
}

export function resolveMessagesEndpoint(baseUrl: string): URL | undefined {
  const endpoint = parseCleanBaseUrl(baseUrl);
  if (!endpoint) return undefined;
  endpoint.pathname = `${endpoint.pathname.replace(/\/$/u, '').replace(/\/v1$/u, '')}/v1/messages`;
  return endpoint;
}

export function resolveChatCompletionsEndpoint(baseUrl: string): URL | undefined {
  const endpoint = parseCleanBaseUrl(baseUrl);
  if (!endpoint) return undefined;
  const trimmed = endpoint.pathname.replace(/\/$/u, '');
  if (trimmed.endsWith('/chat/completions')) {
    endpoint.pathname = trimmed;
  } else {
    endpoint.pathname = `${trimmed.replace(/\/v1$/u, '')}/v1/chat/completions`;
  }
  return endpoint;
}

export function resolveDiscoveryEndpoint(
  baseUrl: string,
  mode: 'openai-models' | 'shunt-routes',
): URL | undefined {
  const endpoint = parseCleanBaseUrl(baseUrl, true);
  if (!endpoint) return undefined;
  const trimmed = endpoint.pathname.replace(/\/$/u, '');
  if (mode === 'shunt-routes') {
    endpoint.pathname = `${trimmed}/routes`;
  } else {
    endpoint.pathname = `${trimmed.replace(/\/v1$/u, '')}/v1/models`;
  }
  return endpoint;
}

export function resolveModelTarget(
  config: Pick<AppConfig, 'gateway' | 'managedGateway' | 'model' | 'providers'>,
  options: ResolveModelTargetOptions = {},
): ResolvedModelTarget {
  const rawModelId = options.model ?? config.model;
  const enabledProviders = (config.providers ?? []).filter((provider) => provider.enabled);
  if (enabledProviders.length > 0) {
    const byId = new Map(enabledProviders.map((provider) => [provider.id, provider]));
    const ref = parseProviderModelRef(rawModelId, new Set(byId.keys()));
    if (ref) {
      const provider = byId.get(ref.providerId)!;
      return {
        rawModelId,
        upstreamModelId: ref.upstreamModelId,
        providerKind: 'provider',
        providerId: provider.id,
        protocol: provider.protocol,
        baseUrl: provider.baseUrl,
        authScheme: provider.authScheme,
        token: resolveProviderToken(provider),
        managedGateway: false,
        profile: resolveModelProfile(ref.upstreamModelId, options.profileOverrides),
      };
    }
  }

  const nativeMagpie = magpieModel(rawModelId);
  const usingMagpie = nativeMagpie !== undefined;
  const upstreamModelId = nativeMagpie ?? rawModelId;
  const baseUrl = usingMagpie && options.magpieOrigin ? options.magpieOrigin : config.gateway;
  const managedGateway = usingMagpie ? false : Boolean(config.managedGateway);
  const effectiveConfig = { ...config, model: rawModelId, gateway: baseUrl, managedGateway };
  return {
    rawModelId,
    upstreamModelId,
    providerKind: usingMagpie ? 'magpie' : managedGateway ? 'shunt' : 'external',
    protocol: 'anthropic-messages',
    baseUrl,
    authScheme: 'bearer',
    token: resolveGatewayToken(effectiveConfig),
    managedGateway,
    profile: resolveModelProfile(upstreamModelId, options.profileOverrides),
  };
}
