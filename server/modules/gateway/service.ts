/**
 * @file 管理工作台的有效网关配置、连接探测和模型目录。
 * @implementation 合并持久配置与宿主托管地址，跟踪 Magpie 发现的取消状态，并随运行时释放登录进程。
 * @updated 2026-12-03T23:50:00+08:00
 */
import {
  AppError,
  defaultModelCapabilities,
  parseProviderModelRef,
  providerEndpointIdSchema,
  providerEndpointSchema,
  voiceSttConfigSchema,
  webSearchConfigSchema,
  type AppConfig,
  type VoiceSttConfig,
  type VoiceSttTestResult,
  type WebSearchConfig,
  type WebSearchSecretProvider,
  type GatewayModelCatalog,
  type ModelCapabilities,
} from '../../../shared/types.js';
import type { WebSearchTestResult } from '../../../shared/providers.js';
import { commandsAvailable } from '../../runs/commands.js';
import { gatewayModels } from '../../gateway/models.js';
import {
  clearGatewaySearchCaches,
  gatewayToken,
  listHostedSearchProviders,
  searchGateway,
} from '../../gateway/search.js';
import { magpieModel, magpieModels, magpieOrigin } from '../../gateway/magpie-models.js';
import { ManagedGatewayLogin } from '../../gateway/managed-login.js';
import { discoverProviderModels } from '../providers/discovery.js';
import {
  VOICE_STT_SECRET_KEY,
  WEB_SEARCH_SECRET_KEYS,
  type ProviderSecretStore,
} from '../providers/secret-store.js';
import {
  isVoiceSttCompatibleProvider,
  listVoiceSttProviders,
  sttProtocolForProvider,
  testVoiceSttConnection,
} from '../voice/transcribe.js';

interface GatewaySettings {
  config(): AppConfig;
  setConfig(config: AppConfig): void;
}

export type GatewayConfigPatch = Partial<
  Pick<
    AppConfig,
    | 'gateway'
    | 'managedGateway'
    | 'magpieEnabled'
    | 'providers'
    | 'webSearch'
    | 'voiceStt'
    | 'model'
    | 'limitExecution'
    | 'maxTurns'
    | 'timeoutMs'
  >
> & {
  providerSecrets?: Record<string, string | null>;
  webSearchSecrets?: Partial<Record<WebSearchSecretProvider, string | null>>;
  voiceSttSecret?: string | null;
};

export function createGatewayService({
  settings,
  nativeExecution,
  magpie: magpieAddress,
  catalogCacheTtlMs = 30_000,
  providerSecrets,
  onRouteConfigChanged,
}: {
  settings: GatewaySettings;
  nativeExecution: boolean;
  magpie?: string;
  catalogCacheTtlMs?: number;
  providerSecrets?: ProviderSecretStore;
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
    const [catalog, additional, providerCatalog] = await Promise.all([
      gatewayModels(config, undefined, { refresh }),
      magpie && config.magpieEnabled === true ? magpieModels(magpie, signal) : undefined,
      configuredProviders.length > 0 ? discoverProviderModels(configuredProviders) : undefined,
    ]);
    const configuredProviderIds = new Set(configuredProviders.map((provider) => provider.id));
    catalog.models = catalog.models.filter(
      ({ id }) =>
        magpieModel(id) === undefined &&
        parseProviderModelRef(id, configuredProviderIds) === undefined,
    );
    if (additional && !signal.aborted && settings.config().magpieEnabled === true) {
      catalog.models.push(...additional.models);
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
      if (entry?.capabilities) return entry.capabilities;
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
          const discovered = await discoverProviderModels([provider]);
          const status = discovered.discovery[provider.id]?.status;
          if (status === 'ready' || status === 'partial') {
            rememberCapabilities(key, discovered.models, false);
            const entry = discovered.models.find((item) => item.id === modelId);
            if (entry?.capabilities) return entry.capabilities;
            if (status === 'ready') return defaultModelCapabilities(providerRef.upstreamModelId);
          }
        }
        return (
          knownCapabilities.get(key)?.get(modelId) ??
          defaultModelCapabilities(providerRef.upstreamModelId)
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
            if (entry?.capabilities) return entry.capabilities;
            if (ready) return defaultModelCapabilities(modelId);
            return knownCapabilities.get(key)?.get(modelId) ?? defaultModelCapabilities(modelId);
          }
        }
        return knownCapabilities.get(key)?.get(modelId) ?? defaultModelCapabilities(modelId);
      }
      if (!cached) {
        const fresh = await gatewayModels(config, undefined, { refresh: false });
        const routesReady = fresh.discovery.routes.status === 'ready';
        const routesUsable = routesReady || fresh.discovery.routes.status === 'partial';
        if (routesUsable) {
          rememberCapabilities(key, fresh.models, routesReady);
          if (key === cacheKey(base)) catalogCache = { key, at: Date.now(), catalog: fresh };
          const entry = fresh.models.find((item) => item.id === modelId);
          if (entry?.capabilities) return entry.capabilities;
          if (routesReady) return defaultModelCapabilities(modelId);
          return knownCapabilities.get(key)?.get(modelId) ?? defaultModelCapabilities(modelId);
        }
      }
    } catch {
      /* Fall back to sticky route capabilities or model defaults below. */
    }
    return knownCapabilities.get(key)?.get(modelId) ?? defaultModelCapabilities(modelId);
  }

  async function testVoiceStt(override?: {
    voiceStt?: VoiceSttConfig;
    voiceSttSecret?: string | null;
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
    models,
    resolveModelCapabilities,
    login: () => gatewayLogin.login(),
    dispose: () => {
      providerSecrets?.dispose();
      gatewayLogin.dispose();
    },
  };
}

export type GatewayService = ReturnType<typeof createGatewayService>;
