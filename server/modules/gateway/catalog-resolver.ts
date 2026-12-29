/**
 * @file 聚合多源模型目录缓存并解析模型能力与有效上下文窗口。
 * @implementation 合并 Shunt、Magpie、多 ProviderEndpoint 实时发现与 models.dev 元数据缓存，按配置指纹维护能力记忆与动态上下文窗口解析。
 * @updated 2026-12-29T01:13:00-08:00
 */
import {
  defaultModelCapabilities,
  parseProviderModelRef,
  resolveEffectiveContextWindow,
  type AppConfig,
  type GatewayModelCatalog,
  type ModelCapabilities,
  type ResolvedModelPricing,
  type ResolvedContextWindow,
} from '#shared/types.js';
import {
  discoverProviderModels,
  magpieModel,
  magpieModels,
  type ModelsDevCatalog,
} from '#server/modules/providers/index.js';
import { gatewayCatalogCacheKey, gatewayModels } from './models.js';

export { gatewayCatalogCacheKey };

export interface GatewayCatalogResolverDeps {
  getSavedConfig: () => AppConfig;
  effectiveConfig: () => AppConfig;
  magpie?: string;
  catalogCacheTtlMs: number;
  modelsDev: ModelsDevCatalog;
}

type TargetConfigOverride = Pick<
  AppConfig,
  'gateway' | 'managedGateway' | 'magpieEnabled' | 'model'
>;
type CatalogEntry = GatewayModelCatalog['models'][number];

const SKIPPED_DISCOVERY = {
  status: 'skipped' as const,
  reason: 'not-applicable' as const,
  modelCount: 0,
};

function resolveProviderRef(config: AppConfig, modelId: string) {
  const enabled = (config.providers ?? []).filter((entry) => entry.enabled);
  const providerRef = parseProviderModelRef(modelId, new Set(enabled.map((entry) => entry.id)));
  const provider = providerRef ? enabled.find((e) => e.id === providerRef.providerId) : undefined;
  return { providerRef, provider, upstreamModelId: providerRef?.upstreamModelId ?? modelId };
}

const isUsableStatus = (status: string | undefined): boolean =>
  status === 'ready' || status === 'partial';

