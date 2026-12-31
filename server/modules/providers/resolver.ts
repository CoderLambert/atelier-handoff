/**
 * @file 统一解析模型调用目标、端点地址、认证令牌与能力画像。
 * @implementation 支持多 ProviderEndpoint（含 LiteLLM、Google Gemini、OpenAI、DeepSeek 等直连厂商）、Magpie 与托管 Shunt 身份校验及统一路由解析，透传端点级延迟加载配置并消除全仓散落的网关前缀分流。
 * @updated 2026-12-31T15:35:00+08:00
 */
import {
  gatewayModelSchema,
  isSafeProviderEndpointUrl,
  parseProviderModelRef,
  resolveModelProfile,
  type AppConfig,
  type ModelProfile,
  type ProviderAuthScheme,
  type ProviderEndpoint,
  type ProviderProtocol,
} from '#shared/types.js';
import { magpieModel } from './magpie-models.js';
import { getStoredProviderSecret } from './secret-store.js';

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
  readonly fastModel?: string;
  readonly subagentModel?: string;
  readonly deferredToolLoading?: boolean;
}

export interface ResolveModelTargetOptions {
  model?: string;
  magpieOrigin?: string;
  profileOverrides?: Partial<ModelProfile>;
}

export type EffectiveModelRoute =
  | {
      ok: true;
      config: AppConfig;
      target: ResolvedModelTarget;
    }
  | {
      ok: false;
      code: 'MAGPIE_DISABLED' | 'MAGPIE_UNAVAILABLE' | 'PROVIDER_DISABLED' | 'PROVIDER_UNAVAILABLE';
      message: string;
      status: number;
    };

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

export function isVerifiedManagedShuntGateway(
  gateway: string,
  managedGateway: boolean | undefined,
  token: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return (
    managedGateway === true &&
    Boolean(gateway) &&
    gateway === env.ATELIER_MANAGED_GATEWAY &&
    /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/u.test(gateway) &&
    Boolean(token) &&
    token === env.ATELIER_MANAGED_GATEWAY_TOKEN
  );
}

export function resolveProviderToken(
  endpoint: Pick<ProviderEndpoint, 'authScheme' | 'apiKeyEnv'> & { id?: string },
): string {
  if (endpoint.authScheme === 'none') return '';
  if (endpoint.id) {
    const stored = getStoredProviderSecret(endpoint.id);
    if (stored) return stored;
  }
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
  const trimmed = endpoint.pathname.replace(/\/+$/u, '');
  if (trimmed.endsWith('/chat/completions')) {
    endpoint.pathname = trimmed;
  } else if (/\/v\d+(?:alpha|beta)?$/iu.test(trimmed)) {
    endpoint.pathname = `${trimmed}/chat/completions`;
  } else {
    endpoint.pathname = `${trimmed}/v1/chat/completions`;
  }
  return endpoint;
}

export function resolveDiscoveryEndpoint(
  baseUrl: string,
  mode: 'openai-models' | 'google-models' | 'shunt-routes',
): URL | undefined {
  const endpoint = parseCleanBaseUrl(baseUrl, true);
  if (!endpoint) return undefined;
  const trimmed = endpoint.pathname.replace(/\/+$/u, '');
  if (mode === 'shunt-routes') {
    endpoint.pathname = `${trimmed}/routes`;
  } else if (mode === 'google-models') {
    if (/\/v1(?:beta|alpha)?$/u.test(trimmed)) {
      endpoint.pathname = `${trimmed}/models`;
    } else {
      endpoint.pathname = `${trimmed}/v1beta/models`;
    }
  } else if (/\/v\d+(?:alpha|beta)?$/iu.test(trimmed)) {
    endpoint.pathname = `${trimmed}/models`;
  } else {
    endpoint.pathname = `${trimmed}/v1/models`;
  }
  return endpoint;
}

/**
 * Maps an already-selected route to its transport details. Callers that accept user model
 * selection must resolve availability first via `resolveEffectiveModelRoute`; this function
 * deliberately never falls back to the primary gateway for a provider-prefixed model ID.
 */
