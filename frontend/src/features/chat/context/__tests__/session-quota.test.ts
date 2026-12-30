/**
 * @file 验证会话额度聚合与紧凑格式化逻辑。
 * @implementation 覆盖空会话、多轮费用与 Token 累加、null 降级、K/M 紧凑格式及极小费用阈值边界。
 * @updated 2026-12-29T00:58:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Usage } from '@shared/types';
import {
  aggregateSessionUsage,
  formatCompactTokens,
  formatEstimateUsd,
  formatQuotaPercent,
} from '../session-quota';

function makeUsage(overrides: Partial<Usage> = {}): Usage {
  return {
    model: 'claude-sonnet',
    inputTokens: 1000,
    outputTokens: 200,
    cacheReadTokens: 8000,
    cacheCreationTokens: 500,
    sdkEstimateUsd: 0.03,
    costEstimateUsd: null,
    pricingBasis: 'unknown',
    complete: true,
    ...overrides,
  };
}

test('aggregateSessionUsage returns undefined for empty runs or runs without measured metrics', () => {
  assert.equal(aggregateSessionUsage([]), undefined);
  assert.equal(aggregateSessionUsage([{ usage: null }]), undefined);
  assert.equal(
    aggregateSessionUsage([
      {
        usage: makeUsage({
          inputTokens: null,
          outputTokens: null,
          cacheReadTokens: null,
          cacheCreationTokens: null,
          sdkEstimateUsd: null,
        }),
      },
    ]),
    undefined,
  );
});

test('aggregateSessionUsage sums tokens, cost, and run count across multiple runs', () => {
  const result = aggregateSessionUsage([
    {
      usage: makeUsage({
        inputTokens: 1000,
        outputTokens: 200,
        cacheReadTokens: 8000,
        cacheCreationTokens: 500,
        sdkEstimateUsd: 0.03,
      }),
    },
    { usage: null },
    {
      usage: makeUsage({
        inputTokens: 2500,
        outputTokens: 600,
        cacheReadTokens: 12000,
        cacheCreationTokens: 0,
        sdkEstimateUsd: 0.05,
      }),
    },
  ]);
  assert.ok(result);
  assert.equal(result.runCount, 2);
  assert.equal(result.inputTokens, 3500);
  assert.equal(result.outputTokens, 800);
  assert.equal(result.cacheReadTokens, 20000);
  assert.equal(result.cacheCreationTokens, 500);
  assert.equal(result.totalTokens, 24800);
  assert.ok(result.estimateUsd !== null && Math.abs(result.estimateUsd - 0.08) < 1e-9);
  assert.equal(result.hasUnknownPricing, true);
});

test('aggregateSessionUsage degrades gracefully when cost or cache fields are null', () => {
  const result = aggregateSessionUsage([
    {
      usage: makeUsage({
        inputTokens: 1200,
        outputTokens: 300,
        cacheReadTokens: null,
        cacheCreationTokens: null,
        sdkEstimateUsd: null,
      }),
    },
  ]);
  assert.ok(result);
  assert.equal(result.runCount, 1);
  assert.equal(result.inputTokens, 1200);
  assert.equal(result.outputTokens, 300);
  assert.equal(result.cacheReadTokens, null);
  assert.equal(result.cacheCreationTokens, null);
  assert.equal(result.totalTokens, 1500);
  assert.equal(result.estimateUsd, null);
  assert.equal(result.hasUnknownPricing, false);
});

test('formatCompactTokens formats small, K, and M counts concisely', () => {
  assert.equal(formatCompactTokens(0), '0');
  assert.equal(formatCompactTokens(850), '850');
  assert.equal(formatCompactTokens(1000), '1K');
  assert.equal(formatCompactTokens(12400), '12.4K');
  assert.equal(formatCompactTokens(37455), '37.5K');
  assert.equal(formatCompactTokens(99950), '100K');
  assert.equal(formatCompactTokens(148000), '148K');
  assert.equal(formatCompactTokens(999500), '1M');
  assert.equal(formatCompactTokens(1000000), '1M');
  assert.equal(formatCompactTokens(1250000), '1.3M');
});

test('formatEstimateUsd handles zero, sub-cent, normal, and invalid values', () => {
  assert.equal(formatEstimateUsd(0), '~$0.00');
  assert.equal(formatEstimateUsd(0.004), '<$0.01');
  assert.equal(formatEstimateUsd(0.0099), '<$0.01');
  assert.equal(formatEstimateUsd(0.08), '~$0.08');
  assert.equal(formatEstimateUsd(1.236), '~$1.24');
  assert.equal(formatEstimateUsd(-1), null);
  assert.equal(formatEstimateUsd(Number.NaN), null);
});

test('formatQuotaPercent clamps negatives and rounds to integer percent', () => {
  assert.equal(formatQuotaPercent(-0.1), '0%');
  assert.equal(formatQuotaPercent(0.037455), '4%');
  assert.equal(formatQuotaPercent(0.742), '74%');
  assert.equal(formatQuotaPercent(1), '100%');
});

test('aggregateSessionUsage ignores negative, NaN, and Infinity values and supports cost-only runs', () => {
  const costOnly = aggregateSessionUsage([
    {
      usage: makeUsage({
        inputTokens: null,
        outputTokens: null,
        cacheReadTokens: null,
        cacheCreationTokens: null,
        sdkEstimateUsd: 0.04,
      }),
    },
  ]);
  assert.ok(costOnly);
  assert.equal(costOnly.runCount, 1);
  assert.equal(costOnly.totalTokens, null);
  assert.equal(costOnly.estimateUsd, 0.04);

  const sanitized = aggregateSessionUsage([
    {
      usage: makeUsage({
        inputTokens: -50,
        outputTokens: Number.NaN,
        cacheReadTokens: Number.POSITIVE_INFINITY,
        cacheCreationTokens: 100,
        sdkEstimateUsd: Number.NaN,
      }),
    },
  ]);
  assert.ok(sanitized);
  assert.equal(sanitized.inputTokens, null);
  assert.equal(sanitized.outputTokens, null);
  assert.equal(sanitized.cacheReadTokens, null);
  assert.equal(sanitized.cacheCreationTokens, 100);
  assert.equal(sanitized.totalTokens, 100);
  assert.equal(sanitized.estimateUsd, null);
  assert.equal(sanitized.hasUnknownPricing, false);
});

test('aggregateSessionUsage prefers models-dev costEstimateUsd over sdkEstimateUsd and tracks pricingSource', () => {
  const calibrated = aggregateSessionUsage([
    {
      usage: makeUsage({
        sdkEstimateUsd: 0.25,
        costEstimateUsd: 0.08,
        pricingBasis: 'models-dev',
      }),
    },
    {
      usage: makeUsage({
        sdkEstimateUsd: 0.12,
        costEstimateUsd: 0.04,
        pricingBasis: 'models-dev',
      }),
    },
  ]);
  assert.ok(calibrated);
  assert.ok(calibrated.estimateUsd !== null && Math.abs(calibrated.estimateUsd - 0.12) < 1e-9);
  assert.equal(calibrated.hasUnknownPricing, false);
  assert.equal(calibrated.pricingSource, 'models-dev');

  const mixed = aggregateSessionUsage([
    {
      usage: makeUsage({
        sdkEstimateUsd: 0.25,
        costEstimateUsd: 0.08,
        pricingBasis: 'models-dev',
      }),
    },
    {
      usage: makeUsage({
        sdkEstimateUsd: 0.05,
        costEstimateUsd: null,
        pricingBasis: 'unknown',
      }),
    },
  ]);
  assert.ok(mixed);
  assert.ok(mixed.estimateUsd !== null && Math.abs(mixed.estimateUsd - 0.13) < 1e-9);
  assert.equal(mixed.hasUnknownPricing, true);
  assert.equal(mixed.pricingSource, 'mixed');
});

test('formatEstimateUsd omits tilde when calibrated via models-dev', () => {
  assert.equal(formatEstimateUsd(0.08, { calibrated: true }), '$0.08');
  assert.equal(formatEstimateUsd(0, { calibrated: true }), '$0.00');
  assert.equal(formatEstimateUsd(0.004, { calibrated: true }), '<$0.01');
});

test('aggregateSessionUsage supports config pricing override and sums reasoningTokens', () => {
  const result = aggregateSessionUsage([
    {
      usage: makeUsage({
        outputTokens: 3000,
        reasoningTokens: 1200,
        sdkEstimateUsd: 0.4,
        costEstimateUsd: 0.06,
        pricingBasis: 'config',
      }),
    },
    {
      usage: makeUsage({
        outputTokens: 2000,
        reasoningTokens: 800,
        sdkEstimateUsd: 0.2,
        costEstimateUsd: 0.04,
        pricingBasis: 'config',
      }),
    },
  ]);
  assert.ok(result);
  assert.equal(result.pricingSource, 'config');
  assert.equal(result.hasUnknownPricing, false);
  assert.equal(result.reasoningTokens, 2000);
  assert.ok(result.estimateUsd !== null && Math.abs(result.estimateUsd - 0.1) < 1e-9);
});

test('aggregateSessionUsage classifies mixed config and models-dev runs as calibrated-mixed', () => {
  const result = aggregateSessionUsage([
    {
      usage: makeUsage({
        costEstimateUsd: 0.06,
        pricingBasis: 'config',
      }),
    },
    {
      usage: makeUsage({
        costEstimateUsd: 0.04,
        pricingBasis: 'models-dev',
      }),
    },
  ]);
  assert.ok(result);
  assert.equal(result.pricingSource, 'calibrated-mixed');
  assert.equal(result.hasUnknownPricing, false);
  assert.ok(result.estimateUsd !== null && Math.abs(result.estimateUsd - 0.1) < 1e-9);
});
