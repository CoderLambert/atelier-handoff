/**
 * @file 验证基于 models.dev 单价的运行费用计算与阶梯计价逻辑。
 * @implementation 覆盖基础单价、缺失缓存单价回退至输入单价（OpenCode #17121）、超 200K 上下文阶梯定价及错误/缺价降级。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { ModelPricing } from '#shared/types.js';
import {
  calculateModelCostUsd,
  createLiveUsageTracker,
  readRunUsage,
} from '#server/modules/runs/usage.js';

const sonnetPricing: ModelPricing = {
  inputPerMillionUsd: 3,
  outputPerMillionUsd: 15,
  cacheReadPerMillionUsd: 0.3,
  cacheWritePerMillionUsd: 3.75,
  contextOver200k: {
    inputPerMillionUsd: 6,
    outputPerMillionUsd: 22.5,
    cacheReadPerMillionUsd: 0.6,
    cacheWritePerMillionUsd: 7.5,
  },
};

test('calculateModelCostUsd computes input, output, cache read, and cache write costs', () => {
  const cost = calculateModelCostUsd(
    {
      inputTokens: 10_000,
      outputTokens: 2_000,
      cacheReadTokens: 100_000,
      cacheCreationTokens: 4_000,
    },
    sonnetPricing,
  );
  // (10k*3 + 2k*15 + 100k*0.3 + 4k*3.75) / 1e6 = (30k + 30k + 30k + 15k) / 1e6 = 0.105
  assert.ok(cost !== null && Math.abs(cost - 0.105) < 1e-9);
});

test('calculateModelCostUsd falls back to input rate when cache rates are omitted', () => {
  const noCacheDiscount: ModelPricing = {
    inputPerMillionUsd: 0.5,
    outputPerMillionUsd: 2.8,
  };
  const cost = calculateModelCostUsd(
    {
      inputTokens: 100_000,
      outputTokens: 10_000,
      cacheReadTokens: 500_000,
      cacheCreationTokens: 0,
    },
    noCacheDiscount,
  );
  // (600k*0.5 + 10k*2.8) / 1e6 = 0.3 + 0.028 = 0.328
  assert.ok(cost !== null && Math.abs(cost - 0.328) < 1e-9);
});

test('calculateModelCostUsd applies contextOver200k tier when total input context exceeds 200k', () => {
  const over200k = calculateModelCostUsd(
    {
      inputTokens: 10_000,
      outputTokens: 2_000,
      cacheReadTokens: 200_000,
      cacheCreationTokens: 0,
    },
    sonnetPricing,
  );
  // totalInput = 210k > 200k -> (10k*6 + 2k*22.5 + 200k*0.6) / 1e6 = (60k + 45k + 120k) / 1e6 = 0.225
  assert.ok(over200k !== null && Math.abs(over200k - 0.225) < 1e-9);
});

test('readRunUsage sets models-dev pricingBasis when pricing is provided and falls back on missing pricing or error', () => {
  const calibrated = readRunUsage(
    {
      usage: {
        input_tokens: 10_000,
        output_tokens: 2_000,
        cache_read_input_tokens: 100_000,
        cache_creation_input_tokens: 4_000,
      },
      total_cost_usd: 0.25,
      is_error: false,
    },
    'claude-sonnet-4-5',
    0.1,
    sonnetPricing,
  );
  assert.equal(calibrated.usage.pricingBasis, 'models-dev');
  assert.ok(
    calibrated.usage.costEstimateUsd !== null &&
      Math.abs(calibrated.usage.costEstimateUsd - 0.105) < 1e-9,
  );
  assert.ok(
    calibrated.usage.sdkEstimateUsd !== null &&
      Math.abs(calibrated.usage.sdkEstimateUsd - 0.15) < 1e-9,
  );

  const fallback = readRunUsage(
    {
      usage: { input_tokens: 1000, output_tokens: 500 },
      total_cost_usd: 0.05,
      is_error: false,
    },
    'custom-unknown-model',
    0,
  );
  assert.equal(fallback.usage.pricingBasis, 'unknown');
  assert.equal(fallback.usage.costEstimateUsd, null);
  assert.equal(fallback.usage.sdkEstimateUsd, 0.05);
});

test('readRunUsage supports config pricing override and extracts reasoning tokens without double-billing', () => {
  const custom = readRunUsage(
    {
      usage: {
        input_tokens: 10_000,
        output_tokens: 5_000,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
        output_tokens_details: { reasoning_tokens: 2_000 },
      },
      total_cost_usd: 0.99,
      is_error: false,
    },
    'my-proxy:claude-sonnet-4-5',
    0,
    {
      pricing: { inputPerMillionUsd: 1.5, outputPerMillionUsd: 7.5 },
      basis: 'config',
    },
  );
  assert.equal(custom.usage.pricingBasis, 'config');
  assert.equal(custom.usage.reasoningTokens, 2_000);
  // output_tokens (5000) already includes reasoning_tokens (2000): (10k*1.5 + 5k*7.5)/1e6 = 0.0525
  assert.ok(
    custom.usage.costEstimateUsd !== null && Math.abs(custom.usage.costEstimateUsd - 0.0525) < 1e-9,
  );
});

test('createLiveUsageTracker accumulates multi-step usage, tracks reasoning tokens, and computes live cost', () => {
  const tracker = createLiveUsageTracker();
  assert.equal(tracker.hasSamples(), false);

  const changed1 = tracker.record('msg-1', {
    input_tokens: 10_000,
    output_tokens: 500,
    cache_read_input_tokens: 50_000,
  });
  assert.equal(changed1, true);

  // Duplicate same counts for msg-1 should report no change
  const changedDup = tracker.record('msg-1', {
    input_tokens: 10_000,
    output_tokens: 500,
    cache_read_input_tokens: 50_000,
  });
  assert.equal(changedDup, false);

  // Streaming delta updates output_tokens on msg-1
  const changedDelta = tracker.record('msg-1', {
    output_tokens: 1_500,
    reasoning_tokens: 600,
  });
  assert.equal(changedDelta, true);

  // Second tool-use step msg-2
  tracker.record('msg-2', {
    input_tokens: 2_000,
    output_tokens: 500,
    cache_read_input_tokens: 50_000,
    cache_creation_input_tokens: 4_000,
  });

  assert.equal(tracker.hasSamples(), true);
  assert.equal(tracker.turnCount(), 2);

  const snap = tracker.snapshot('claude-sonnet-4-5', {
    pricing: sonnetPricing,
    basis: 'models-dev',
  });
  assert.equal(snap.complete, false);
  assert.equal(snap.inputTokens, 12_000);
  assert.equal(snap.outputTokens, 2_000);
  assert.equal(snap.cacheReadTokens, 100_000);
  assert.equal(snap.cacheCreationTokens, 4_000);
  assert.equal(snap.reasoningTokens, 600);
  assert.equal(snap.pricingBasis, 'models-dev');
  // (12k*3 + 2k*15 + 100k*0.3 + 4k*3.75) / 1e6 = (36k + 30k + 30k + 15k) / 1e6 = 0.111
  assert.ok(snap.costEstimateUsd !== null && Math.abs(snap.costEstimateUsd - 0.111) < 1e-9);
});

test('calculateModelCostUsd enforces exact 200k boundary and active-tier cache fallback', () => {
  const at200k = calculateModelCostUsd(
    { inputTokens: 200_000, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 },
    sonnetPricing,
  );
  // 200k * 3 / 1e6 = 0.60 (base tier)
  assert.ok(at200k !== null && Math.abs(at200k - 0.6) < 1e-9);

  const over200k = calculateModelCostUsd(
    { inputTokens: 200_001, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 },
    sonnetPricing,
  );
  // 200_001 * 6 / 1e6 = 1.200006 (over-200k tier)
  assert.ok(over200k !== null && Math.abs(over200k - 1.200006) < 1e-9);

  const partialTier: ModelPricing = {
    inputPerMillionUsd: 3,
    outputPerMillionUsd: 15,
    cacheReadPerMillionUsd: 0.3,
    contextOver200k: { inputPerMillionUsd: 6, outputPerMillionUsd: 22.5 },
  };
  const partialOver = calculateModelCostUsd(
    { inputTokens: 10_000, outputTokens: 0, cacheReadTokens: 200_000, cacheCreationTokens: 0 },
    partialTier,
  );
  // over200k omits cacheRead -> falls back to over200k.inputPerMillionUsd (6), not base 0.3
  assert.ok(partialOver !== null && Math.abs(partialOver - 1.26) < 1e-9);
});

test('createLiveUsageTracker evaluates contextOver200k per step rather than cumulative run sum', () => {
  const tracker = createLiveUsageTracker();
  // 3 steps x 80k input = 240k cumulative, but each step <= 200k -> base tier (3/M)
  tracker.record('s1', { input_tokens: 80_000, output_tokens: 1_000 });
  tracker.record('s2', { input_tokens: 80_000, output_tokens: 1_000 });
  tracker.record('s3', { input_tokens: 80_000, output_tokens: 1_000 });
  const snap = tracker.snapshot('claude-sonnet-4-5', {
    pricing: sonnetPricing,
    basis: 'models-dev',
  });
  // (240k*3 + 3k*15) / 1e6 = (720k + 45k) / 1e6 = 0.765 (NOT 240k*6 + 3k*22.5 = 1.5075)
  assert.ok(snap.costEstimateUsd !== null && Math.abs(snap.costEstimateUsd - 0.765) < 1e-9);

  // Multi-turn aggregate readRunUsage without per-step cost also avoids false >200k penalty
  const multiTurn = readRunUsage(
    {
      usage: { input_tokens: 240_000, output_tokens: 3_000 },
      num_turns: 3,
      is_error: false,
    },
    'claude-sonnet-4-5',
    0,
    { pricing: sonnetPricing, basis: 'models-dev' },
  );
  assert.ok(
    multiTurn.usage.costEstimateUsd !== null &&
      Math.abs(multiTurn.usage.costEstimateUsd - 0.765) < 1e-9,
  );
});
