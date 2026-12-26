/**
 * @file 模型托管搜索目标解析、跨提供商借用与模型冷却/发现缓存。
 * @implementation 维护托管搜索失败模型冷却表、Gemini 思考参数降级记忆与动态 Flash 模型发现缓存；提供托管搜索能力判定、候选列表生成与目标解析。
 * @updated 2026-12-04T14:45:00+08:00
 */
import {
  AppError,
  resolveModelProfile,
  type AppConfig,
  type ProviderEndpoint,
} from '#shared/types.js';
import { discoverSingleProvider } from '#server/modules/providers/index.js';
import {
  resolveGatewayToken,
  resolveModelTarget,
  resolveProviderToken,
  type ResolvedModelTarget,
} from '#server/modules/providers/index.js';
import {
  pickFastestGeminiSearchModel,
  pickLatestGeminiFlashModel,
  supportsMinimalOrOffThinking,
} from './gemini-models.js';
import { hostnameOf, isHostedAnthropicSearchEndpoint } from './sources.js';
import {
  DISCOVERED_FLASH_TTL_MS,
  FAILED_MODEL_COOLDOWN_MS,
  NO_HOSTED_SEARCH_HOSTS,
  NO_HOSTED_SEARCH_VENDORS,
  type HostedSearchProviderEntry,
} from './types.js';

const failedSearchModels = new Map<string, number>();
const thinkingConfigUnsupportedModels = new Set<string>();
const discoveredGeminiFlashCache = new Map<
  string,
  { expiresAt: number; latestFlash: string | null; fastestSearch: string | null }
>();

export function clearHostedSearchCaches(): void {
  failedSearchModels.clear();
  thinkingConfigUnsupportedModels.clear();
  discoveredGeminiFlashCache.clear();
}

export function isThinkingConfigUnsupported(baseUrl: string, modelId: string): boolean {
  return thinkingConfigUnsupportedModels.has(`${baseUrl}|${modelId}`);
}

export function markThinkingConfigUnsupported(baseUrl: string, modelId: string): void {
  thinkingConfigUnsupportedModels.add(`${baseUrl}|${modelId}`);
}

export function isModelOnCooldown(baseUrl: string, modelId: string): boolean {
  const key = `${baseUrl}|${modelId}`;
  const expiresAt = failedSearchModels.get(key);
  if (expiresAt === undefined) return false;
  if (expiresAt <= Date.now()) {
    failedSearchModels.delete(key);
    return false;
  }
  return true;
}

export function markModelFailed(baseUrl: string, modelId: string): void {
  failedSearchModels.set(`${baseUrl}|${modelId}`, Date.now() + FAILED_MODEL_COOLDOWN_MS);
}

