/**
 * @file 提供 models.dev 目录投影、索引反序列化与按端点/模型 ID 的纯查询逻辑。
 * @implementation 从 models.dev 原始负载裁剪出精简上下文与能力索引，直接消费 shared/providers/catalog 的单一真源主机/别名规则；本地代理端点采用精确 ID 的保守最小值策略，并为静态发现端点提供目录模型枚举。
 * @updated 2026-12-29T01:25:00-08:00
 */
import {
  isLoopbackHostname,
  parseContextWindowSuffix,
  resolveCatalogModelsDevIds,
  stripModelRoutingPrefix,
  type InputModalities,
  type ModelCapabilities,
  type ModelPricing,
  type ModelPricingTier,
  type ProviderProtocol,
} from '#shared/types.js';

export const MODELS_DEV_INDEX_VERSION = 2;

export interface ModelsDevModelEntry {
  contextWindow: number;
  maxOutputTokens?: number;
  reasoning?: boolean;
  toolCalling?: boolean;
  imageInput?: boolean;
  inputModalities?: InputModalities;
  pricing?: ModelPricing;
}

export interface ModelsDevProviderEntry {
  api?: string;
  models: Record<string, ModelsDevModelEntry>;
}

export interface ModelsDevIndex {
  version: number;
  fetchedAt: number;
  etag?: string;
  providers: Record<string, ModelsDevProviderEntry>;
}

export interface ModelsDevLookupQuery {
  modelId: string;
  providerId?: string;
  baseUrl?: string;
  protocol?: ProviderProtocol;
}

export type ModelsDevListQuery = Omit<ModelsDevLookupQuery, 'modelId'>;

