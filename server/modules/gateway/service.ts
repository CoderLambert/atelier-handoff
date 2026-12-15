/**
 * @file 管理工作台的有效网关配置、连接探测、模型目录与动态上下文窗口解析。
 * @implementation 合并持久配置与宿主托管地址，接入厂商实时发现与 models.dev 目录缓存，跟踪 Magpie 发现取消状态并随运行时释放登录进程。
 * @updated 2026-12-15T23:25:00+08:00
 */
import {
  AppError,
  defaultModelCapabilities,
  parseProviderModelRef,
  providerEndpointIdSchema,
  providerEndpointSchema,
  resolveEffectiveContextWindow,
  voiceSttConfigSchema,
  voiceTtsConfigSchema,
  webSearchConfigSchema,
  type AppConfig,
  type ResolvedContextWindow,
  type VoiceSttConfig,
  type VoiceSttTestResult,
  type VoiceTtsConfig,
  type VoiceTtsDesignResult,
  type VoiceTtsDiscoveryResult,
  type VoiceTtsPresetActionResult,
  type VoiceTtsPresetAudioResult,
  type VoiceTtsTestResult,
  type WebSearchConfig,
  type WebSearchSecretProvider,
  type GatewayModelCatalog,
  type ModelCapabilities,
} from '#shared/types.js';
import type { WebSearchTestResult } from '#shared/providers/providers.js';
import { commandsAvailable } from '#server/infra/tools/commands.js';
import { gatewayModels } from './models.js';
import {
  clearGatewaySearchCaches,
  gatewayToken,
  listHostedSearchProviders,
  searchGateway,
} from './search.js';
import {
  createModelsDevCatalog,
  discoverProviderModels,
  magpieModel,
  magpieModels,
  magpieOrigin,
  type ModelsDevCatalog,
} from '#server/modules/providers/index.js';
import { ManagedGatewayLogin } from './managed-login.js';
import {
  VOICE_STT_SECRET_KEY,
  VOICE_TTS_SECRET_KEY,
  WEB_SEARCH_SECRET_KEYS,
  type ProviderSecretStore,
} from '#server/modules/providers/index.js';
import {
  deleteVoiceTtsPreset,
  designVoiceTts,
  discoverVoiceTtsCapabilities,
  getVoiceTtsPresetAudio,
  isVoiceSttCompatibleProvider,
  isVoiceTtsCompatibleProvider,
  listVoiceSttProviders,
  listVoiceTtsProviders,
  saveVoiceTtsPreset,
  sttProtocolForProvider,
  testVoiceSttConnection,
  testVoiceTtsConnection,
} from '#server/modules/voice/index.js';

interface GatewaySettings {
  config(): AppConfig;
  setConfig(config: AppConfig): void;
}

export type GatewayConfigPatch = Partial<
  Pick<
    AppConfig,
    | 'gateway'
    | 'managedGateway'
    | 'shuntEnabled'
    | 'magpieEnabled'
    | 'providers'
    | 'webSearch'
    | 'voiceStt'
    | 'voiceTts'
    | 'model'
    | 'limitExecution'
    | 'maxTurns'
    | 'timeoutMs'
  >
> & {
  providerSecrets?: Record<string, string | null>;
  webSearchSecrets?: Partial<Record<WebSearchSecretProvider, string | null>>;
  voiceSttSecret?: string | null;
  voiceTtsSecret?: string | null;
};

