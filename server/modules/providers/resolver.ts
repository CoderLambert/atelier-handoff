/**
 * @file 统一解析模型调用目标、端点地址、认证令牌与能力画像。
 * @implementation 收口 Shunt/Magpie/外部网关的路由与令牌选择，避免业务模块散落网关前缀判断，为后续接入 LiteLLM 等多 Provider 留出边界。
 * @updated 2026-11-30T08:42:00-06:00
 */
import { resolveModelProfile, type AppConfig, type ModelProfile } from '../../../shared/types.js';
import { magpieModel } from '../../magpie-models.js';

export type ProviderAuthScheme = 'bearer' | 'x-api-key';
export type ProviderProtocol = 'anthropic-messages';
export type ProviderKind = 'shunt' | 'magpie' | 'external';

export interface ResolvedModelTarget {
  readonly rawModelId: string;
  readonly upstreamModelId: string;
  readonly providerKind: ProviderKind;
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

export function resolveMessagesEndpoint(baseUrl: string): URL | undefined {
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
    endpoint.pathname = `${endpoint.pathname.replace(/\/$/u, '').replace(/\/v1$/u, '')}/v1/messages`;
    return endpoint;
  } catch {
    return undefined;
  }
}

export function resolveModelTarget(
  config: Pick<AppConfig, 'gateway' | 'managedGateway' | 'model'>,
  options: ResolveModelTargetOptions = {},
): ResolvedModelTarget {
  const rawModelId = options.model ?? config.model;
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
