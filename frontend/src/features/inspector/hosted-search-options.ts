/**
 * @file 构建联网搜索「托管搜索提供商/模型」下拉选项，保持设置卡片为纯渲染消费者。
 * @implementation 将服务端下发的可用 Provider 条目与模型目录映射为含「自动」首项的单选选项，能力过滤由服务端 listHostedSearchProviders 负责，前端不复制厂商判断。
 * @updated 2026-12-04T01:40:00+08:00
 */
import type { HostedSearchProviderEntry } from '@/api/types';
import type { GatewayModelCatalog, ProviderEndpoint } from '@shared/types';

type CatalogModel = GatewayModelCatalog['models'][number];

// Radix Select rejects empty-string item values, so the automatic choice uses a sentinel.
export const AUTO_HOSTED_PROVIDER_VALUE = '__auto__';
export const AUTO_HOSTED_MODEL_VALUE = '__auto_model__';

export interface HostedSearchOption {
  value: string;
  label: string;
}

export interface HostedSearchModelOption {
  value: string;
  label: string;
  providerId: string;
  providerName: string;
}

export function buildHostedSearchOptions(
  entries: readonly HostedSearchProviderEntry[],
  autoLabel: string,
): HostedSearchOption[] {
  return [
    { value: AUTO_HOSTED_PROVIDER_VALUE, label: autoLabel },
    ...entries.map((entry) => ({
      value: entry.id,
      label: `${entry.name} (${entry.id})`,
    })),
  ];
}

/**
 * Builds selectable hosted-search models from the discovered catalog, backfilled with the static
 * model lists configured on eligible providers (e.g. static-discovery Anthropic endpoints whose
 * models never hit a discovery API). Deduplicates by provider + model id.
 */
export function buildHostedSearchModelOptions(
  catalogModels: readonly CatalogModel[],
  eligibleProviders: readonly HostedSearchProviderEntry[],
  providerConfigs: readonly ProviderEndpoint[],
): HostedSearchModelOption[] {
  const eligibleIds = new Set(eligibleProviders.map((entry) => entry.id));
  const providerName = new Map(eligibleProviders.map((entry) => [entry.id, entry.name]));
  const options: HostedSearchModelOption[] = [];
  const seen = new Set<string>();

  const push = (providerId: string, modelId: string, label?: string) => {
    const key = `${providerId}:${modelId}`;
    if (seen.has(key)) return;
    seen.add(key);
    options.push({
      value: modelId,
      label: label ?? modelId,
      providerId,
      providerName: providerName.get(providerId) ?? providerId,
    });
  };

  for (const model of catalogModels) {
    if (!model.providerId || !eligibleIds.has(model.providerId)) continue;
    push(model.providerId, model.id, model.displayName);
  }

  for (const provider of providerConfigs) {
    if (!eligibleIds.has(provider.id)) continue;
    for (const modelId of provider.models ?? []) {
      const trimmed = modelId.trim();
      if (trimmed) push(provider.id, trimmed);
    }
  }

  return options;
}
