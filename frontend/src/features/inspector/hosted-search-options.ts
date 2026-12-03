/**
 * @file 构建联网搜索「托管搜索提供商」下拉选项，保持设置卡片为纯渲染消费者。
 * @implementation 将服务端下发的可用 Provider 条目映射为含「自动」首项的单选选项，能力过滤由服务端 listHostedSearchProviders 负责，前端不复制厂商判断。
 * @updated 2026-12-03T23:10:00+08:00
 */
import type { HostedSearchProviderEntry } from '@/api/types';

// Radix Select rejects empty-string item values, so the automatic choice uses a sentinel.
export const AUTO_HOSTED_PROVIDER_VALUE = '__auto__';

export interface HostedSearchOption {
  value: string;
  label: string;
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