export function createGatewayCatalogResolver({
  getSavedConfig,
  effectiveConfig,
  magpie,
  catalogCacheTtlMs,
  modelsDev,
}: GatewayCatalogResolverDeps) {
  let magpieDiscovery = new AbortController();
  let catalogCache: { key: string; at: number; catalog: GatewayModelCatalog } | undefined;
  const knownCapabilities = new Map<string, Map<string, ModelCapabilities>>();

  const rememberCapabilities = (
    key: string,
    entries: readonly CatalogEntry[],
    replace: boolean,
  ) => {
    const byModel =
      (!replace ? knownCapabilities.get(key) : undefined) ?? new Map<string, ModelCapabilities>();
    knownCapabilities.set(key, byModel);
    for (const entry of entries) if (entry.capabilities) byModel.set(entry.id, entry.capabilities);
  };

  const freshCatalogFor = (key: string) =>
    catalogCache && catalogCache.key === key && Date.now() - catalogCache.at < catalogCacheTtlMs
      ? catalogCache.catalog
      : undefined;

  const hydrateEntrySync = (entry: CatalogEntry, baseUrl?: string): CatalogEntry => {
    const needsContext = entry.capabilities?.contextWindow === undefined;
    const needsPricing = entry.capabilities?.pricing === undefined;
    if (!needsContext && !needsPricing) return entry;
    const hydrated = modelsDev.lookupSync({ modelId: entry.id, baseUrl });
    if (!hydrated) return entry;
    return {
      ...entry,
      capabilities: {
        ...hydrated,
        ...entry.capabilities,
        ...(needsContext && hydrated.contextWindow !== undefined
          ? { contextWindow: hydrated.contextWindow, contextWindowSource: 'models-dev' as const }
          : {}),
        ...(needsPricing && hydrated.pricing !== undefined ? { pricing: hydrated.pricing } : {}),
      },
    };
  };

  async function models(refresh: boolean): Promise<GatewayModelCatalog> {
    const config = effectiveConfig();
    const signal = magpieDiscovery.signal;
    const configuredProviders = config.providers ?? [];
    const emptyCatalog: GatewayModelCatalog = {
      defaultModel: config.model,
      routesAvailable: false,
      models: [],
      discovery: { routes: SKIPPED_DISCOVERY, codex: SKIPPED_DISCOVERY },
    };
    const [catalog, additional, providerCatalog] = await Promise.all([
      config.shuntEnabled !== false ? gatewayModels(config, undefined, { refresh }) : emptyCatalog,
      magpie && config.magpieEnabled === true ? magpieModels(magpie, signal) : undefined,
      configuredProviders.length > 0
        ? discoverProviderModels(configuredProviders, undefined, modelsDev)
        : undefined,
      modelsDev.warm(),
    ]);
    const configuredIds = new Set(configuredProviders.map((provider) => provider.id));
    catalog.models = catalog.models
      .filter(
        ({ id }) =>
          magpieModel(id) === undefined && parseProviderModelRef(id, configuredIds) === undefined,
      )
      .map((entry) => hydrateEntrySync(entry, config.gateway));
    if (additional && !signal.aborted && getSavedConfig().magpieEnabled === true) {
      catalog.models.push(...additional.models.map((entry) => hydrateEntrySync(entry, magpie)));
      catalog.discovery.magpie = additional.discovery;
    }
    if (providerCatalog && configuredProviders.length > 0) {
      catalog.models.push(...providerCatalog.models);
      catalog.discovery.providers = providerCatalog.discovery;
    }
    const deduped = new Map<string, CatalogEntry>();
    for (const entry of catalog.models) {
      const prev = deduped.get(entry.id);
      if (!prev || (prev.source === undefined && entry.source !== undefined))
        deduped.set(entry.id, entry);
    }
    catalog.models = [...deduped.values()];
    const key = gatewayCatalogCacheKey(config);
    const routesUsable = isUsableStatus(catalog.discovery.routes.status);
    const magpieUsable = Boolean(additional) && isUsableStatus(additional?.discovery.status);
    const providersUsable = Object.values(providerCatalog?.discovery ?? {}).some((x) =>
      isUsableStatus(x.status),
    );
    if (routesUsable) {
      rememberCapabilities(
        key,
        catalog.models.filter(
          ({ id, source }) => magpieModel(id) === undefined && source !== 'provider',
        ),
        catalog.discovery.routes.status === 'ready' && !additional && !providerCatalog,
      );
    }
    if (additional && magpieUsable) rememberCapabilities(key, additional.models, false);
    if (providerCatalog && providersUsable)
      rememberCapabilities(key, providerCatalog.models, false);
    if (routesUsable || magpieUsable || providersUsable) {
      catalogCache = { key, at: Date.now(), catalog };
    }
    return catalog;
  }

  async function hydrateCapabilitiesContext(
    modelId: string,
    capabilities: ModelCapabilities,
    config: AppConfig,
  ): Promise<ModelCapabilities> {
    const { provider, upstreamModelId } = resolveProviderRef(config, modelId);
    const suffixWindow = defaultModelCapabilities(upstreamModelId).contextWindow;
    if (suffixWindow !== undefined) {
      return { ...capabilities, contextWindow: suffixWindow, contextWindowSource: 'suffix' };
    }
    const configuredWindow = provider?.modelContextWindows?.[upstreamModelId];
    if (configuredWindow !== undefined) {
      return { ...capabilities, contextWindow: configuredWindow, contextWindowSource: 'config' };
    }
    if (capabilities.contextWindow !== undefined) return capabilities;
    const fromModelsDev = await modelsDev.lookup({
      modelId: upstreamModelId,
      providerId: provider?.id,
      baseUrl: provider?.baseUrl ?? (magpieModel(modelId) !== undefined ? magpie : config.gateway),
      protocol: provider?.protocol,
    });
    if (!fromModelsDev) return capabilities;
    return {
      ...fromModelsDev,
      ...capabilities,
      ...(fromModelsDev.contextWindow !== undefined
        ? { contextWindow: fromModelsDev.contextWindow, contextWindowSource: 'models-dev' as const }
        : {}),
    };
  }

  const fallbackCapabilities = (
    key: string,
    modelId: string,
    fallbackId: string,
    config: AppConfig,
  ) =>
    hydrateCapabilitiesContext(
      modelId,
      knownCapabilities.get(key)?.get(modelId) ?? defaultModelCapabilities(fallbackId),
      config,
    );

  const hydrateDiscoveredMatch = (
    key: string,
    modelId: string,
    fallbackId: string,
    entries: readonly CatalogEntry[],
    ready: boolean,
    config: AppConfig,
  ) => {
    const caps =
      entries.find((item) => item.id === modelId)?.capabilities ??
      (ready ? defaultModelCapabilities(fallbackId) : undefined);
    return caps
      ? hydrateCapabilitiesContext(modelId, caps, config)
      : fallbackCapabilities(key, modelId, fallbackId, config);
  };

  async function resolveModelCapabilities(
    modelId: string,
    targetConfig?: TargetConfigOverride,
  ): Promise<ModelCapabilities> {
    const base = effectiveConfig();
    const config: AppConfig = targetConfig ? { ...base, ...targetConfig } : base;
    const key = gatewayCatalogCacheKey(config);
    const cached = freshCatalogFor(key);
    const cachedEntry = cached?.models.find((item) => item.id === modelId);
    if (cachedEntry?.capabilities) {
      return hydrateCapabilitiesContext(modelId, cachedEntry.capabilities, config);
    }
    const { providerRef, provider, upstreamModelId } = resolveProviderRef(config, modelId);
    try {
      if (providerRef) {
        const discovered = provider
          ? await discoverProviderModels([provider], undefined, modelsDev)
          : undefined;
        const status = provider ? discovered?.discovery[provider.id]?.status : undefined;
        if (discovered && isUsableStatus(status)) {
          rememberCapabilities(key, discovered.models, false);
          return hydrateDiscoveredMatch(
            key,
            modelId,
            upstreamModelId,
            discovered.models,
            status === 'ready',
            config,
          );
        }
        return fallbackCapabilities(key, modelId, upstreamModelId, config);
      }
      if (magpieModel(modelId) !== undefined) {
        const additional =
          magpie && config.magpieEnabled === true
            ? await magpieModels(magpie, magpieDiscovery.signal)
            : undefined;
        if (additional && isUsableStatus(additional.discovery.status)) {
          rememberCapabilities(key, additional.models, false);
          return hydrateDiscoveredMatch(
            key,
            modelId,
            modelId,
            additional.models,
            additional.discovery.status === 'ready',
            config,
          );
        }
        return fallbackCapabilities(key, modelId, modelId, config);
      }
      if (!cached) {
        const fresh = await gatewayModels(config, undefined, { refresh: false });
        const routesReady = fresh.discovery.routes.status === 'ready';
        if (isUsableStatus(fresh.discovery.routes.status)) {
          rememberCapabilities(key, fresh.models, routesReady);
          if (key === gatewayCatalogCacheKey(base))
            catalogCache = { key, at: Date.now(), catalog: fresh };
          return hydrateDiscoveredMatch(key, modelId, modelId, fresh.models, routesReady, config);
        }
      }
    } catch {
      /* Fall back to sticky route capabilities or model defaults below. */
    }
    return fallbackCapabilities(key, modelId, modelId, config);
  }

  async function resolveContextWindow(
    modelId: string,
    targetConfig?: TargetConfigOverride,
  ): Promise<ResolvedContextWindow> {
    const base = effectiveConfig();
    const config: AppConfig = targetConfig ? { ...base, ...targetConfig } : base;
    const { provider, upstreamModelId } = resolveProviderRef(config, modelId);
    const configuredContextWindow = provider?.modelContextWindows?.[upstreamModelId];

    // Explicit model suffix or user per-model config override resolves without network I/O.
    const immediate = resolveEffectiveContextWindow({
      modelId: upstreamModelId,
      configuredContextWindow,
    });
    if (immediate.source === 'suffix' || immediate.source === 'config') return immediate;

    const key = gatewayCatalogCacheKey(config);
    let capabilities =
      freshCatalogFor(key)?.models.find((item) => item.id === modelId)?.capabilities ??
      knownCapabilities.get(key)?.get(modelId);

    // Query live discovery on cache miss only for dynamic ProviderEndpoints.
    if (capabilities?.contextWindow === undefined) {
      capabilities =
        provider && provider.discovery !== 'static'
          ? await resolveModelCapabilities(modelId, targetConfig)
          : await hydrateCapabilitiesContext(
              modelId,
              capabilities ?? defaultModelCapabilities(upstreamModelId),
              config,
            );
    }

    const fromOverride =
      capabilities.contextWindowSource === 'suffix' ||
      capabilities.contextWindowSource === 'config';
    return resolveEffectiveContextWindow({
      modelId: upstreamModelId,
      configuredContextWindow,
      discoveredContextWindow: fromOverride ? undefined : capabilities.contextWindow,
      discoveredSource:
        capabilities.contextWindowSource === 'models-dev' ? 'models-dev' : 'provider',
    });
  }

  function resolveModelPricing(
    modelId: string,
    targetConfig?: TargetConfigOverride,
  ): ResolvedModelPricing | undefined {
    const base = effectiveConfig();
    const config: AppConfig = targetConfig ? { ...base, ...targetConfig } : base;
    const direct = resolveProviderRef(config, modelId);
    const provider = direct.provider ?? resolveProviderRef(config, config.model).provider;
    const configured =
      provider?.modelPricingOverrides?.[direct.upstreamModelId] ??
      provider?.modelPricingOverrides?.[modelId];
    if (configured) return { pricing: configured, basis: 'config' };
    const key = gatewayCatalogCacheKey(config);
    const cachedPricing =
      freshCatalogFor(key)?.models.find((item) => item.id === modelId)?.capabilities?.pricing ??
      knownCapabilities.get(key)?.get(modelId)?.pricing;
    if (cachedPricing) return { pricing: cachedPricing, basis: 'models-dev' };
    const catalogPricing = modelsDev.lookupSync({
      modelId: direct.upstreamModelId,
      providerId: provider?.id,
      baseUrl:
        provider?.baseUrl ??
        (magpie && magpieModel(modelId) !== undefined ? magpie : config.gateway),
      protocol: provider?.protocol,
    })?.pricing;
    return catalogPricing ? { pricing: catalogPricing, basis: 'models-dev' } : undefined;
  }

  return {
    models,
    hydrateCapabilitiesContext,
    resolveModelCapabilities,
    resolveContextWindow,
    resolveModelPricing,
    invalidate() {
      catalogCache = undefined;
      knownCapabilities.clear();
    },
    abortMagpieDiscovery() {
      magpieDiscovery.abort();
      magpieDiscovery = new AbortController();
    },
  };
}