const CANONICAL_PROXY_PROVIDERS = [
  'anthropic',
  'openai',
  'google',
  'deepseek',
  'volcengine-coding-plan',
  'volcengine',
  'alibaba-cn',
  'alibaba',
  'alibaba-coding-plan-cn',
  'zhipuai-coding-plan',
  'zhipuai',
  'moonshotai',
  'moonshotai-cn',
  'ollama-cloud',
  'xai',
  'mistral',
  'openrouter',
] as const;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function asPositiveInt(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const int = Math.floor(value);
  return int > 0 && Number.isSafeInteger(int) ? int : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function asNonNegativeNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function parseApiPricingTier(raw: unknown): ModelPricingTier | undefined {
  const obj = asRecord(raw);
  if (!obj) return undefined;
  const input = asNonNegativeNumber(obj.input);
  const output = asNonNegativeNumber(obj.output);
  if (input === undefined || output === undefined) return undefined;
  const cacheRead = asNonNegativeNumber(obj.cache_read);
  const cacheWrite = asNonNegativeNumber(obj.cache_write);
  return {
    inputPerMillionUsd: input,
    outputPerMillionUsd: output,
    ...(cacheRead !== undefined ? { cacheReadPerMillionUsd: cacheRead } : {}),
    ...(cacheWrite !== undefined ? { cacheWritePerMillionUsd: cacheWrite } : {}),
  };
}

function parseApiPricing(raw: unknown): ModelPricing | undefined {
  const base = parseApiPricingTier(raw);
  if (!base) return undefined;
  const over200k = parseApiPricingTier(asRecord(raw)?.context_over_200k);
  return {
    ...base,
    ...(over200k ? { contextOver200k: over200k } : {}),
  };
}

function parseStoredPricingTier(raw: unknown): ModelPricingTier | undefined {
  const obj = asRecord(raw);
  if (!obj) return undefined;
  const input = asNonNegativeNumber(obj.inputPerMillionUsd);
  const output = asNonNegativeNumber(obj.outputPerMillionUsd);
  if (input === undefined || output === undefined) return undefined;
  const cacheRead = asNonNegativeNumber(obj.cacheReadPerMillionUsd);
  const cacheWrite = asNonNegativeNumber(obj.cacheWritePerMillionUsd);
  return {
    inputPerMillionUsd: input,
    outputPerMillionUsd: output,
    ...(cacheRead !== undefined ? { cacheReadPerMillionUsd: cacheRead } : {}),
    ...(cacheWrite !== undefined ? { cacheWritePerMillionUsd: cacheWrite } : {}),
  };
}

function parseStoredPricing(raw: unknown): ModelPricing | undefined {
  const base = parseStoredPricingTier(raw);
  if (!base) return undefined;
  const over200k = parseStoredPricingTier(asRecord(raw)?.contextOver200k);
  return {
    ...base,
    ...(over200k ? { contextOver200k: over200k } : {}),
  };
}

function parseInputModalities(raw: unknown): {
  imageInput?: boolean;
  inputModalities?: InputModalities;
} {
  const modalities = asRecord(raw);
  const input = modalities?.input;
  if (!Array.isArray(input)) return {};
  const set = new Set(
    input
      .filter((entry): entry is string => typeof entry === 'string')
      .map((entry) => entry.trim().toLowerCase()),
  );
  if (set.size === 0) return {};
  const inputModalities: InputModalities = {
    ...(set.has('image') ? { image: true } : {}),
    ...(set.has('pdf') || set.has('file') ? { pdf: true } : {}),
    ...(set.has('audio') ? { audio: true } : {}),
    ...(set.has('video') ? { video: true } : {}),
  };
  return {
    imageInput: set.has('image'),
    ...(Object.keys(inputModalities).length > 0 ? { inputModalities } : {}),
  };
}

export function projectModelsDevApiPayload(
  raw: unknown,
  fetchedAt: number,
  etag?: string,
): ModelsDevIndex | undefined {
  const root = asRecord(raw);
  if (!root) return undefined;
  const providers: Record<string, ModelsDevProviderEntry> = {};
  for (const [providerKey, rawProvider] of Object.entries(root)) {
    const providerObj = asRecord(rawProvider);
    const rawModels = asRecord(providerObj?.models);
    if (!providerObj || !rawModels) continue;
    const models: Record<string, ModelsDevModelEntry> = {};
    for (const [modelKey, rawModel] of Object.entries(rawModels)) {
      const modelObj = asRecord(rawModel);
      const limit = asRecord(modelObj?.limit);
      if (!modelObj || !limit) continue;
      const context = asPositiveInt(limit.context);
      const input = asPositiveInt(limit.input);
      const effectiveContext =
        context !== undefined && input !== undefined
          ? Math.min(context, input)
          : (input ?? context);
      if (effectiveContext === undefined) continue;
      const maxOutputTokens = asPositiveInt(limit.output);
      const id = asString(modelObj.id) ?? modelKey;
      const { imageInput, inputModalities } = parseInputModalities(modelObj.modalities);
      const pricing = parseApiPricing(modelObj.cost);
      models[id] = {
        contextWindow: effectiveContext,
        ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
        ...(typeof modelObj.reasoning === 'boolean' ? { reasoning: modelObj.reasoning } : {}),
        ...(typeof modelObj.tool_call === 'boolean' ? { toolCalling: modelObj.tool_call } : {}),
        ...(imageInput !== undefined ? { imageInput } : {}),
        ...(inputModalities ? { inputModalities } : {}),
        ...(pricing ? { pricing } : {}),
      };
    }
    if (Object.keys(models).length > 0) {
      const api = asString(providerObj.api);
      providers[providerKey] = { ...(api ? { api } : {}), models };
    }
  }
  if (Object.keys(providers).length === 0) return undefined;
  return {
    version: MODELS_DEV_INDEX_VERSION,
    fetchedAt,
    ...(etag ? { etag } : {}),
    providers,
  };
}

export function parseStoredModelsDevIndex(raw: unknown): ModelsDevIndex | undefined {
  const obj = asRecord(raw);
  if (!obj || obj.version !== MODELS_DEV_INDEX_VERSION) return undefined;
  const fetchedAt =
    typeof obj.fetchedAt === 'number' && Number.isFinite(obj.fetchedAt) ? obj.fetchedAt : undefined;
  const rawProviders = asRecord(obj.providers);
  if (fetchedAt === undefined || !rawProviders) return undefined;
  const providers: Record<string, ModelsDevProviderEntry> = {};
  for (const [key, value] of Object.entries(rawProviders)) {
    const providerObj = asRecord(value);
    const rawModels = asRecord(providerObj?.models);
    if (!providerObj || !rawModels) continue;
    const models: Record<string, ModelsDevModelEntry> = {};
    for (const [modelId, rawModel] of Object.entries(rawModels)) {
      const modelObj = asRecord(rawModel);
      const contextWindow = asPositiveInt(modelObj?.contextWindow);
      if (!modelObj || contextWindow === undefined) continue;
      const maxOutputTokens = asPositiveInt(modelObj.maxOutputTokens);
      const rawModalities = asRecord(modelObj.inputModalities);
      const inputModalities = rawModalities
        ? {
            ...(rawModalities.image === true ? { image: true } : {}),
            ...(rawModalities.pdf === true ? { pdf: true } : {}),
            ...(rawModalities.audio === true ? { audio: true } : {}),
            ...(rawModalities.video === true ? { video: true } : {}),
          }
        : undefined;
      const pricing = parseStoredPricing(modelObj.pricing);
      models[modelId] = {
        contextWindow,
        ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
        ...(typeof modelObj.reasoning === 'boolean' ? { reasoning: modelObj.reasoning } : {}),
        ...(typeof modelObj.toolCalling === 'boolean' ? { toolCalling: modelObj.toolCalling } : {}),
        ...(typeof modelObj.imageInput === 'boolean' ? { imageInput: modelObj.imageInput } : {}),
        ...(inputModalities && Object.keys(inputModalities).length > 0 ? { inputModalities } : {}),
        ...(pricing ? { pricing } : {}),
      };
    }
    if (Object.keys(models).length > 0) {
      const api = asString(providerObj.api);
      providers[key] = { ...(api ? { api } : {}), models };
    }
  }
  if (Object.keys(providers).length === 0) return undefined;
  return {
    version: MODELS_DEV_INDEX_VERSION,
    fetchedAt,
    ...(asString(obj.etag) ? { etag: asString(obj.etag) } : {}),
    providers,
  };
}

function toModelCapabilities(entry: ModelsDevModelEntry): ModelCapabilities {
  return {
    contextWindow: entry.contextWindow,
    contextWindowSource: 'models-dev',
    ...(entry.maxOutputTokens !== undefined ? { maxOutputTokens: entry.maxOutputTokens } : {}),
    ...(entry.reasoning !== undefined ? { reasoning: entry.reasoning } : {}),
    ...(entry.toolCalling !== undefined ? { toolCalling: entry.toolCalling } : {}),
    ...(entry.imageInput !== undefined ? { imageInput: entry.imageInput } : {}),
    ...(entry.inputModalities ? { inputModalities: entry.inputModalities } : {}),
    ...(entry.pricing ? { pricing: entry.pricing } : {}),
  };
}

function buildModelAliasCandidates(modelId: string): string[] {
  const candidates: string[] = [];
  const push = (id: string) => {
    const trimmed = id.trim();
    if (trimmed && trimmed !== modelId && !candidates.includes(trimmed)) {
      candidates.push(trimmed);
    }
  };
  // Strip dated / preview / experimental / latest release suffixes (e.g. -20250929, -preview-06-05, -latest).
  const stripped = modelId.replace(
    /(?:-(?:preview|exp)(?:-\d{2,4}(?:-\d{2}(?:-\d{2})?)?)?|-latest|-\d{8}|-\d{4}-\d{2}-\d{2})$/iu,
    '',
  );
  push(stripped);
  // Versioned Gemini codename aliases (e.g. gemini-4-helium -> gemini-helium),
  // excluding generic cross-generation tier names (pro, flash, flash-lite, ultra, nano, thinking, exp).
  const GENERIC_GEMINI_TIERS = /^(?:pro|flash|flash-lite|ultra|nano|thinking|exp)(?:$|-)/iu;
  for (const base of [modelId, stripped]) {
    const geminiCodename = base.match(/^gemini-\d+(?:\.\d+)?-([a-z][a-z0-9-]*)$/iu);
    const suffix = geminiCodename?.[1];
    if (suffix && !GENERIC_GEMINI_TIERS.test(suffix)) {
      push(`gemini-${suffix}`);
    }
  }
  return candidates;
}

function findExactModelInProvider(
  provider: ModelsDevProviderEntry,
  modelId: string,
): ModelsDevModelEntry | undefined {
  const exact = provider.models[modelId];
  if (exact) return exact;
  const lower = modelId.toLowerCase();
  for (const [id, entry] of Object.entries(provider.models)) {
    if (id.toLowerCase() === lower) return entry;
  }
  return undefined;
}

function findModelInProvider(
  provider: ModelsDevProviderEntry | undefined,
  modelId: string,
): ModelsDevModelEntry | undefined {
  if (!provider) return undefined;
  return findExactModelInProvider(provider, modelId);
}

function findAliasedModelInProvider(
  provider: ModelsDevProviderEntry | undefined,
  modelId: string,
): ModelsDevModelEntry | undefined {
  if (!provider) return undefined;
  for (const alias of buildModelAliasCandidates(modelId)) {
    const matched = findExactModelInProvider(provider, alias);
    if (matched) return matched;
  }
  return undefined;
}

function rankProvidersForQuery(
  index: ModelsDevIndex,
  query: ModelsDevLookupQuery,
): { candidates: string[]; allowGlobalProxyScan: boolean } {
  const candidates: string[] = [];
  const push = (id: string) => {
    if (index.providers[id] && !candidates.includes(id)) candidates.push(id);
  };

  let isLoopback = false;
  let parsedUrl: URL | undefined;
  if (query.baseUrl) {
    try {
      parsedUrl = new URL(query.baseUrl);
      isLoopback = isLoopbackHostname(parsedUrl.hostname);
    } catch {
      parsedUrl = undefined;
    }
  }

  const catalogMatches = resolveCatalogModelsDevIds({
    providerId: query.providerId,
    host: parsedUrl && !isLoopback ? parsedUrl.hostname : undefined,
    pathname: parsedUrl && !isLoopback ? parsedUrl.pathname : undefined,
  });
  for (const id of catalogMatches) push(id);

  if (parsedUrl && !isLoopback) {
    const host = parsedUrl.hostname.toLowerCase();
    const path = parsedUrl.pathname.toLowerCase();
    const urlMatched: { id: string; score: number }[] = [];
    for (const [id, entry] of Object.entries(index.providers)) {
      if (!entry.api) continue;
      try {
        const apiUrl = new URL(entry.api);
        if (apiUrl.hostname.toLowerCase() !== host) continue;
        const apiPath = apiUrl.pathname.replace(/\/+$/u, '').toLowerCase();
        const reqPath = path.replace(/\/+$/u, '');
        const score = reqPath === apiPath ? 100 : reqPath.startsWith(apiPath) ? 80 : 50;
        urlMatched.push({ id, score });
      } catch {
        continue;
      }
    }
    urlMatched.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    for (const item of urlMatched) push(item.id);
  }

  if (query.providerId) {
    push(query.providerId.trim().toLowerCase());
  }

  if (candidates.length === 0 && query.protocol) {
    if (query.protocol === 'google-gemini') push('google');
    else if (query.protocol === 'deepseek') push('deepseek');
    else if (query.protocol === 'openai-responses') push('openai');
  }

  return {
    candidates,
    allowGlobalProxyScan: isLoopback || candidates.length === 0,
  };
}

export function lookupModelsDevIndex(
  index: ModelsDevIndex,
  query: ModelsDevLookupQuery,
): ModelCapabilities | undefined {
  const withoutPrefix = stripModelRoutingPrefix(query.modelId);
  const { baseId } = parseContextWindowSuffix(withoutPrefix);
  if (!baseId) return undefined;

  const { candidates, allowGlobalProxyScan } = rankProvidersForQuery(index, query);
  for (const providerKey of candidates) {
    const matched = findModelInProvider(index.providers[providerKey], baseId);
    if (matched) return toModelCapabilities(matched);
  }
  // OpenRouter indexes models under "<vendor>/<modelId>" and often lists aliases (e.g. google/gemini-4-helium)
  // that omit or differ from the upstream provider's canonical key in models.dev.
  if (index.providers.openrouter && !baseId.includes('/')) {
    for (const providerKey of candidates) {
      const aliased = findModelInProvider(index.providers.openrouter, `${providerKey}/${baseId}`);
      if (aliased) return toModelCapabilities(aliased);
    }
  }
  // Normalized alias match (dated/preview suffixes & versioned Gemini codenames) within ranked providers.
  for (const providerKey of candidates) {
    const normalized = findAliasedModelInProvider(index.providers[providerKey], baseId);
    if (normalized) return toModelCapabilities(normalized);
  }
  if (index.providers.openrouter && !baseId.includes('/')) {
    const aliases = buildModelAliasCandidates(baseId);
    for (const providerKey of candidates) {
      for (const alias of aliases) {
        const aliased = findModelInProvider(index.providers.openrouter, `${providerKey}/${alias}`);
        if (aliased) return toModelCapabilities(aliased);
      }
    }
  }

  const slash = baseId.indexOf('/');
  if (slash > 0) {
    const vendorPart = baseId.slice(0, slash).toLowerCase();
    const barePart = baseId.slice(slash + 1);
    const openRouterHit = findModelInProvider(index.providers.openrouter, baseId);
    if (openRouterHit) return toModelCapabilities(openRouterHit);
    const vendorHit = findModelInProvider(index.providers[vendorPart], barePart);
    if (vendorHit) return toModelCapabilities(vendorHit);
  }

  if (!allowGlobalProxyScan) return undefined;

  let conservativeMatch: ModelsDevModelEntry | undefined;
  for (const providerKey of CANONICAL_PROXY_PROVIDERS) {
    const hit = findModelInProvider(index.providers[providerKey], baseId);
    if (!hit) continue;
    if (!conservativeMatch || hit.contextWindow < conservativeMatch.contextWindow) {
      conservativeMatch = hit;
    }
  }
  return conservativeMatch ? toModelCapabilities(conservativeMatch) : undefined;
}

/**
 * Lists model IDs from the highest-ranked matching models.dev provider.
 * Only the first non-empty ranked provider is used so that fallback providers
 * with different naming schemes (e.g. standard API dated IDs) are not mixed in.
 */
export function listModelsDevModelIds(index: ModelsDevIndex, query: ModelsDevListQuery): string[] {
  const { candidates } = rankProvidersForQuery(index, {
    ...query,
    modelId: '',
  });
  for (const providerKey of candidates) {
    const provider = index.providers[providerKey];
    if (!provider) continue;
    const ids = Object.keys(provider.models);
    if (ids.length > 0) return ids.sort((a, b) => a.localeCompare(b));
  }
  return [];
}
