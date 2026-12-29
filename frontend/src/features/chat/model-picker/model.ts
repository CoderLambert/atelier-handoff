/**
 * @file 提供模型选择器的数据分组、能力标签派生、关键词筛选与本地使用频次排序。
 * @implementation 结合 CatalogModel.capabilities 与默认 ModelProfile 画像生成统一能力徽章（推理、可关思考、识图、PDF、音视频、上下文窗口）及静态端点模型来源徽章（models.dev / 静态兜底），按服务商分组并支持按本地使用次数优先排序。
 * @updated 2026-12-29T01:26:00-08:00
 */
import { STORAGE_KEYS } from '@/app/storage-keys';
import {
  defaultModelCapabilities,
  parseProviderModelRef,
  type GatewayModelCatalog,
  type ModelCapabilities,
  type ModelPricing,
} from '@shared/types';

export type CatalogModelEntry = GatewayModelCatalog['models'][number];

export type ModelCapabilityBadgeKind =
  | 'reasoning'
  | 'thinkingToggle'
  | 'image'
  | 'pdf'
  | 'media'
  | 'context'
  | 'pricing'
  | 'modelsDev'
  | 'staticFallback';

export interface ModelCapabilityBadge {
  readonly kind: ModelCapabilityBadgeKind;
  readonly label?: string;
  readonly title?: string;
}

export interface ModelProviderGroup {
  readonly id: string;
  readonly label: string;
  readonly count: number;
}

const USAGE_STORAGE_KEY = STORAGE_KEYS.modelUsageCounts;

