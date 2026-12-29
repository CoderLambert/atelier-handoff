/**
 * @file 聚合当前会话的累计 Token、思考 Token、费用估算并提供紧凑额度格式化。
 * @implementation 纯函数汇总 snapshot.runs 中的 Run.usage，优先采用自定义配置或 models.dev 校准费用并在缺失时回退至 SDK 估算，输出可供输入框右下角额度条与速览卡复用的稳定格式。
 * @updated 2026-12-29T00:58:00-08:00
 */
import type { Run } from '@shared/types';

export type SessionPricingSource =
  | 'config'
  | 'models-dev'
  | 'calibrated-mixed'
  | 'sdk'
  | 'mixed'
  | 'none';

export interface SessionUsageSummary {
  runCount: number;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheCreationTokens: number | null;
  reasoningTokens: number | null;
  totalTokens: number | null;
  estimateUsd: number | null;
  hasUnknownPricing: boolean;
  pricingSource: SessionPricingSource;
}

function addCount(current: number | null, value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return current;
  return (current ?? 0) + value;
}

function validUsd(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

export function aggregateSessionUsage(
  runs: readonly Pick<Run, 'usage'>[],
): SessionUsageSummary | undefined {
  let runCount = 0;
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  let cacheReadTokens: number | null = null;
  let cacheCreationTokens: number | null = null;
  let reasoningTokens: number | null = null;
  let estimateUsd: number | null = null;
  let configCount = 0;
  let modelsDevCount = 0;
  let sdkFallbackCount = 0;

  for (const run of runs) {
    const usage = run.usage;
    if (!usage) continue;
    const hasCount =
      usage.inputTokens !== null ||
      usage.outputTokens !== null ||
      usage.cacheReadTokens !== null ||
      usage.cacheCreationTokens !== null;
    const isCalibratedBasis =
      usage.pricingBasis === 'config' || usage.pricingBasis === 'models-dev';
    const calibratedCost = isCalibratedBasis ? validUsd(usage.costEstimateUsd) : null;
    const fallbackCost = calibratedCost === null ? validUsd(usage.sdkEstimateUsd) : null;
    const chosenCost = calibratedCost ?? fallbackCost;
    if (!hasCount && chosenCost === null) continue;

    runCount += 1;
    inputTokens = addCount(inputTokens, usage.inputTokens);
    outputTokens = addCount(outputTokens, usage.outputTokens);
    cacheReadTokens = addCount(cacheReadTokens, usage.cacheReadTokens);
    cacheCreationTokens = addCount(cacheCreationTokens, usage.cacheCreationTokens);
    reasoningTokens = addCount(reasoningTokens, usage.reasoningTokens);
    if (calibratedCost !== null) {
      estimateUsd = (estimateUsd ?? 0) + calibratedCost;
      if (usage.pricingBasis === 'config') configCount += 1;
      else modelsDevCount += 1;
    } else if (fallbackCost !== null) {
      estimateUsd = (estimateUsd ?? 0) + fallbackCost;
      sdkFallbackCount += 1;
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
  const calibratedCount = configCount + modelsDevCount;
  const pricingSource: SessionPricingSource =
    calibratedCount > 0 && sdkFallbackCount > 0
      ? 'mixed'
      : configCount > 0 && modelsDevCount > 0
        ? 'calibrated-mixed'
        : configCount > 0
          ? 'config'
          : modelsDevCount > 0
            ? 'models-dev'
            : sdkFallbackCount > 0
              ? 'sdk'
              : 'none';

  return {
    runCount,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheCreationTokens,
    reasoningTokens,
    totalTokens,
    estimateUsd,
    hasUnknownPricing: sdkFallbackCount > 0,
    pricingSource,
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

export function formatEstimateUsd(usd: number, options?: { calibrated?: boolean }): string | null {
  if (!Number.isFinite(usd) || usd < 0) return null;
  const prefix = options?.calibrated ? '$' : '~$';
  if (usd === 0) return `${prefix}0.00`;
  if (usd < 0.01) return '<$0.01';
  return `${prefix}${usd.toFixed(2)}`;
}

export function formatQuotaPercent(ratio: number): string {
  return `${Math.round(Math.max(0, ratio) * 100)}%`;
}
