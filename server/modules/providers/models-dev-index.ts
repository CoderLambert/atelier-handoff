/**
 * @file 提供 models.dev 目录投影、索引反序列化与按端点/模型 ID 的纯查询逻辑。
 * @implementation 从 models.dev 原始负载裁剪出精简上下文与能力索引，按端点主机/路径及提供方 ID 排序匹配；本地代理端点采用精确 ID 的保守最小值策略。
 * @updated 2026-12-05T01:14:00+08:00
 */
import {
  isLoopbackHostname,
  parseContextWindowSuffix,
  stripModelRoutingPrefix,
  type InputModalities,
  type ModelCapabilities,
  type ProviderProtocol,
} from '#shared/types.js';

export const MODELS_DEV_INDEX_VERSION = 1;

export interface ModelsDevModelEntry {
  contextWindow: number;
  maxOutputTokens?: number;
  reasoning?: boolean;
  toolCalling?: boolean;
  imageInput?: boolean;
  inputModalities?: InputModalities;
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

const HOST_TO_PROVIDER_CANDIDATES: readonly {
  hostPattern: RegExp;
  planPathPattern?: RegExp;
  planProviders?: readonly string[];
  providers: readonly string[];
}[] = [
  {
    hostPattern: /(?:^|\.)volces\.com$/iu,
    planPathPattern: /\/(?:plan|coding)(?:\/|$)/iu,
    planProviders: ['volcengine-coding-plan', 'volcengine'],
    providers: ['volcengine', 'volcengine-coding-plan'],
  },
  {
    hostPattern: /(?:^|\.)bigmodel\.cn$/iu,
    planPathPattern: /\/(?:coding|anthropic)(?:\/|$)/iu,
    planProviders: ['zhipuai-coding-plan', 'zhipuai'],
    providers: ['zhipuai', 'zhipuai-coding-plan'],
  },
  { hostPattern: /(?:^|\.)anthropic\.com$/iu, providers: ['anthropic'] },
  { hostPattern: /(?:^|\.)openai\.com$/iu, providers: ['openai'] },
  { hostPattern: /(?:^|\.)googleapis\.com$/iu, providers: ['google'] },
  { hostPattern: /(?:^|\.)deepseek\.com$/iu, providers: ['deepseek'] },
  { hostPattern: /(?:^|\.)openrouter\.ai$/iu, providers: ['openrouter'] },
  {
    hostPattern: /(?:^|\.)moonshot\.cn$/iu,
    planPathPattern: /\/(?:coding|plan)(?:\/|$)/iu,
    planProviders: ['kimi-code-plan-cn', 'moonshotai-cn', 'moonshotai'],
    providers: ['moonshotai-cn', 'moonshotai'],
  },
  {
    hostPattern: /(?:^|\.)moonshot\.ai$/iu,
    planPathPattern: /\/(?:coding|plan)(?:\/|$)/iu,
    planProviders: ['kimi-code-plan-global', 'moonshotai', 'moonshotai-cn'],
    providers: ['moonshotai', 'moonshotai-cn'],
  },
];

const CANONICAL_PROXY_PROVIDERS = [
  'anthropic',
  'openai',
  'google',
  'deepseek',
  'volcengine-coding-plan',
  'volcengine',
  'zhipuai-coding-plan',
  'zhipuai',
  'moonshotai',
  'moonshotai-cn',
  'xai',
  'mistral',
  'alibaba',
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
      models[id] = {
        contextWindow: effectiveContext,
        ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
        ...(typeof modelObj.reasoning === 'boolean' ? { reasoning: modelObj.reasoning } : {}),
        ...(typeof modelObj.tool_call === 'boolean' ? { toolCalling: modelObj.tool_call } : {}),
        ...(imageInput !== undefined ? { imageInput } : {}),
        ...(inputModalities ? { inputModalities } : {}),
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
      models[modelId] = {
        contextWindow,
        ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
        ...(typeof modelObj.reasoning === 'boolean' ? { reasoning: modelObj.reasoning } : {}),
        ...(typeof modelObj.toolCalling === 'boolean' ? { toolCalling: modelObj.toolCalling } : {}),
        ...(typeof modelObj.imageInput === 'boolean' ? { imageInput: modelObj.imageInput } : {}),
        ...(inputModalities && Object.keys(inputModalities).length > 0 ? { inputModalities } : {}),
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
  };
}

function findModelInProvider(
  provider: ModelsDevProviderEntry | undefined,
  modelId: string,
): ModelsDevModelEntry | undefined {
  if (!provider) return undefined;
  const exact = provider.models[modelId];
  if (exact) return exact;
  const lower = modelId.toLowerCase();
  for (const [id, entry] of Object.entries(provider.models)) {
    if (id.toLowerCase() === lower) return entry;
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

  if (parsedUrl && !isLoopback) {
    const host = parsedUrl.hostname.toLowerCase();
    const path = parsedUrl.pathname.toLowerCase();
    for (const rule of HOST_TO_PROVIDER_CANDIDATES) {
      if (!rule.hostPattern.test(host)) continue;
      const list =
        rule.planPathPattern && rule.planProviders && rule.planPathPattern.test(path)
          ? rule.planProviders
          : rule.providers;
      for (const id of list) push(id);
    }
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
    const normalizedId = query.providerId.trim().toLowerCase();
    push(normalizedId);
    if (normalizedId === 'ark-plan' || normalizedId === 'agent-plan') {
      push('volcengine-coding-plan');
      push('volcengine');
    } else if (normalizedId === 'zhipu') {
      push('zhipuai-coding-plan');
      push('zhipuai');
    } else if (normalizedId === 'gemini' || normalizedId === 'google-gemini') {
      push('google');
    } else if (normalizedId === 'anthropic-custom') {
      push('anthropic');
    }
  }

  if (candidates.length === 0 && query.protocol) {
    if (query.protocol === 'google-gemini') push('google');
    else if (query.protocol === 'deepseek') push('deepseek');
    else if (query.protocol === 'openai-responses') push('openai');
  }

  return { candidates, allowGlobalProxyScan: isLoopback || candidates.length === 0 };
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