export function readModelUsageCounts(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage?.getItem(USAGE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        result[key] = Math.floor(value);
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function recordModelUsage(modelId: string): Record<string, number> {
  const counts = readModelUsageCounts();
  const next = { ...counts, [modelId]: (counts[modelId] ?? 0) + 1 };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage?.setItem(USAGE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota or private mode failures.
    }
  }
  return next;
}

export function resolveProviderKey(entry: CatalogModelEntry): string {
  if (entry.source === 'provider') {
    return `provider:${entry.providerId || entry.provider || 'custom'}`;
  }
  if (entry.source === 'magpie') return 'magpie';
  return 'shunt';
}

export function resolveProviderLabel(entry: CatalogModelEntry): string {
  if (entry.source === 'provider') {
    return entry.providerId || entry.provider || 'Provider';
  }
  if (entry.source === 'magpie') return 'Magpie';
  return 'Shunt';
}

export function resolveModelSubtitleProvider(entry: CatalogModelEntry): string {
  if (entry.source === 'provider') {
    return entry.providerId || entry.provider || 'Provider';
  }
  if (entry.source === 'magpie') {
    return entry.provider ? `Magpie · ${entry.provider}` : 'Magpie';
  }
  return entry.provider ? `Shunt · ${entry.provider}` : 'Shunt';
}

export function resolveUpstreamModelId(entry: CatalogModelEntry): string {
  if (entry.source === 'provider' && entry.providerId) {
    const parsed = parseProviderModelRef(entry.id, new Set([entry.providerId]));
    if (parsed) return parsed.upstreamModelId;
  }
  return entry.id.replace(/^magpie:/u, '');
}

export function resolveEffectiveCapabilities(entry: CatalogModelEntry): ModelCapabilities {
  const upstreamId = resolveUpstreamModelId(entry);
  const inferred = defaultModelCapabilities(upstreamId);
  return {
    ...inferred,
    ...entry.capabilities,
    ...(inferred.inputModalities || entry.capabilities?.inputModalities
      ? {
          inputModalities: {
            ...inferred.inputModalities,
            ...entry.capabilities?.inputModalities,
          },
        }
      : {}),
  };
}

export function formatContextWindow(tokens: number | undefined): string | undefined {
  if (!tokens || !Number.isFinite(tokens) || tokens < 100_000) return undefined;
  if (tokens >= 1_000_000) {
    const millions = tokens / 1_000_000;
    return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}M`;
  }
  return `${Math.round(tokens / 1000)}K`;
}

function formatRatePerMillion(rate: number): string {
  if (Number.isInteger(rate)) return `$${rate}`;
  const rounded2 = Number(rate.toFixed(2));
  if (Math.abs(rate - rounded2) < 1e-6) return `$${rate.toFixed(2)}`;
  return `$${Number(rate.toFixed(4))}`;
}

export function formatModelPricingBadge(pricing: ModelPricing | undefined): string | undefined {
  if (!pricing) return undefined;
  const { inputPerMillionUsd: input, outputPerMillionUsd: output } = pricing;
  if (!Number.isFinite(input) || !Number.isFinite(output) || input < 0 || output < 0) {
    return undefined;
  }
  return `${formatRatePerMillion(input)} / ${formatRatePerMillion(output)}`;
}

export function deriveModelCapabilityBadges(entry: CatalogModelEntry): ModelCapabilityBadge[] {
  const caps = resolveEffectiveCapabilities(entry);
  const declared = entry.capabilities;
  const badges: ModelCapabilityBadge[] = [];
  if (caps.reasoning === true) {
    badges.push({ kind: 'reasoning' });
  }
  if (caps.imageInput === true || declared?.inputModalities?.image === true) {
    badges.push({ kind: 'image' });
  }
  if (declared?.inputModalities?.pdf === true) {
    badges.push({ kind: 'pdf' });
  }
  if (declared?.inputModalities?.audio === true || declared?.inputModalities?.video === true) {
    badges.push({ kind: 'media' });
  }
  const ctxLabel = formatContextWindow(declared?.contextWindow);
  if (ctxLabel) {
    badges.push({ kind: 'context', label: ctxLabel });
  }
  const pricing = declared?.pricing;
  const pricingLabel = formatModelPricingBadge(pricing);
  if (pricingLabel && pricing) {
    const cachePart =
      pricing.cacheReadPerMillionUsd !== undefined
        ? ` · cache ${formatRatePerMillion(pricing.cacheReadPerMillionUsd)}`
        : '';
    badges.push({
      kind: 'pricing',
      label: pricingLabel,
      title: `${pricingLabel}${cachePart} / 1M tokens`,
    });
  }
  if (entry.discoveredFrom === 'models-dev') {
    badges.push({ kind: 'modelsDev' });
  } else if (entry.discoveredFrom === 'static') {
    badges.push({ kind: 'staticFallback' });
  }
  return badges;
}

export function buildProviderGroups(models: readonly CatalogModelEntry[]): ModelProviderGroup[] {
  const map = new Map<string, ModelProviderGroup>();
  for (const entry of models) {
    const key = resolveProviderKey(entry);
    const existing = map.get(key);
    if (existing) {
      map.set(key, { ...existing, count: existing.count + 1 });
    } else {
      map.set(key, { id: key, label: resolveProviderLabel(entry), count: 1 });
    }
  }
  return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export function filterAndSortModels(
  models: readonly CatalogModelEntry[],
  options: {
    providerKey: string;
    query: string;
    usageCounts: Readonly<Record<string, number>>;
  },
): CatalogModelEntry[] {
  const normalizedQuery = options.query.trim().toLowerCase();
  const filtered = models.filter((entry) => {
    if (options.providerKey !== 'all' && resolveProviderKey(entry) !== options.providerKey) {
      return false;
    }
    if (!normalizedQuery) return true;
    const caps = resolveEffectiveCapabilities(entry);
    const searchable = [
      entry.displayName ?? '',
      entry.id,
      resolveUpstreamModelId(entry),
      resolveProviderLabel(entry),
      resolveModelSubtitleProvider(entry),
      caps.reasoning ? 'reasoning 推理 思考' : '',
      caps.thinkingControl === 'toggleable' ? 'toggleable 可关思考 思考开关' : '',
      caps.imageInput || caps.inputModalities?.image ? 'vision image 识图 多模态 图片' : '',
      caps.inputModalities?.pdf ? 'pdf 文档' : '',
      caps.inputModalities?.audio || caps.inputModalities?.video ? 'audio video 音视频' : '',
    ]
      .join(' ')
      .toLowerCase();
    return searchable.includes(normalizedQuery);
  });

  return [...filtered].sort((a, b) => {
    const usageDiff = (options.usageCounts[b.id] ?? 0) - (options.usageCounts[a.id] ?? 0);
    if (usageDiff !== 0) return usageDiff;
    return 0;
  });
}

export interface ModelRowMetrics {
  readonly reasoning: boolean;
  readonly image: boolean;
  readonly pdf: boolean;
  readonly media: boolean;
  readonly contextLabel: string | undefined;
  readonly pricingLabel: string | undefined;
  readonly cacheReadLabel: string | undefined;
  readonly discoveredFrom: CatalogModelEntry['discoveredFrom'];
}

export function deriveModelRowMetrics(entry: CatalogModelEntry): ModelRowMetrics {
  const caps = resolveEffectiveCapabilities(entry);
  const declared = entry.capabilities;
  const pricing = declared?.pricing;
  const cacheRead = pricing?.cacheReadPerMillionUsd;
  return {
    reasoning: caps.reasoning === true,
    image: caps.imageInput === true || declared?.inputModalities?.image === true,
    pdf: declared?.inputModalities?.pdf === true,
    media: declared?.inputModalities?.audio === true || declared?.inputModalities?.video === true,
    contextLabel: formatContextWindow(declared?.contextWindow),
    pricingLabel: formatModelPricingBadge(pricing),
    cacheReadLabel:
      cacheRead !== undefined && Number.isFinite(cacheRead) && cacheRead >= 0
        ? formatRatePerMillion(cacheRead)
        : undefined,
    discoveredFrom: entry.discoveredFrom,
  };
}

export function splitRecentAndOtherModels(
  models: readonly CatalogModelEntry[],
  usageCounts: Readonly<Record<string, number>>,
  query: string,
): { recent: CatalogModelEntry[]; rest: CatalogModelEntry[] } {
  if (query.trim().length > 0) {
    return { recent: [], rest: [...models] };
  }
  const recent: CatalogModelEntry[] = [];
  const rest: CatalogModelEntry[] = [];
  for (const entry of models) {
    if ((usageCounts[entry.id] ?? 0) > 0) recent.push(entry);
    else rest.push(entry);
  }
  if (recent.length === 0 || rest.length === 0) {
    return { recent: [], rest: [...models] };
  }
  return { recent, rest };
}