export function createGatewayService({
  settings,
  nativeExecution,
  magpie: magpieAddress,
  catalogCacheTtlMs = 30_000,
  providerSecrets,
  modelsDev = createModelsDevCatalog(),
  onRouteConfigChanged,
}: {
  settings: GatewaySettings;
  nativeExecution: boolean;
  magpie?: string;
  catalogCacheTtlMs?: number;
  providerSecrets?: ProviderSecretStore;
  modelsDev?: ModelsDevCatalog;
  onRouteConfigChanged?: (config: AppConfig, magpie?: string) => void;
}) {
  const gatewayLogin = new ManagedGatewayLogin();
  const managedOrigin = process.env.ATELIER_MANAGED_GATEWAY;
  const managedRouteId = process.env.ATELIER_MANAGED_GATEWAY_ROUTE_ID?.trim() || undefined;
  const magpie = magpieOrigin(magpieAddress);
  let magpieDiscovery = new AbortController();
  let catalogCache: { key: string; at: number; catalog: GatewayModelCatalog } | undefined;
  const knownCapabilities = new Map<string, Map<string, ModelCapabilities>>();
  const cacheKey = (config: AppConfig) =>
    JSON.stringify([
      config.gateway,
      Boolean(config.managedGateway),
      config.managedGatewayRouteId ?? '',
      config.shuntEnabled !== false,
      config.magpieEnabled === true,
      config.providers ?? [],
    ]);
  function rememberCapabilities(
    key: string,
    entries: readonly GatewayModelCatalog['models'][number][],
    replaceAll: boolean,
  ) {
    let byModel = knownCapabilities.get(key);
    if (!byModel || replaceAll) {
      byModel = new Map();
      knownCapabilities.set(key, byModel);
    }
    for (const entry of entries) {
      if (entry.capabilities) byModel.set(entry.id, entry.capabilities);
    }
  }

  function requireMagpieEnabled(): void {
    if (settings.config().magpieEnabled !== true)
      throw new AppError(
        'MAGPIE_DISABLED',
        'Magpie 接入已关闭。请在模型与网关设置中开启，或改选 Shunt 模型。',
        409,
      );
  }

  function effectiveConfig(): AppConfig {
    const saved = settings.config();
    const useManaged =
      managedOrigin &&
      (saved.managedGateway ??
        /^http:\/\/(?:127\.0\.0\.1|localhost):3001\/?$/u.test(saved.gateway));
    return useManaged
      ? {
          ...saved,
          gateway: managedOrigin,
          managedGateway: true,
          ...(managedRouteId ? { managedGatewayRouteId: managedRouteId } : {}),
        }
      : {
          ...saved,
          managedGateway: managedOrigin ? false : undefined,
          managedGatewayRouteId: undefined,
        };
  }

  async function connection(config: AppConfig, usingMagpie = false) {
    try {
      const endpoint = config.gateway.replace(/\/$/, '') + (usingMagpie ? '/v1/models' : '/health');
      const response = await fetch(endpoint, {
        signal: AbortSignal.timeout(3000),
        redirect: 'error',
        ...(usingMagpie ? { headers: { Authorization: `Bearer ${gatewayToken(config)}` } } : {}),
      });
      if (!response.ok) throw new Error();
      return { available: true, message: '本机网关可访问；模型认证以实际执行结果为准。' };
    } catch {
      return { available: false, message: '无法连接本机网关，请启动 Shunt 或检查设置。' };
    }
  }

  async function configInfo() {
    const config = effectiveConfig();
    const [status, gateway] = await Promise.all([connection(config), gatewayLogin.status()]);
    return {
      config,
      capabilities: { commands: commandsAvailable(), nativeExecution },
      connection: status,
      providerSecrets: providerSecrets?.statusMap((config.providers ?? []).map((p) => p.id)) ?? {},
      webSearchSecrets: providerSecrets?.webSearchStatusMap() ?? { tavily: false, brave: false },
      voiceSttSecret: providerSecrets?.hasVoiceSttSecret() ?? false,
      voiceSttProviders: listVoiceSttProviders(config),
      voiceTtsSecret: providerSecrets?.hasVoiceTtsSecret() ?? false,
      voiceTtsProviders: listVoiceTtsProviders(config),
      hostedSearchProviders: listHostedSearchProviders(config),
      ...(gateway
        ? { managedGateway: { ...gateway, externalGateway: settings.config().gateway } }
        : {}),
    };
  }

  function update(patch: GatewayConfigPatch): void {
    const {
      providerSecrets: secretUpdates,
      webSearchSecrets: webSearchSecretUpdates,
      voiceSttSecret: voiceSttSecretUpdate,
      voiceTtsSecret: voiceTtsSecretUpdate,
      ...changes
    } = patch;
    if (secretUpdates !== undefined) {
      for (const id of Object.keys(secretUpdates)) {
        if (!providerEndpointIdSchema.safeParse(id).success) {
          throw new AppError('INVALID_PROVIDERS', `Provider 编号无效：${id}。`);
        }
      }
    }
    if (changes.managedGateway && !managedOrigin)
      throw new AppError('MANAGED_GATEWAY_UNAVAILABLE', '内置 Shunt 当前不可用。', 409);
    if (changes.magpieEnabled && !magpie)
      throw new AppError(
        'MAGPIE_UNAVAILABLE',
        'Magpie 网关地址未配置，请检查工作台启动配置。',
        409,
      );
    if (changes.managedGateway && changes.gateway === managedOrigin) delete changes.gateway;
    if (changes.voiceStt !== undefined) {
      const parsed = voiceSttConfigSchema.safeParse(changes.voiceStt);
      if (!parsed.success) {
        throw new AppError('INVALID_VOICE_STT', '语音识别配置无效，请检查地址与模型格式。');
      }
      if (parsed.data.providerId) {
        const nextProviders = changes.providers ?? effectiveConfig().providers ?? [];
        const linked = nextProviders.find(
          (entry) => entry.id === parsed.data.providerId && entry.enabled !== false,
        );
        if (!linked || !isVoiceSttCompatibleProvider(linked)) {
          throw new AppError(
            'INVALID_VOICE_STT',
            `语音识别提供方「${parsed.data.providerId}」不存在、已停用或不支持语音识别协议。`,
          );
        }
        if (
          parsed.data.protocol !== 'auto' &&
          parsed.data.protocol !== sttProtocolForProvider(linked)
        ) {
          throw new AppError(
            'INVALID_VOICE_STT',
            `语音识别协议与提供方「${linked.name}」支持的协议不一致。`,
          );
        }
      }
      changes.voiceStt = {
        protocol: parsed.data.protocol,
        ...(parsed.data.providerId ? { providerId: parsed.data.providerId } : {}),
        ...(parsed.data.baseUrl ? { baseUrl: parsed.data.baseUrl.replace(/\/+$/u, '') } : {}),
        ...(parsed.data.model ? { model: parsed.data.model } : {}),
        ...(parsed.data.language ? { language: parsed.data.language } : {}),
      };
    }
    if (changes.voiceTts !== undefined) {
      const parsed = voiceTtsConfigSchema.safeParse(changes.voiceTts);
      if (!parsed.success) {
        throw new AppError('INVALID_VOICE_TTS', '语音播报配置无效，请检查地址、语速与模型格式。');
      }
      if (parsed.data.providerId) {
        const nextProviders = changes.providers ?? effectiveConfig().providers ?? [];
        const linked = nextProviders.find(
          (entry) => entry.id === parsed.data.providerId && entry.enabled !== false,
        );
        if (!linked || !isVoiceTtsCompatibleProvider(linked, parsed.data.engine)) {
          throw new AppError(
            'INVALID_VOICE_TTS',
            `语音播报提供方「${parsed.data.providerId}」不存在、已停用或与当前引擎不兼容。`,
          );
        }
      }
      changes.voiceTts = {
        engine: parsed.data.engine,
        gatewayMode: parsed.data.gatewayMode,
        ...(parsed.data.providerId ? { providerId: parsed.data.providerId } : {}),
        ...(parsed.data.baseUrl ? { baseUrl: parsed.data.baseUrl.replace(/\/+$/u, '') } : {}),
        ...(parsed.data.model ? { model: parsed.data.model } : {}),
        ...(parsed.data.voice ? { voice: parsed.data.voice } : {}),
        speed: parsed.data.speed,
        ...(parsed.data.stylePrompt ? { stylePrompt: parsed.data.stylePrompt } : {}),
        ...(parsed.data.language ? { language: parsed.data.language } : {}),
        autoPlay: parsed.data.autoPlay,
        autoPlayMaxChars: parsed.data.autoPlayMaxChars,
        codeBlockMode: parsed.data.codeBlockMode,
        stripLinks: parsed.data.stripLinks,
      };
    }
    if (changes.webSearch !== undefined) {
      const parsed = webSearchConfigSchema.safeParse(changes.webSearch);
      if (!parsed.success) {
        throw new AppError('INVALID_WEB_SEARCH', '联网搜索配置无效，请检查 SearXNG 地址格式。');
      }
      if (parsed.data.hostedProviderId) {
        const nextProviders = changes.providers ?? effectiveConfig().providers ?? [];
        const match = nextProviders.find(
          (entry) => entry.id === parsed.data.hostedProviderId && entry.enabled,
        );
        if (!match) {
          throw new AppError(
            'INVALID_WEB_SEARCH',
            `托管搜索提供商「${parsed.data.hostedProviderId}」不存在或已停用。`,
          );
        }
      }
      changes.webSearch = {
        provider: parsed.data.provider,
        ...(parsed.data.searxngUrl
          ? { searxngUrl: parsed.data.searxngUrl.replace(/\/+$/u, '') }
          : {}),
        ...(parsed.data.model ? { model: parsed.data.model } : {}),
        ...(parsed.data.hostedProviderId ? { hostedProviderId: parsed.data.hostedProviderId } : {}),
        ...(parsed.data.preferredDomains?.length
          ? { preferredDomains: parsed.data.preferredDomains }
          : {}),
        ...(parsed.data.blockedDomains?.length
          ? { blockedDomains: parsed.data.blockedDomains }
          : {}),
      };
    }
    if (changes.providers !== undefined) {
      const seenIds = new Set<string>();
      const normalized = [];
      for (const entry of changes.providers) {
        const parsed = providerEndpointSchema.safeParse(entry);
        if (!parsed.success) {
          throw new AppError('INVALID_PROVIDERS', 'Provider 端点配置无效，请检查地址和字段格式。');
        }
        if (seenIds.has(parsed.data.id)) {
          throw new AppError('INVALID_PROVIDERS', `Provider 编号重复：${parsed.data.id}。`);
        }
        seenIds.add(parsed.data.id);
        normalized.push(parsed.data);
      }
      changes.providers = normalized;
    }
    if (changes.gateway) {
      const gateway = new URL(changes.gateway);
      if (
        !['http:', 'https:'].includes(gateway.protocol) ||
        !['127.0.0.1', 'localhost'].includes(gateway.hostname) ||
        gateway.username ||
        gateway.password ||
        gateway.search ||
        gateway.hash
      )
        throw new AppError('INVALID_GATEWAY', '首版只连接不含凭据的本机 Shunt 地址。');
      changes.gateway = changes.gateway.replace(/\/$/, '');
    }
    const previousKey = cacheKey(effectiveConfig());
    const setsLimits = changes.maxTurns !== undefined || changes.timeoutMs !== undefined;
    const nextConfig = {
      ...settings.config(),
      ...(setsLimits ? { limitExecution: true } : {}),
      ...changes,
    };
    const normalizedWebSearchSecrets: Record<string, string | null> | undefined =
      webSearchSecretUpdates !== undefined
        ? Object.fromEntries(
            Object.entries(webSearchSecretUpdates)
              .filter(
                (entry): entry is [WebSearchSecretProvider, string | null] =>
                  entry[1] !== undefined && entry[0] in WEB_SEARCH_SECRET_KEYS,
              )
              .map(([key, value]) => [WEB_SEARCH_SECRET_KEYS[key], value]),
          )
        : undefined;
    const previousSecrets =
      providerSecrets &&
      (secretUpdates !== undefined ||
        normalizedWebSearchSecrets !== undefined ||
        voiceSttSecretUpdate !== undefined ||
        voiceTtsSecretUpdate !== undefined ||
        changes.providers !== undefined)
        ? providerSecrets.snapshot()
        : undefined;
    let secretsChanged = false;
    try {
      if (secretUpdates !== undefined && providerSecrets) {
        secretsChanged = providerSecrets.applyUpdates(secretUpdates) || secretsChanged;
      }
      if (
        normalizedWebSearchSecrets !== undefined &&
        Object.keys(normalizedWebSearchSecrets).length > 0 &&
        providerSecrets
      ) {
        secretsChanged = providerSecrets.applyUpdates(normalizedWebSearchSecrets) || secretsChanged;
      }
      if (voiceSttSecretUpdate !== undefined && providerSecrets) {
        secretsChanged =
          providerSecrets.applyUpdates({ [VOICE_STT_SECRET_KEY]: voiceSttSecretUpdate }) ||
          secretsChanged;
      }
      if (voiceTtsSecretUpdate !== undefined && providerSecrets) {
        secretsChanged =
          providerSecrets.applyUpdates({ [VOICE_TTS_SECRET_KEY]: voiceTtsSecretUpdate }) ||
          secretsChanged;
      }
      if (changes.providers !== undefined && providerSecrets) {
        secretsChanged =
          providerSecrets.prune(new Set(changes.providers.map((entry) => entry.id))) ||
          secretsChanged;
      }
      settings.setConfig(nextConfig);
    } catch (error) {
      if (previousSecrets && providerSecrets) {
        try {
          providerSecrets.restore(previousSecrets);
        } catch {
          // Keep the original persistence failure; a rollback failure is reported by the store.
        }
      }
      throw error;
    }
    const current = effectiveConfig();
    const nextKey = cacheKey(current);
    if (nextKey !== previousKey || secretsChanged || changes.webSearch !== undefined) {
      clearGatewaySearchCaches();
    }
    if (nextKey !== previousKey || secretsChanged) {
      if (nextKey !== previousKey) onRouteConfigChanged?.(current, magpie);
      catalogCache = undefined;
      knownCapabilities.clear();
    }
    if (changes.magpieEnabled === false) {
      magpieDiscovery.abort();
      magpieDiscovery = new AbortController();
    }
  }

  async function models(refresh: boolean): Promise<GatewayModelCatalog> {
    const config = effectiveConfig();
    const signal = magpieDiscovery.signal;
    const configuredProviders = config.providers ?? [];
    const skipped = {
      status: 'skipped' as const,
      reason: 'not-applicable' as const,
      modelCount: 0,
    };
    const [catalog, additional, providerCatalog] = await Promise.all([
      config.shuntEnabled !== false
        ? gatewayModels(config, undefined, { refresh })
        : ({
            defaultModel: config.model,
            routesAvailable: false,
            models: [],
            discovery: { routes: skipped, codex: skipped },
          } as GatewayModelCatalog),
      magpie && config.magpieEnabled === true ? magpieModels(magpie, signal) : undefined,
      configuredProviders.length > 0
        ? discoverProviderModels(configuredProviders, undefined, modelsDev)
        : undefined,
      modelsDev.warm(),
    ]);
    const configuredProviderIds = new Set(configuredProviders.map((provider) => provider.id));
    catalog.models = catalog.models.filter(
      ({ id }) =>
        magpieModel(id) === undefined &&
        parseProviderModelRef(id, configuredProviderIds) === undefined,
    );
    const hydrateGatewayEntry = (
      entry: GatewayModelCatalog['models'][number],
      baseUrl?: string,
    ): GatewayModelCatalog['models'][number] => {
      if (entry.capabilities?.contextWindow !== undefined) return entry;
      const hydrated = modelsDev.lookupSync({ modelId: entry.id, baseUrl });
      if (!hydrated) return entry;
      return {
        ...entry,
        capabilities: {
          ...hydrated,
          ...entry.capabilities,
          contextWindow: hydrated.contextWindow,
          contextWindowSource: 'models-dev',
        },
      };
    };
    catalog.models = catalog.models.map((entry) => hydrateGatewayEntry(entry, config.gateway));
    if (additional && !signal.aborted && settings.config().magpieEnabled === true) {
      catalog.models.push(...additional.models.map((entry) => hydrateGatewayEntry(entry, magpie)));
      catalog.discovery.magpie = additional.discovery;
    }
    if (providerCatalog && configuredProviders.length > 0) {
      catalog.models.push(...providerCatalog.models);
      catalog.discovery.providers = providerCatalog.discovery;
    }
    const deduped = new Map<string, GatewayModelCatalog['models'][number]>();
    for (const entry of catalog.models) {
      const existing = deduped.get(entry.id);
      if (!existing || (existing.source === undefined && entry.source !== undefined)) {
        deduped.set(entry.id, entry);
      }
    }
    catalog.models = [...deduped.values()];
    const key = cacheKey(config);
    const routesReady = catalog.discovery.routes.status === 'ready';
    const routesUsable = routesReady || catalog.discovery.routes.status === 'partial';
    const magpieUsable =
      !additional ||
      additional.discovery.status === 'ready' ||
      additional.discovery.status === 'partial';
    const providersUsable =
      Boolean(providerCatalog) &&
      Object.values(providerCatalog?.discovery ?? {}).some(
        (source) => source.status === 'ready' || source.status === 'partial',
      );
    if (routesUsable) {
      const nonMagpie = catalog.models.filter(
        ({ id, source }) => magpieModel(id) === undefined && source !== 'provider',
      );
      rememberCapabilities(key, nonMagpie, routesReady && !additional && !providerCatalog);
    }
    if (additional && magpieUsable) {
      rememberCapabilities(key, additional.models, false);
    }
    if (providerCatalog && providersUsable) {
      rememberCapabilities(key, providerCatalog.models, false);
    }
    if (routesUsable || (additional && magpieUsable) || providersUsable) {
      catalogCache = { key, at: Date.now(), catalog };
    }
    return catalog;
  }

  async function hydrateCapabilitiesContext(
    modelId: string,
    capabilities: ModelCapabilities,
    config: AppConfig,
  ): Promise<ModelCapabilities> {
    const enabledProviders = (config.providers ?? []).filter((entry) => entry.enabled);
    const providerRef = parseProviderModelRef(
      modelId,
      new Set(enabledProviders.map((entry) => entry.id)),
    );
    const provider = providerRef
      ? enabledProviders.find((entry) => entry.id === providerRef.providerId)
      : undefined;
    const upstreamModelId = providerRef?.upstreamModelId ?? modelId;
    const suffixDefaults = defaultModelCapabilities(upstreamModelId);
    if (suffixDefaults.contextWindow !== undefined) {
      return {
        ...capabilities,
        contextWindow: suffixDefaults.contextWindow,
        contextWindowSource: 'suffix',
      };
    }
    const configuredWindow = provider?.modelContextWindows?.[upstreamModelId];
    if (configuredWindow !== undefined) {
      return {
        ...capabilities,
        contextWindow: configuredWindow,
        contextWindowSource: 'config',
      };
    }
    if (capabilities.contextWindow !== undefined) {
      return capabilities;
    }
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
        ? {
            contextWindow: fromModelsDev.contextWindow,
            contextWindowSource: 'models-dev' as const,
          }
        : {}),
    };
  }

  async function resolveModelCapabilities(
    modelId: string,
    targetConfig?: Pick<AppConfig, 'gateway' | 'managedGateway' | 'magpieEnabled' | 'model'>,
  ): Promise<ModelCapabilities> {
    const base = effectiveConfig();
    const config: AppConfig = targetConfig ? { ...base, ...targetConfig } : base;
    const key = cacheKey(config);
    const cached =
      catalogCache && catalogCache.key === key && Date.now() - catalogCache.at < catalogCacheTtlMs
        ? catalogCache.catalog
        : undefined;
    if (cached) {
      const entry = cached.models.find((item) => item.id === modelId);
      if (entry?.capabilities) {
        return hydrateCapabilitiesContext(modelId, entry.capabilities, config);
      }
    }
    const enabledProviders = (config.providers ?? []).filter((entry) => entry.enabled);
    const providerRef = parseProviderModelRef(
      modelId,
      new Set(enabledProviders.map((entry) => entry.id)),
    );
    const isMagpie = magpieModel(modelId) !== undefined;
    try {
      if (providerRef) {
        const provider = enabledProviders.find((entry) => entry.id === providerRef.providerId);
        if (provider) {
          const discovered = await discoverProviderModels([provider], undefined, modelsDev);
          const status = discovered.discovery[provider.id]?.status;
          if (status === 'ready' || status === 'partial') {
            rememberCapabilities(key, discovered.models, false);
            const entry = discovered.models.find((item) => item.id === modelId);
            if (entry?.capabilities) {
              return hydrateCapabilitiesContext(modelId, entry.capabilities, config);
            }
            if (status === 'ready') {
              return hydrateCapabilitiesContext(
                modelId,
                defaultModelCapabilities(providerRef.upstreamModelId),
                config,
              );
            }
          }
        }
        return hydrateCapabilitiesContext(
          modelId,
          knownCapabilities.get(key)?.get(modelId) ??
            defaultModelCapabilities(providerRef.upstreamModelId),
          config,
        );
      }
      if (isMagpie) {
        if (magpie && config.magpieEnabled === true) {
          const additional = await magpieModels(magpie, magpieDiscovery.signal);
          const ready = additional.discovery.status === 'ready';
          const usable = ready || additional.discovery.status === 'partial';
          if (usable) {
            rememberCapabilities(key, additional.models, false);
            const entry = additional.models.find((item) => item.id === modelId);
            if (entry?.capabilities) {
              return hydrateCapabilitiesContext(modelId, entry.capabilities, config);
            }
            if (ready) {
              return hydrateCapabilitiesContext(modelId, defaultModelCapabilities(modelId), config);
            }
            return hydrateCapabilitiesContext(
              modelId,
              knownCapabilities.get(key)?.get(modelId) ?? defaultModelCapabilities(modelId),
              config,
            );
          }
        }
        return hydrateCapabilitiesContext(
          modelId,
          knownCapabilities.get(key)?.get(modelId) ?? defaultModelCapabilities(modelId),
          config,
        );
      }
      if (!cached) {
        const fresh = await gatewayModels(config, undefined, { refresh: false });
        const routesReady = fresh.discovery.routes.status === 'ready';
        const routesUsable = routesReady || fresh.discovery.routes.status === 'partial';
        if (routesUsable) {
          rememberCapabilities(key, fresh.models, routesReady);
          if (key === cacheKey(base)) catalogCache = { key, at: Date.now(), catalog: fresh };
          const entry = fresh.models.find((item) => item.id === modelId);
          if (entry?.capabilities) {
            return hydrateCapabilitiesContext(modelId, entry.capabilities, config);
          }
          if (routesReady) {
            return hydrateCapabilitiesContext(modelId, defaultModelCapabilities(modelId), config);
          }
          return hydrateCapabilitiesContext(
            modelId,
            knownCapabilities.get(key)?.get(modelId) ?? defaultModelCapabilities(modelId),
            config,
          );
        }
      }
    } catch {
      /* Fall back to sticky route capabilities or model defaults below. */
    }
    return hydrateCapabilitiesContext(
      modelId,
      knownCapabilities.get(key)?.get(modelId) ?? defaultModelCapabilities(modelId),
      config,
    );
  }

  async function resolveContextWindow(
    modelId: string,
    targetConfig?: Pick<AppConfig, 'gateway' | 'managedGateway' | 'magpieEnabled' | 'model'>,
  ): Promise<ResolvedContextWindow> {
    const base = effectiveConfig();
    const config: AppConfig = targetConfig ? { ...base, ...targetConfig } : base;
    const enabledProviders = (config.providers ?? []).filter((entry) => entry.enabled);
    const providerRef = parseProviderModelRef(
      modelId,
      new Set(enabledProviders.map((entry) => entry.id)),
    );
    const provider = providerRef
      ? enabledProviders.find((entry) => entry.id === providerRef.providerId)
      : undefined;
    const upstreamModelId = providerRef?.upstreamModelId ?? modelId;
    const configuredContextWindow = provider?.modelContextWindows?.[upstreamModelId];

    // Explicit model suffix or user per-model config override resolves without network I/O.
    const immediate = resolveEffectiveContextWindow({
      modelId: upstreamModelId,
      configuredContextWindow,
    });
    if (immediate.source === 'suffix' || immediate.source === 'config') {
      return immediate;
    }

    const key = cacheKey(config);
    const cached =
      catalogCache && catalogCache.key === key && Date.now() - catalogCache.at < catalogCacheTtlMs
        ? catalogCache.catalog.models.find((item) => item.id === modelId)?.capabilities
        : undefined;
    let capabilities = cached ?? knownCapabilities.get(key)?.get(modelId);

    // Query live discovery on cache miss only for dynamic ProviderEndpoints; never fire
    // unsolicited /routes or Codex CLI probes against external/managed gateways during send.
    if (capabilities?.contextWindow === undefined && provider && provider.discovery !== 'static') {
      capabilities = await resolveModelCapabilities(modelId, targetConfig);
    } else if (capabilities?.contextWindow === undefined) {
      capabilities = await hydrateCapabilitiesContext(
        modelId,
        capabilities ?? defaultModelCapabilities(upstreamModelId),
        config,
      );
    }

    const discoveredSource =
      capabilities.contextWindowSource === 'models-dev' ? 'models-dev' : 'provider';
    return resolveEffectiveContextWindow({
      modelId: upstreamModelId,
      configuredContextWindow,
      discoveredContextWindow:
        capabilities.contextWindowSource === 'suffix' ||
        capabilities.contextWindowSource === 'config'
          ? undefined
          : capabilities.contextWindow,
      discoveredSource,
    });
  }

  async function testVoiceStt(override?: {
    voiceStt?: VoiceSttConfig;
    voiceSttSecret?: string | null;
    voiceTtsSecret?: string | null;
  }): Promise<VoiceSttTestResult> {
    const base = effectiveConfig();
    let voiceStt = base.voiceStt;
    if (override?.voiceStt !== undefined) {
      const parsed = voiceSttConfigSchema.safeParse(override.voiceStt);
      if (!parsed.success) {
        throw new AppError('INVALID_VOICE_STT', '语音识别配置无效，请检查地址与模型格式。');
      }
      voiceStt = {
        protocol: parsed.data.protocol,
        ...(parsed.data.providerId ? { providerId: parsed.data.providerId } : {}),
        ...(parsed.data.baseUrl ? { baseUrl: parsed.data.baseUrl.replace(/\/+$/u, '') } : {}),
        ...(parsed.data.model ? { model: parsed.data.model } : {}),
        ...(parsed.data.language ? { language: parsed.data.language } : {}),
      };
    }
    return await testVoiceSttConnection(base, {
      voiceStt,
      voiceSttSecret: override?.voiceSttSecret,
    });
  }

  function parseVoiceTtsOverride(
    fallback: VoiceTtsConfig | undefined,
    override?: VoiceTtsConfig,
  ): VoiceTtsConfig | undefined {
    if (override === undefined) return fallback;
    const parsed = voiceTtsConfigSchema.safeParse(override);
    if (!parsed.success) {
      throw new AppError('INVALID_VOICE_TTS', '语音播报配置无效，请检查地址、语速与模型格式。');
    }
    return {
      engine: parsed.data.engine,
      gatewayMode: parsed.data.gatewayMode,
      ...(parsed.data.providerId ? { providerId: parsed.data.providerId } : {}),
      ...(parsed.data.baseUrl ? { baseUrl: parsed.data.baseUrl.replace(/\/+$/u, '') } : {}),
      ...(parsed.data.model ? { model: parsed.data.model } : {}),
      ...(parsed.data.voice ? { voice: parsed.data.voice } : {}),
      speed: parsed.data.speed,
      ...(parsed.data.stylePrompt ? { stylePrompt: parsed.data.stylePrompt } : {}),
      ...(parsed.data.language ? { language: parsed.data.language } : {}),
      autoPlay: parsed.data.autoPlay,
      autoPlayMaxChars: parsed.data.autoPlayMaxChars,
      codeBlockMode: parsed.data.codeBlockMode,
      stripLinks: parsed.data.stripLinks,
    };
  }

  async function testVoiceTts(override?: {
    voiceTts?: VoiceTtsConfig;
    voiceTtsSecret?: string | null;
    sampleText?: string;
    locale?: string;
  }): Promise<VoiceTtsTestResult> {
    const base = effectiveConfig();
    const voiceTts = parseVoiceTtsOverride(base.voiceTts, override?.voiceTts);
    return await testVoiceTtsConnection(base, {
      voiceTts,
      voiceTtsSecret: override?.voiceTtsSecret,
      sampleText: override?.sampleText,
      locale: override?.locale,
    });
  }

  async function discoverVoiceTts(override?: {
    voiceTts?: VoiceTtsConfig;
    voiceTtsSecret?: string | null;
  }): Promise<VoiceTtsDiscoveryResult> {
    const base = effectiveConfig();
    const voiceTts = parseVoiceTtsOverride(base.voiceTts, override?.voiceTts);
    return await discoverVoiceTtsCapabilities(base, {
      voiceTts,
      voiceTtsSecret: override?.voiceTtsSecret,
    });
  }

  async function designVoiceTtsStudio(input: {
    voiceTts?: VoiceTtsConfig;
    voiceTtsSecret?: string | null;
    text: string;
    instructions: string;
    language?: string;
    seed?: number;
    saveAsPreset?: string;
    emoMode?: number;
    emoText?: string;
  }): Promise<VoiceTtsDesignResult> {
    const base = effectiveConfig();
    const voiceTts = parseVoiceTtsOverride(base.voiceTts, input.voiceTts);
    return await designVoiceTts(base, { ...input, voiceTts });
  }

  async function saveVoiceTtsPresetStudio(input: {
    voiceTts?: VoiceTtsConfig;
    voiceTtsSecret?: string | null;
    name: string;
    audioBase64: string;
    emoMode?: number;
    emoText?: string;
    emoWeight?: number;
  }): Promise<VoiceTtsPresetActionResult> {
    const base = effectiveConfig();
    const voiceTts = parseVoiceTtsOverride(base.voiceTts, input.voiceTts);
    return await saveVoiceTtsPreset(base, { ...input, voiceTts });
  }

  async function getVoiceTtsPresetAudioStudio(input: {
    voiceTts?: VoiceTtsConfig;
    voiceTtsSecret?: string | null;
    name: string;
  }): Promise<VoiceTtsPresetAudioResult> {
    const base = effectiveConfig();
    const voiceTts = parseVoiceTtsOverride(base.voiceTts, input.voiceTts);
    return await getVoiceTtsPresetAudio(base, { ...input, voiceTts });
  }

  async function deleteVoiceTtsPresetStudio(input: {
    voiceTts?: VoiceTtsConfig;
    voiceTtsSecret?: string | null;
    name: string;
  }): Promise<VoiceTtsPresetActionResult> {
    const base = effectiveConfig();
    const voiceTts = parseVoiceTtsOverride(base.voiceTts, input.voiceTts);
    return await deleteVoiceTtsPreset(base, { ...input, voiceTts });
  }

  async function testWebSearch(override?: {
    webSearch?: WebSearchConfig;
    webSearchSecrets?: Partial<Record<WebSearchSecretProvider, string | null>>;
  }): Promise<WebSearchTestResult> {
    const base = effectiveConfig();
    let webSearch = base.webSearch;
    if (override?.webSearch !== undefined) {
      const parsed = webSearchConfigSchema.safeParse(override.webSearch);
      if (!parsed.success) {
        throw new AppError('INVALID_WEB_SEARCH', '联网搜索配置无效，请检查地址或域名列表格式。');
      }
      webSearch = {
        provider: parsed.data.provider,
        ...(parsed.data.searxngUrl
          ? { searxngUrl: parsed.data.searxngUrl.replace(/\/+$/u, '') }
          : {}),
        ...(parsed.data.model ? { model: parsed.data.model } : {}),
        ...(parsed.data.hostedProviderId ? { hostedProviderId: parsed.data.hostedProviderId } : {}),
        ...(parsed.data.preferredDomains?.length
          ? { preferredDomains: parsed.data.preferredDomains }
          : {}),
        ...(parsed.data.blockedDomains?.length
          ? { blockedDomains: parsed.data.blockedDomains }
          : {}),
      };
    }
    const testConfig: AppConfig = { ...base, ...(webSearch ? { webSearch } : {}) };
    const draftSecrets = override?.webSearchSecrets;
    const redactSecrets = (text: string): string => {
      let safe = text;
      for (const secret of [draftSecrets?.tavily, draftSecrets?.brave]) {
        const trimmed = secret?.trim();
        if (trimmed) safe = safe.split(trimmed).join('[REDACTED]');
      }
      return safe;
    };
    const startedAt = Date.now();
    try {
      const result = await searchGateway(
        testConfig,
        { query: 'OpenAI' },
        AbortSignal.timeout(15_000),
        {
          disableCache: true,
          ...(draftSecrets?.tavily !== undefined ? { tavilyApiKey: draftSecrets.tavily } : {}),
          ...(draftSecrets?.brave !== undefined ? { braveApiKey: draftSecrets.brave } : {}),
        },
      );
      const latencyMs = Date.now() - startedAt;
      return {
        ok: result.sources.length > 0,
        backend: result.diagnostics?.backend,
        ...(result.diagnostics?.model ? { model: result.diagnostics.model } : {}),
        latencyMs,
        sourceCount: result.sources.length,
        ...(result.sources.length === 0 && result.message
          ? { message: redactSecrets(result.message) }
          : {}),
      };
    } catch (error) {
      const latencyMs = Date.now() - startedAt;
      const rawMessage = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        latencyMs,
        sourceCount: 0,
        message: redactSecrets(rawMessage),
      };
    }
  }

  return {
    effectiveConfig,
    requireMagpieEnabled,
    magpie,
    connection,
    configInfo,
    update,
    testWebSearch,
    testVoiceStt,
    testVoiceTts,
    discoverVoiceTts,
    designVoiceTtsStudio,
    saveVoiceTtsPresetStudio,
    getVoiceTtsPresetAudioStudio,
    deleteVoiceTtsPresetStudio,
    models,
    resolveModelCapabilities,
    resolveContextWindow,
    login: () => gatewayLogin.login(),
    dispose: () => {
      providerSecrets?.dispose();
      gatewayLogin.dispose();
    },
  };
}

export type GatewayService = ReturnType<typeof createGatewayService>;
