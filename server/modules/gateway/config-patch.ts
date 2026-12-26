/**
 * @file 处理网关配置补丁校验、多源密钥事务落盘与失败回滚。
 * @implementation 校验 ProviderEndpoint、联网搜索、语音 STT/TTS 与本机网关地址，原子更新密钥存储与配置并在持久化异常时回滚密钥快照。
 * @updated 2026-12-26T13:15:00Z
 */
import {
  AppError,
  providerEndpointIdSchema,
  providerEndpointSchema,
  voiceSttConfigSchema,
  voiceTtsConfigSchema,
  webSearchConfigSchema,
  type AppConfig,
  type WebSearchSecretProvider,
} from '#shared/types.js';
import {
  VOICE_STT_SECRET_KEY,
  VOICE_TTS_SECRET_KEY,
  WEB_SEARCH_SECRET_KEYS,
  type ProviderSecretStore,
} from '#server/modules/providers/index.js';
import {
  isVoiceSttCompatibleProvider,
  isVoiceTtsCompatibleProvider,
  sttProtocolForProvider,
} from '#server/modules/voice/index.js';
import { clearGatewaySearchCaches } from './search.js';

export interface GatewaySettings {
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

export interface GatewayConfigPatchDeps {
  settings: GatewaySettings;
  effectiveConfig: () => AppConfig;
  cacheKey: (config: AppConfig) => string;
  managedOrigin?: string;
  magpie?: string;
  providerSecrets?: ProviderSecretStore;
  onRouteConfigChanged?: (config: AppConfig, magpie?: string) => void;
  onCatalogInvalidate: () => void;
  onMagpieDisabled: () => void;
}

function validateAndNormalizePatch(
  patch: GatewayConfigPatch,
  deps: Pick<GatewayConfigPatchDeps, 'effectiveConfig' | 'managedOrigin' | 'magpie'>,
) {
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
  if (changes.managedGateway && !deps.managedOrigin)
    throw new AppError('MANAGED_GATEWAY_UNAVAILABLE', '内置 Shunt 当前不可用。', 409);
  if (changes.magpieEnabled && !deps.magpie)
    throw new AppError('MAGPIE_UNAVAILABLE', 'Magpie 网关地址未配置，请检查工作台启动配置。', 409);
  if (changes.managedGateway && changes.gateway === deps.managedOrigin) delete changes.gateway;

  if (changes.voiceStt !== undefined) {
    const parsed = voiceSttConfigSchema.safeParse(changes.voiceStt);
    if (!parsed.success) {
      throw new AppError('INVALID_VOICE_STT', '语音识别配置无效，请检查地址与模型格式。');
    }
    if (parsed.data.providerId) {
      const nextProviders = changes.providers ?? deps.effectiveConfig().providers ?? [];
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
      const nextProviders = changes.providers ?? deps.effectiveConfig().providers ?? [];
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
      const nextProviders = changes.providers ?? deps.effectiveConfig().providers ?? [];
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
      ...(parsed.data.blockedDomains?.length ? { blockedDomains: parsed.data.blockedDomains } : {}),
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

  return {
    secretUpdates,
    webSearchSecretUpdates,
    voiceSttSecretUpdate,
    voiceTtsSecretUpdate,
    changes,
  };
}

export function createGatewayConfigUpdater(deps: GatewayConfigPatchDeps) {
  return function update(patch: GatewayConfigPatch): void {
    const {
      secretUpdates,
      webSearchSecretUpdates,
      voiceSttSecretUpdate,
      voiceTtsSecretUpdate,
      changes,
    } = validateAndNormalizePatch(patch, deps);

    const previousKey = deps.cacheKey(deps.effectiveConfig());
    const setsLimits = changes.maxTurns !== undefined || changes.timeoutMs !== undefined;
    const nextConfig = {
      ...deps.settings.config(),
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
    const { providerSecrets } = deps;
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
      deps.settings.setConfig(nextConfig);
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

    const current = deps.effectiveConfig();
    const nextKey = deps.cacheKey(current);
    if (nextKey !== previousKey || secretsChanged || changes.webSearch !== undefined) {
      clearGatewaySearchCaches();
    }
    if (nextKey !== previousKey || secretsChanged) {
      if (nextKey !== previousKey) deps.onRouteConfigChanged?.(current, deps.magpie);
      deps.onCatalogInvalidate();
    }
    if (changes.magpieEnabled === false) {
      deps.onMagpieDisabled();
    }
  };
}
