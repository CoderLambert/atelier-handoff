/**
 * @file 为多 ProviderEndpoint 提供通用模型目录发现（openai-models / google-models / shunt-routes / static）。
 * @implementation 支持多协议厂商的实时模型分页发现与全字段上下文窗口解析，静态发现端点合并 catalog 当前兜底清单与 models.dev 主匹配目录并标注 discoveredFrom 来源，未返回窗口时按需用 Provider 覆写或 models.dev 目录水合，绝不凭静态正则硬编码猜测窗口。
 * @updated 2026-12-29T01:46:00-08:00
 */
import { z } from 'zod';
import {
  defaultModelCapabilities,
  gatewayModelSchema,
  reasoningEfforts,
  resolveCatalogFallbackModels,
  resolveModelProfile,
  type GatewayModelCatalog,
  type ModelCapabilities,
  type ProviderEndpoint,
} from '#shared/types.js';
import { readLiveContextWindow, readLiveMaxOutputTokens } from './context-window-fields.js';
import type { ModelsDevCatalog } from './models-dev.js';
import { fetchOllamaContextWindows, isLikelyOllamaEndpoint } from './ollama-context.js';
import { resolveDiscoveryEndpoint, resolveProviderToken } from './resolver.js';
import { buildProviderAuthHeaders } from './transport-types.js';

type CatalogModel = GatewayModelCatalog['models'][number];
type DiscoverySource = GatewayModelCatalog['discovery']['routes'];

const openAiModelsPayload = z.object({
  data: z.array(z.unknown()).max(2000),
  has_more: z.boolean().optional(),
  last_id: z.string().max(200).nullable().optional(),
});

const openAiModelEntry = z.object({
  id: gatewayModelSchema.shape.id,
  display_name: gatewayModelSchema.shape.displayName,
  owned_by: gatewayModelSchema.shape.provider,
  reasoning_levels: z.array(z.string()).optional(),
  tool_call: z.boolean().optional(),
  vision: z.boolean().optional(),
  image_input: z.boolean().optional(),
  supports_vision: z.boolean().optional(),
  architecture: z
    .object({
      input_modalities: z.array(z.string()).optional(),
    })
    .optional(),
  modalities: z
    .object({
      input: z.array(z.string()).optional(),
    })
    .optional(),
  context_length: z.number().int().positive().optional(),
  context_window: z.number().int().positive().optional(),
  object: z.string().optional(),
});

const googleModelsPayload = z.object({
  models: z.array(z.unknown()).max(2000).default([]),
  nextPageToken: z.string().max(1024).optional(),
});

const NON_CHAT_MODEL_PATTERN =
  /(?:^|[-_/])(?:nano-banana|imagen|veo|lyria|dall-e|gpt-image|sora|whisper|tts|stt|transcribe|speech|chirp|music|audio|native-audio|realtime|robotics|computer-use|deep-research|embedding|embed|rerank|moderation|aqa|bison|gecko|learnlm)(?:$|[-_/])/iu;

const NON_CHAT_GOOGLE_ONLY_PATTERN = /(?:^|[-_/])(?:live|image)(?:$|[-_/])/iu;

export function isChatCapableModelId(rawId: string): boolean {
  return !NON_CHAT_MODEL_PATTERN.test(rawId);
}

function isChatCapableGoogleModelId(rawId: string): boolean {
  if (!/^gemini-/iu.test(rawId)) return false;
  return isChatCapableModelId(rawId) && !NON_CHAT_GOOGLE_ONLY_PATTERN.test(rawId);
}

const googleModelEntry = z.object({
  name: z.string().trim().min(1).max(260),
  displayName: gatewayModelSchema.shape.displayName,
  inputTokenLimit: z.number().int().positive().optional(),
  outputTokenLimit: z.number().int().positive().optional(),
  supportedGenerationMethods: z.array(z.string()).optional(),
  thinking: z.boolean().optional(),
});

const shuntRoutesPayload = z.object({
  data: z.array(z.unknown()),
  routers: z.array(z.unknown()).default([]),
});

const shuntRouteEntry = z.object({
  model: gatewayModelSchema.shape.id,
  provider: z.string().max(200).optional(),
  effort: z.string().max(40).optional(),
  service_tier: z.string().max(40).optional(),
  image_input: z.boolean().optional(),
  capabilities: z.object({ imageInput: z.boolean().optional() }).optional(),
});

