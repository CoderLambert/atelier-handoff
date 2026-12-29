/**
 * @file 归一化并累计模型运行的 Token 与费用统计。
 * @implementation 解析 SDK/模型返回的 input/output/cache usage 字段，结合 models.dev 单价与超 200K 阶梯计价计算校准费用，输出共享 Usage 结构。
 * @updated 2026-12-29T00:40:00-08:00
 */
import type { ModelPricing, Usage } from '#shared/types.js';

const LONG_CONTEXT_TIER_THRESHOLD = 200_000;
const TOKENS_PER_MILLION = 1_000_000;

export interface TokenCostInput {
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheCreationTokens: number | null;
}

interface ResultUsage {
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number | null;
    cache_creation_input_tokens?: number | null;
  };
  total_cost_usd?: number;
  is_error: boolean;
}

function validTokenCount(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

export function calculateModelCostUsd(
  tokens: TokenCostInput,
  pricing: ModelPricing | undefined,
): number | null {
  if (!pricing) return null;
  const input = validTokenCount(tokens.inputTokens);
  const output = validTokenCount(tokens.outputTokens);
  const cacheRead = validTokenCount(tokens.cacheReadTokens);
  const cacheCreation = validTokenCount(tokens.cacheCreationTokens);
  if (input === null && output === null && cacheRead === null && cacheCreation === null) {
    return null;
  }
  const safeInput = input ?? 0;
  const safeOutput = output ?? 0;
  const safeCacheRead = cacheRead ?? 0;
  const safeCacheCreation = cacheCreation ?? 0;
  const totalInputContext = safeInput + safeCacheRead + safeCacheCreation;
  const over200k =
    pricing.contextOver200k && totalInputContext > LONG_CONTEXT_TIER_THRESHOLD
      ? pricing.contextOver200k
      : undefined;
  const inputRate = over200k?.inputPerMillionUsd ?? pricing.inputPerMillionUsd;
  const outputRate = over200k?.outputPerMillionUsd ?? pricing.outputPerMillionUsd;
  // OpenCode #17121: providers without a separate cache rate bill cached tokens at the input rate.
  const cacheReadRate =
    over200k?.cacheReadPerMillionUsd ?? pricing.cacheReadPerMillionUsd ?? inputRate;
  const cacheWriteRate =
    over200k?.cacheWritePerMillionUsd ?? pricing.cacheWritePerMillionUsd ?? inputRate;
  const cost =
    (safeInput * inputRate +
      safeOutput * outputRate +
      safeCacheRead * cacheReadRate +
      safeCacheCreation * cacheWriteRate) /
    TOKENS_PER_MILLION;
  return Number.isFinite(cost) && cost >= 0 ? cost : null;
}

export function readRunUsage(
  result: ResultUsage,
  model: string,
  previousCost: number | null,
  pricing?: ModelPricing,
) {
  const count = (value?: number | null) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
  const raw = result.usage;
  const input = count(raw?.input_tokens);
  const output = count(raw?.output_tokens);
  const cacheRead = count(raw?.cache_read_input_tokens);
  const cacheCreation = count(raw?.cache_creation_input_tokens);
  const measured = [input, output, cacheRead, cacheCreation].some((value) => (value ?? 0) > 0);
  const zeroedError = result.is_error && !measured;
  const total = result.total_cost_usd;
  const cumulativeCost =
    !zeroedError && typeof total === 'number' && Number.isFinite(total) && total >= 0
      ? total
      : null;
  const estimate =
    cumulativeCost !== null && previousCost !== null && cumulativeCost >= previousCost
      ? cumulativeCost - previousCost
      : null;
  const costEstimateUsd = zeroedError
    ? null
    : calculateModelCostUsd(
        {
          inputTokens: input,
          outputTokens: output,
          cacheReadTokens: cacheRead,
          cacheCreationTokens: cacheCreation,
        },
        pricing,
      );
  const usage: Usage = {
    model,
    inputTokens: zeroedError ? null : input,
    outputTokens: zeroedError ? null : output,
    cacheReadTokens: zeroedError ? null : cacheRead,
    cacheCreationTokens: zeroedError ? null : cacheCreation,
    sdkEstimateUsd: estimate,
    costEstimateUsd,
    pricingBasis: costEstimateUsd !== null ? 'models-dev' : 'unknown',
    complete: !result.is_error && input !== null && output !== null,
  };
  return { usage, cumulativeCost };
}
