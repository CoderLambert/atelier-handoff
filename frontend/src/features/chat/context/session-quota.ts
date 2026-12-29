/**
 * @file 聚合当前会话的累计 Token、参考费用并提供紧凑额度格式化。
 * @implementation 纯函数汇总 snapshot.runs 中的 Run.usage，输出可供输入框右下角额度条与速览卡复用的稳定格式。
 * @updated 2026-12-29T00:26:00-08:00
 */
import type { Run } from '@shared/types';

export interface SessionUsageSummary {
  runCount: number;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheCreationTokens: number | null;
  totalTokens: number | null;
  estimateUsd: number | null;
  hasUnknownPricing: boolean;
}

function addCount(current: number | null, value: number | null): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return current;
  return (current ?? 0) + value;
}

export function aggregateSessionUsage(
  runs: readonly Pick<Run, 'usage'>[],
): SessionUsageSummary | undefined {
  let runCount = 0;
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  let cacheReadTokens: number | null = null;
  let cacheCreationTokens: number | null = null;
  let estimateUsd: number | null = null;
  let hasUnknownPricing = false;

  for (const run of runs) {
    const usage = run.usage;
    if (!usage) continue;
    const hasCount =
      usage.inputTokens !== null ||
      usage.outputTokens !== null ||
      usage.cacheReadTokens !== null ||
      usage.cacheCreationTokens !== null;
    const hasCost =
      typeof usage.sdkEstimateUsd === 'number' &&
      Number.isFinite(usage.sdkEstimateUsd) &&
      usage.sdkEstimateUsd >= 0;
    if (!hasCount && !hasCost) continue;

    runCount += 1;
    inputTokens = addCount(inputTokens, usage.inputTokens);
    outputTokens = addCount(outputTokens, usage.outputTokens);
    cacheReadTokens = addCount(cacheReadTokens, usage.cacheReadTokens);
    cacheCreationTokens = addCount(cacheCreationTokens, usage.cacheCreationTokens);
    if (hasCost && usage.sdkEstimateUsd !== null) {
      estimateUsd = (estimateUsd ?? 0) + usage.sdkEstimateUsd;
      if (usage.pricingBasis === 'unknown') hasUnknownPricing = true;
    }
  }

  if (runCount === 0) return undefined;

  const hasAnyToken =
    inputTokens !== null ||
    outputTokens !== null ||
    cacheReadTokens !== null ||
    cacheCreationTokens !== null;
  const totalTokens = hasAnyToken
    ? (inputTokens ?? 0) + (outputTokens ?? 0) + (cacheReadTokens ?? 0) + (cacheCreationTokens ?? 0)
    : null;

  return {
    runCount,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheCreationTokens,
    totalTokens,
    estimateUsd,
    hasUnknownPricing,
  };
}

export function formatCompactTokens(tokens: number): string {
  const safe = Math.max(0, Math.round(tokens));
  if (safe < 1000) return String(safe);
  if (safe < 99_950) {
    return `${(safe / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  if (safe < 999_500) {
    return `${Math.round(safe / 1000)}K`;
  }
  return `${(safe / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
}

export function formatEstimateUsd(usd: number): string | null {
  if (!Number.isFinite(usd) || usd < 0) return null;
  if (usd === 0) return '~$0.00';
  if (usd < 0.01) return '<$0.01';
  return `~$${usd.toFixed(2)}`;
}

export function formatQuotaPercent(ratio: number): string {
  return `${Math.round(Math.max(0, ratio) * 100)}%`;
}