function buildProviderModel(
  endpoint: ProviderEndpoint,
  upstreamModelId: string,
  extra: Partial<Omit<CatalogModel, 'id' | 'source' | 'providerId'>> = {},
  modelsDev?: ModelsDevCatalog,
): CatalogModel {
  const defaults = defaultModelCapabilities(upstreamModelId);
  const profile = resolveModelProfile(upstreamModelId);
  const configuredWindow = endpoint.modelContextWindows?.[upstreamModelId];
  const configuredPricing = endpoint.modelPricingOverrides?.[upstreamModelId];
  const needsContextHydration =
    extra.capabilities?.contextWindow === undefined &&
    defaults.contextWindow === undefined &&
    configuredWindow === undefined;
  const needsPricingHydration =
    extra.capabilities?.pricing === undefined && configuredPricing === undefined;
  const hydrated: ModelCapabilities | undefined =
    needsContextHydration || needsPricingHydration
      ? modelsDev?.lookupSync({
          modelId: upstreamModelId,
          providerId: endpoint.id,
          baseUrl: endpoint.baseUrl,
          protocol: endpoint.protocol,
        })
      : undefined;
  const capabilities: ModelCapabilities = {
    ...defaults,
    ...(hydrated
      ? {
          ...(defaults.reasoning === undefined && hydrated.reasoning !== undefined
            ? { reasoning: hydrated.reasoning }
            : {}),
          ...(defaults.toolCalling === undefined && hydrated.toolCalling !== undefined
            ? { toolCalling: hydrated.toolCalling }
            : {}),
          ...(defaults.imageInput === undefined && hydrated.imageInput !== undefined
            ? { imageInput: hydrated.imageInput }
            : {}),
          ...(defaults.inputModalities === undefined && hydrated.inputModalities !== undefined
            ? { inputModalities: hydrated.inputModalities }
            : {}),
          ...(defaults.maxOutputTokens === undefined && hydrated.maxOutputTokens !== undefined
            ? { maxOutputTokens: hydrated.maxOutputTokens }
            : {}),
          ...(needsContextHydration && hydrated.contextWindow !== undefined
            ? {
                contextWindow: hydrated.contextWindow,
                contextWindowSource: 'models-dev' as const,
              }
            : {}),
          ...(hydrated.pricing !== undefined ? { pricing: hydrated.pricing } : {}),
        }
      : {}),
    ...extra.capabilities,
    ...(configuredPricing !== undefined ? { pricing: configuredPricing } : {}),
    ...(configuredWindow !== undefined && defaults.contextWindow === undefined
      ? {
          contextWindow: configuredWindow,
          contextWindowSource: 'config' as const,
        }
      : {}),
    ...(defaults.contextWindow !== undefined
      ? {
          contextWindow: defaults.contextWindow,
          contextWindowSource: 'suffix' as const,
        }
      : {}),
  };
  const supportedEfforts =
    extra.supportedEfforts ??
    (profile.supportedEfforts ? [...profile.supportedEfforts] : undefined);
  return {
    id: `${endpoint.id}:${upstreamModelId}`,
    source: 'provider',
    ...(extra.discoveredFrom ? { discoveredFrom: extra.discoveredFrom } : {}),
    providerId: endpoint.id,
    provider: extra.provider ?? endpoint.name,
    ...(extra.displayName ? { displayName: extra.displayName } : {}),
    ...(extra.effort ? { effort: extra.effort } : {}),
    ...(extra.serviceTier ? { serviceTier: extra.serviceTier } : {}),
    ...(supportedEfforts ? { supportedEfforts } : {}),
    ...(Object.keys(capabilities).length > 0 ? { capabilities } : {}),
  };
}

