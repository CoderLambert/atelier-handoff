/**
 * @file 网关服务薄门面，负责有效配置计算、连通性探测与子能力装配。
 * @implementation 合并持久配置与宿主托管地址，装配配置事务更新、模型目录解析、联网搜索探活、语音代理与托管登录生命周期。
 * @updated 2026-12-29T00:42:00-08:00
 */
import { AppError, type AppConfig } from '#shared/types.js';
import { commandsAvailable } from '#server/infra/tools/commands.js';
import {
  createModelsDevCatalog,
  magpieOrigin,
  type ModelsDevCatalog,
  type ProviderSecretStore,
} from '#server/modules/providers/index.js';
import { listVoiceSttProviders, listVoiceTtsProviders } from '#server/modules/voice/index.js';
import { createGatewayCatalogResolver, gatewayCatalogCacheKey } from './catalog-resolver.js';
import { createGatewayConfigUpdater, type GatewaySettings } from './config-patch.js';
import { ManagedGatewayLogin } from './managed/login.js';
import { gatewayToken, listHostedSearchProviders } from './search.js';
import { createVoiceStudioProxy } from './voice-studio-proxy.js';
import { createWebSearchProbe } from './web-search-probe.js';

export type { GatewayConfigPatch } from './config-patch.js';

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

  const catalog = createGatewayCatalogResolver({
    getSavedConfig: () => settings.config(),
    effectiveConfig,
    magpie,
    catalogCacheTtlMs,
    modelsDev,
  });

  const update = createGatewayConfigUpdater({
    settings,
    effectiveConfig,
    cacheKey: gatewayCatalogCacheKey,
    managedOrigin,
    magpie,
    providerSecrets,
    onRouteConfigChanged,
    onCatalogInvalidate: catalog.invalidate,
    onMagpieDisabled: catalog.abortMagpieDiscovery,
  });

  const testWebSearch = createWebSearchProbe(effectiveConfig);
  const voice = createVoiceStudioProxy(effectiveConfig);

  return {
    effectiveConfig,
    requireMagpieEnabled,
    magpie,
    connection,
    configInfo,
    update,
    testWebSearch,
    testVoiceStt: voice.testVoiceStt,
    testVoiceTts: voice.testVoiceTts,
    discoverVoiceTts: voice.discoverVoiceTts,
    designVoiceTtsStudio: voice.designVoiceTtsStudio,
    saveVoiceTtsPresetStudio: voice.saveVoiceTtsPresetStudio,
    getVoiceTtsPresetAudioStudio: voice.getVoiceTtsPresetAudioStudio,
    deleteVoiceTtsPresetStudio: voice.deleteVoiceTtsPresetStudio,
    models: catalog.models,
    resolveModelCapabilities: catalog.resolveModelCapabilities,
    resolveContextWindow: catalog.resolveContextWindow,
    resolveModelPricing: catalog.resolveModelPricing,
    login: () => gatewayLogin.login(),
    dispose: () => {
      providerSecrets?.dispose();
      void gatewayLogin.dispose().catch(() => {});
    },
  };
}

export type GatewayService = ReturnType<typeof createGatewayService>;