export function resolveModelTarget(
  config: Pick<AppConfig, 'gateway' | 'managedGateway' | 'model' | 'providers'>,
  options: ResolveModelTargetOptions = {},
): ResolvedModelTarget {
  const rawModelId = options.model ?? config.model;
  const providers = config.providers ?? [];
  if (providers.length > 0) {
    const byId = new Map(providers.map((provider) => [provider.id, provider]));
    const ref = parseProviderModelRef(rawModelId, new Set(byId.keys()));
    const provider = ref ? byId.get(ref.providerId) : undefined;
    if (ref && provider) {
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
        ...(provider.fastModel ? { fastModel: provider.fastModel } : {}),
        ...(provider.subagentModel ? { subagentModel: provider.subagentModel } : {}),
        ...(provider.deferredToolLoading !== undefined
          ? { deferredToolLoading: provider.deferredToolLoading }
          : {}),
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

/**
 * Resolves a model selection against the live AppConfig (custom providers, Magpie, or primary
 * gateway), returning either the normalized effective AppConfig + ResolvedModelTarget or a
 * structured availability error.
 */
export function resolveEffectiveModelRoute(
  defaults: AppConfig,
  options: {
    model?: string;
    effort?: AppConfig['effort'];
    magpieOrigin?: string;
    profileOverrides?: Partial<ModelProfile>;
  } = {},
): EffectiveModelRoute {
  const model = options.model ?? defaults.model;
  const effort = options.effort !== undefined ? options.effort : defaults.effort;
  const providers = defaults.providers ?? [];
  if (providers.length > 0) {
    const byId = new Map(providers.map((provider) => [provider.id, provider]));
    const ref = parseProviderModelRef(model, new Set(byId.keys()));
    const provider = ref ? byId.get(ref.providerId) : undefined;
    if (ref && provider) {
      if (!provider.enabled) {
        return {
          ok: false,
          code: 'PROVIDER_DISABLED',
          message: `模型提供方「${provider.name}」已关闭。请在模型与网关设置中开启，或改选其他模型。`,
          status: 409,
        };
      }
      if (!gatewayModelSchema.shape.id.safeParse(ref.upstreamModelId).success) {
        return {
          ok: false,
          code: 'PROVIDER_UNAVAILABLE',
          message: `模型提供方「${provider.name}」的模型 ID 无效。`,
          status: 400,
        };
      }
      const config: AppConfig = {
        ...defaults,
        model,
        effort,
        gateway: provider.baseUrl,
        managedGateway: false,
      };
      return {
        ok: true,
        config,
        target: resolveModelTarget(config, { profileOverrides: options.profileOverrides }),
      };
    }
  }

  const nativeMagpie = magpieModel(model);
  if (nativeMagpie !== undefined) {
    if (defaults.magpieEnabled !== true) {
      return {
        ok: false,
        code: 'MAGPIE_DISABLED',
        message: 'Magpie 接入已关闭。请在模型与网关设置中开启，或改选 Shunt 模型。',
        status: 409,
      };
    }
    if (!options.magpieOrigin || !gatewayModelSchema.shape.id.safeParse(nativeMagpie).success) {
      return {
        ok: false,
        code: 'MAGPIE_UNAVAILABLE',
        message: 'Magpie 网关未配置或模型 ID 无效。',
        status: 400,
      };
    }
    const config: AppConfig = {
      ...defaults,
      model,
      effort,
      gateway: options.magpieOrigin,
      managedGateway: false,
    };
    return {
      ok: true,
      config,
      target: resolveModelTarget(config, {
        magpieOrigin: options.magpieOrigin,
        profileOverrides: options.profileOverrides,
      }),
    };
  }

  const config: AppConfig = { ...defaults, model, effort };
  return {
    ok: true,
    config,
    target: resolveModelTarget(config, { profileOverrides: options.profileOverrides }),
  };
}