export async function discoverSingleProvider(
  endpoint: ProviderEndpoint,
  cancellation?: AbortSignal,
  modelsDev?: ModelsDevCatalog,
): Promise<{ models: CatalogModel[]; discovery: DiscoverySource }> {
  if (!endpoint.enabled) {
    return {
      models: [],
      discovery: { status: 'skipped', reason: 'not-applicable', modelCount: 0 },
    };
  }
  if (modelsDev) {
    await modelsDev.warm();
  }
  if (endpoint.discovery === 'static') {
    let host: string | undefined;
    let pathname: string | undefined;
    try {
      const parsed = new URL(endpoint.baseUrl);
      host = parsed.hostname;
      pathname = parsed.pathname;
    } catch {
      /* Endpoint URLs are validated by schema; keep static fallback on parse failure. */
    }
    const catalogIds = resolveCatalogFallbackModels({
      providerId: endpoint.id,
      host,
      pathname,
    });
    const directoryIds = (
      modelsDev?.listModelIds({
        providerId: endpoint.id,
        baseUrl: endpoint.baseUrl,
        protocol: endpoint.protocol,
      }) ?? []
    ).filter(isChatCapableModelId);
    const directorySet = new Set(directoryIds);
    const seen = new Set<string>();
    const entries: { id: string; discoveredFrom: 'static' | 'models-dev' }[] = [];
    for (const id of [...(endpoint.models ?? []), ...catalogIds, ...directoryIds]) {
      if (seen.has(id) || id.length + endpoint.id.length + 1 > 200) continue;
      seen.add(id);
      entries.push({
        id,
        discoveredFrom: directorySet.has(id) ? 'models-dev' : 'static',
      });
    }
    const models = entries.map(({ id, discoveredFrom }) =>
      buildProviderModel(endpoint, id, { discoveredFrom }, modelsDev),
    );
    return {
      models,
      discovery: { status: 'ready', modelCount: models.length },
    };
  }

  const targetUrl = resolveDiscoveryEndpoint(endpoint.baseUrl, endpoint.discovery);
  if (!targetUrl) {
    return {
      models: [],
      discovery: { status: 'unavailable', reason: 'protocol', modelCount: 0 },
    };
  }

  const timeout = AbortSignal.timeout(2500);
  const signal = cancellation ? AbortSignal.any([timeout, cancellation]) : timeout;
  const token = resolveProviderToken(endpoint);
  const headers = buildProviderAuthHeaders(endpoint.authScheme, token);

  if (endpoint.discovery === 'shunt-routes') {
    const models = new Map<string, CatalogModel>();
    let rejectedCount = 0;
    try {
      const response = await fetch(targetUrl, {
        signal,
        redirect: 'error',
        headers,
      });
      if (!response.ok) {
        return {
          models: [],
          discovery: { status: 'unavailable', reason: 'http', modelCount: 0 },
        };
      }
      const parsed = shuntRoutesPayload.safeParse(await response.json());
      if (!parsed.success) {
        return {
          models: [],
          discovery: {
            status: 'unavailable',
            reason: 'protocol',
            modelCount: 0,
          },
        };
      }
      for (const raw of [...parsed.data.routers, ...parsed.data.data]) {
        const entry = shuntRouteEntry.safeParse(raw);
        if (!entry.success || entry.data.model.length + endpoint.id.length + 1 > 200) {
          rejectedCount++;
          continue;
        }
        const imageInput = entry.data.capabilities?.imageInput ?? entry.data.image_input;
        const contextWindow = readLiveContextWindow(raw);
        const maxOutputTokens = readLiveMaxOutputTokens(raw);
        const routeCaps: ModelCapabilities = {
          ...(imageInput !== undefined ? { imageInput } : {}),
          ...(contextWindow !== undefined
            ? { contextWindow, contextWindowSource: 'provider' as const }
            : {}),
          ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
        };
        const model = buildProviderModel(
          endpoint,
          entry.data.model,
          {
            provider: entry.data.provider ?? endpoint.name,
            effort: entry.data.effort,
            serviceTier: entry.data.service_tier,
            ...(Object.keys(routeCaps).length > 0 ? { capabilities: routeCaps } : {}),
          },
          modelsDev,
        );
        models.set(model.id, model);
      }
      return {
        models: [...models.values()],
        discovery: {
          status: rejectedCount ? 'partial' : 'ready',
          modelCount: models.size,
          ...(rejectedCount ? { rejectedCount, reason: 'protocol' as const } : {}),
        },
      };
    } catch (error) {
      const reason = signal.aborted
        ? 'timeout'
        : error instanceof SyntaxError
          ? 'protocol'
          : 'http';
      return {
        models: [],
        discovery: { status: 'unavailable', reason, modelCount: 0 },
      };
    }
  }

  if (endpoint.discovery === 'google-models') {
    const googleHeaders: Record<string, string> =
      endpoint.authScheme !== 'none' && token ? { 'x-goog-api-key': token } : {};
    const models = new Map<string, CatalogModel>();
    const cursors = new Set<string>();
    let rejectedCount = 0;
    let reason: DiscoverySource['reason'];
    let pageToken: string | undefined;
    try {
      for (let page = 0; page < 8; page++) {
        const pageUrl = new URL(targetUrl.href);
        if (pageToken) pageUrl.searchParams.set('pageToken', pageToken);
        const response = await fetch(pageUrl, {
          signal,
          redirect: 'error',
          headers: googleHeaders,
        });
        if (!response.ok) {
          reason = 'http';
          break;
        }
        const parsed = googleModelsPayload.safeParse(await response.json());
        if (!parsed.success) {
          reason = 'protocol';
          break;
        }
        for (const raw of parsed.data.models) {
          const entry = googleModelEntry.safeParse(raw);
          if (!entry.success) {
            rejectedCount++;
            continue;
          }
          if (
            entry.data.supportedGenerationMethods &&
            !entry.data.supportedGenerationMethods.includes('generateContent')
          ) {
            continue;
          }
          const rawId = entry.data.name.replace(/^models\//u, '');
          if (!isChatCapableGoogleModelId(rawId)) {
            continue;
          }
          const validId = gatewayModelSchema.shape.id.safeParse(rawId);
          if (!validId.success || validId.data.length + endpoint.id.length + 1 > 200) {
            rejectedCount++;
            continue;
          }
          const contextWindow = entry.data.inputTokenLimit ?? readLiveContextWindow(raw);
          const maxOutputTokens = entry.data.outputTokenLimit ?? readLiveMaxOutputTokens(raw);
          const googleCaps: ModelCapabilities = {
            ...(contextWindow !== undefined
              ? { contextWindow, contextWindowSource: 'provider' as const }
              : {}),
            ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
            ...(entry.data.thinking !== undefined ? { reasoning: entry.data.thinking } : {}),
          };
          const model = buildProviderModel(
            endpoint,
            validId.data,
            {
              displayName: entry.data.displayName,
              provider: endpoint.name,
              ...(Object.keys(googleCaps).length > 0 ? { capabilities: googleCaps } : {}),
            },
            modelsDev,
          );
          models.set(model.id, model);
        }
        const nextToken = parsed.data.nextPageToken;
        if (!nextToken) break;
        if (page === 7 || cursors.has(nextToken)) {
          reason = 'pagination-limit';
          break;
        }
        cursors.add(nextToken);
        pageToken = nextToken;
      }
    } catch (error) {
      reason = signal.aborted ? 'timeout' : error instanceof SyntaxError ? 'protocol' : 'http';
    }
    return {
      models: [...models.values()],
      discovery: {
        status: reason
          ? models.size
            ? 'partial'
            : 'unavailable'
          : rejectedCount
            ? 'partial'
            : 'ready',
        reason: reason ?? (rejectedCount ? 'protocol' : undefined),
        modelCount: models.size,
        ...(rejectedCount ? { rejectedCount } : {}),
      },
    };
  }

  // Standard OpenAI / LiteLLM / DeepSeek / Ollama /v1/models discovery
  const models = new Map<string, CatalogModel>();
  const cursors = new Set<string>();
  const missingContextIds: string[] = [];
  const ownedByValues: (string | undefined)[] = [];
  let rejectedCount = 0;
  let reason: DiscoverySource['reason'];
  let after: string | undefined;
  try {
    for (let page = 0; page < 8; page++) {
      const pageUrl = new URL(targetUrl.href);
      if (after) pageUrl.searchParams.set('after_id', after);
      const response = await fetch(pageUrl, {
        signal,
        redirect: 'error',
        headers,
      });
      if (!response.ok) {
        reason = 'http';
        break;
      }
      const parsed = openAiModelsPayload.safeParse(await response.json());
      if (!parsed.success) {
        reason = 'protocol';
        break;
      }
      for (const raw of parsed.data.data) {
        const entry = openAiModelEntry.safeParse(raw);
        if (!entry.success || entry.data.id.length + endpoint.id.length + 1 > 200) {
          rejectedCount++;
          continue;
        }
        if (
          (entry.data.object && entry.data.object !== 'model') ||
          entry.data.tool_call === false ||
          !isChatCapableModelId(entry.data.id)
        ) {
          continue;
        }
        ownedByValues.push(entry.data.owned_by);
        const rawModalities =
          entry.data.architecture?.input_modalities ?? entry.data.modalities?.input;
        const modalitySet = rawModalities
          ? new Set(rawModalities.map((item) => item.toLowerCase()))
          : undefined;
        const inputModalities = modalitySet
          ? {
              ...(modalitySet.has('image') ? { image: true } : {}),
              ...(modalitySet.has('file') || modalitySet.has('pdf') ? { pdf: true } : {}),
              ...(modalitySet.has('audio') ? { audio: true } : {}),
              ...(modalitySet.has('video') ? { video: true } : {}),
            }
          : undefined;
        const imageInput =
          entry.data.image_input ??
          entry.data.vision ??
          entry.data.supports_vision ??
          (modalitySet ? modalitySet.has('image') : undefined);
        const contextWindow =
          entry.data.context_window ?? entry.data.context_length ?? readLiveContextWindow(raw);
        const maxOutputTokens = readLiveMaxOutputTokens(raw);
        const liveCaps: ModelCapabilities = {
          ...(imageInput !== undefined ? { imageInput } : {}),
          ...(inputModalities && Object.keys(inputModalities).length > 0
            ? { inputModalities }
            : {}),
          ...(contextWindow !== undefined
            ? { contextWindow, contextWindowSource: 'provider' as const }
            : {}),
          ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
        };
        const model = buildProviderModel(
          endpoint,
          entry.data.id,
          {
            displayName: entry.data.display_name,
            provider: entry.data.owned_by ?? endpoint.name,
            ...(Object.keys(liveCaps).length > 0 ? { capabilities: liveCaps } : {}),
            supportedEfforts:
              entry.data.reasoning_levels &&
              reasoningEfforts.filter((level) => entry.data.reasoning_levels?.includes(level)),
          },
          modelsDev,
        );
        if (
          contextWindow === undefined &&
          model.capabilities?.contextWindowSource !== 'suffix' &&
          model.capabilities?.contextWindowSource !== 'config'
        ) {
          missingContextIds.push(entry.data.id);
        }
        models.set(model.id, model);
      }
      if (!parsed.data.has_more) break;
      const cursor = parsed.data.last_id;
      if (page === 7 || !cursor || cursors.has(cursor)) {
        reason = 'pagination-limit';
        break;
      }
      cursors.add(cursor);
      after = cursor;
    }
    if (missingContextIds.length > 0 && isLikelyOllamaEndpoint(endpoint, ownedByValues)) {
      const ollamaWindows = await fetchOllamaContextWindows(
        endpoint,
        missingContextIds,
        headers,
        cancellation,
      );
      for (const [upstreamId, ollamaContextWindow] of ollamaWindows) {
        const key = `${endpoint.id}:${upstreamId}`;
        const existing = models.get(key);
        if (!existing) continue;
        models.set(key, {
          ...existing,
          capabilities: {
            ...existing.capabilities,
            contextWindow: ollamaContextWindow,
            contextWindowSource: 'provider',
          },
        });
      }
    }
  } catch (error) {
    reason = signal.aborted ? 'timeout' : error instanceof SyntaxError ? 'protocol' : 'http';
  }
  return {
    models: [...models.values()],
    discovery: {
      status: reason
        ? models.size
          ? 'partial'
          : 'unavailable'
        : rejectedCount
          ? 'partial'
          : 'ready',
      reason: reason ?? (rejectedCount ? 'protocol' : undefined),
      modelCount: models.size,
      ...(rejectedCount ? { rejectedCount } : {}),
    },
  };
}

export async function discoverProviderModels(
  providers: readonly ProviderEndpoint[],
  cancellation?: AbortSignal,
  modelsDev?: ModelsDevCatalog,
): Promise<{
  models: CatalogModel[];
  discovery: Record<string, DiscoverySource>;
}> {
  if (modelsDev) {
    await modelsDev.warm();
  }
  const results = await Promise.all(
    providers.map(async (provider) => ({
      id: provider.id,
      result: await discoverSingleProvider(provider, cancellation, modelsDev),
    })),
  );
  const models: CatalogModel[] = [];
  const discovery: Record<string, DiscoverySource> = {};
  for (const { id, result } of results) {
    models.push(...result.models);
    discovery[id] = result.discovery;
  }
  return { models, discovery };
}