export function supportsDirectHostedSearch(target: ResolvedModelTarget): boolean {
  if (target.protocol === 'google-gemini' || target.protocol === 'openai-responses') {
    return true;
  }
  if (target.protocol === 'openai-chat') {
    return false;
  }
  if (target.providerKind !== 'provider') {
    return true;
  }
  if (isHostedAnthropicSearchEndpoint(target.baseUrl)) {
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
  if (provider.protocol === 'google-gemini') return 'gemini-flash-latest';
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

/**
 * Lists the enabled providers that can actually serve model-hosted web search with the current
 * credentials. Capability rules (vendor/host blocklists, plan endpoint allowlist) stay server-side;
 * the settings UI renders this list instead of duplicating that knowledge.
 */
export function listHostedSearchProviders(config: AppConfig): HostedSearchProviderEntry[] {
  return (config.providers ?? [])
    .filter(
      (provider) =>
        provider.enabled &&
        providerHasUsableAuth(provider) &&
        supportsDirectHostedSearch(providerToSearchTarget(provider)),
    )
    .map((provider) => ({
      id: provider.id,
      name: provider.name,
      protocol: provider.protocol,
    }));
}

export function applyHostedModelOverride(
  target: ResolvedModelTarget,
  overrideModel: string | undefined,
): ResolvedModelTarget {
  const modelId = overrideModel?.trim();
  if (!modelId) return target;
  return {
    ...target,
    rawModelId: `${target.providerId ?? 'gateway'}:${modelId}`,
    upstreamModelId: modelId,
    profile: resolveModelProfile(modelId),
  };
}

export function resolveSearchTarget(config: AppConfig): ResolvedModelTarget | undefined {
  // Explicit user choice wins over every implicit borrowing rule and never silently falls back.
  const explicitHostedId = config.webSearch?.hostedProviderId?.trim();
  if (explicitHostedId) {
    const provider = (config.providers ?? []).find((entry) => entry.id === explicitHostedId);
    if (!provider || !provider.enabled || !providerHasUsableAuth(provider)) {
      throw new AppError(
        'GATEWAY_SEARCH_UNAVAILABLE',
        `托管搜索提供商「${explicitHostedId}」不可用：请确认该 Provider 已启用且密钥有效。`,
        502,
      );
    }
    const target = providerToSearchTarget(provider);
    if (!supportsDirectHostedSearch(target)) {
      throw new AppError(
        'GATEWAY_SEARCH_UNAVAILABLE',
        `模型提供方「${provider.name}」不支持模型托管网页搜索，请改选其他提供商或使用独立搜索后端。`,
        502,
      );
    }
    return applyHostedModelOverride(target, config.webSearch?.model);
  }

  const primary = resolveModelTarget(config);
  const providers = (config.providers ?? []).filter(
    (provider) => provider.enabled && provider.id !== primary.providerId,
  );

  // When a non-Anthropic model (e.g. Gemini/OpenAI via LiteLLM) is routed over anthropic-messages,
  // prefer a configured direct google-gemini / openai-responses provider so native search is used.
  const isProxiedNonAnthropic =
    primary.protocol === 'anthropic-messages' &&
    !primary.managedGateway &&
    primary.profile.vendor !== 'anthropic' &&
    !isHostedAnthropicSearchEndpoint(primary.baseUrl);
  if (isProxiedNonAnthropic) {
    for (const protocol of ['google-gemini', 'openai-responses'] as const) {
      for (const provider of providers) {
        if (provider.protocol !== protocol || !providerHasUsableAuth(provider)) continue;
        return providerToSearchTarget(provider);
      }
    }
  }

  if (supportsDirectHostedSearch(primary)) {
    return primary;
  }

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

  if (config.gateway && config.gateway !== primary.baseUrl) {
    return {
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
  }

  return undefined;
}

async function discoverGeminiSearchModels(
  config: AppConfig,
  target: ResolvedModelTarget,
  signal: AbortSignal,
): Promise<{ latestFlash?: string; fastestSearch?: string }> {
  const cacheKey = `${target.baseUrl}|${target.providerId ?? ''}`;
  const cached = discoveredGeminiFlashCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      latestFlash: cached.latestFlash ?? undefined,
      fastestSearch: cached.fastestSearch ?? undefined,
    };
  }
  const provider = (config.providers ?? []).find((p) => p.id === target.providerId);
  if (!provider || provider.discovery !== 'google-models') {
    return {};
  }
  try {
    const discoverySignal = AbortSignal.any([signal, AbortSignal.timeout(2500)]);
    const discovered = await discoverSingleProvider(provider, discoverySignal);
    const ids = discovered.models.map((m) => m.id);
    const latestFlash = pickLatestGeminiFlashModel(ids);
    const fastestSearch = pickFastestGeminiSearchModel(ids);
    discoveredGeminiFlashCache.set(cacheKey, {
      expiresAt: Date.now() + DISCOVERED_FLASH_TTL_MS,
      latestFlash: latestFlash ?? null,
      fastestSearch: fastestSearch ?? null,
    });
    return { latestFlash, fastestSearch };
  } catch {
    return {};
  }
}

export async function resolveGeminiSearchCandidates(
  config: AppConfig,
  target: ResolvedModelTarget,
  signal: AbortSignal,
): Promise<string[]> {
  const rawCandidates: string[] = [];
  const add = (id: string | undefined) => {
    const trimmed = id?.trim();
    if (trimmed && !rawCandidates.includes(trimmed)) {
      rawCandidates.push(trimmed);
    }
  };

  // Layer 1: Explicit user override in AppConfig.webSearch.model
  add(config.webSearch?.model);

  // Layer 2: Prefer minimal/zero-thinking Flash models discovered from the account's /v1beta/models
  const primary = target.upstreamModelId;
  const primaryIsFlash = /flash/iu.test(primary) && !/(?:image|audio|tts)/iu.test(primary);
  if (primaryIsFlash && supportsMinimalOrOffThinking(primary)) {
    add(primary);
  } else if (primaryIsFlash) {
    // Models like gemini-3.8-flash require thinkingLevel 'low'; prefer an available minimal/off Flash model first.
    const discovered = await discoverGeminiSearchModels(config, target, signal);
    add(discovered.fastestSearch);
    add(primary);
  } else {
    if (/-pro(?=$|[-.])/iu.test(primary)) {
      add(primary.replace(/-pro(?=$|[-.])/iu, '-flash'));
    }
    const discovered = await discoverGeminiSearchModels(config, target, signal);
    add(discovered.fastestSearch);
    add(discovered.latestFlash);
    add('gemini-flash-latest');
    add(primary);
  }

  // Layer 3: Filter cooled-down dead models, always keeping at least the final fallback
  const active = rawCandidates.filter((id) => !isModelOnCooldown(target.baseUrl, id));
  return active.length > 0 ? active : [primary];
}

export function resolveOpenAiSearchCandidates(
  config: AppConfig,
  target: ResolvedModelTarget,
): string[] {
  const rawCandidates: string[] = [];
  const add = (id: string | undefined) => {
    const trimmed = id?.trim();
    if (trimmed && !rawCandidates.includes(trimmed)) rawCandidates.push(trimmed);
  };
  add(config.webSearch?.model);
  const primary = target.upstreamModelId;
  if (!/(?:mini|nano)/iu.test(primary) && /^(?:gpt-5|gpt-4\.1|o3|o4)/iu.test(primary)) {
    add('gpt-4.1-mini');
  }
  add(primary);
  const active = rawCandidates.filter((id) => !isModelOnCooldown(target.baseUrl, id));
  return active.length > 0 ? active : [primary];
}
