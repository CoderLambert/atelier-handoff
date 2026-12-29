/**
 * @file 归一化并累计模型运行的 Token 与费用统计。
 * @implementation 解析 SDK/模型返回的 input/output/cache/reasoning usage 字段，支持自定义单价覆盖与 models.dev 逐请求阶梯计价，并提供流式逐 step 实时累加器。
 * @updated 2026-12-29T00:58:00-08:00
 */
import type { ModelPricing, PricingBasis, ResolvedModelPricing, Usage } from '#shared/types.js';

const LONG_CONTEXT_TIER_THRESHOLD = 200_000;
const TOKENS_PER_MILLION = 1_000_000;

export interface TokenCostInput {
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheCreationTokens: number | null;
}

export interface RawTokenUsage {
  input_tokens?: unknown;
  output_tokens?: unknown;
  cache_read_input_tokens?: unknown;
  cache_creation_input_tokens?: unknown;
  reasoning_tokens?: unknown;
  thinking_tokens?: unknown;
  output_tokens_details?: unknown;
}

interface ResultUsage {
  usage?: RawTokenUsage;
  total_cost_usd?: number;
  num_turns?: number;
  is_error: boolean;
}

type PricingInput = ResolvedModelPricing | ModelPricing | undefined;

function normalizePricing(input: PricingInput): ResolvedModelPricing | undefined {
  if (!input) return undefined;
  if ('pricing' in input && 'basis' in input) return input;
  return { pricing: input, basis: 'models-dev' };
}

function validTokenCount(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function safeIntCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function extractReasoningTokens(raw: RawTokenUsage | undefined): number | null {
  if (!raw) return null;
  const details =
    typeof raw.output_tokens_details === 'object' && raw.output_tokens_details !== null
      ? (raw.output_tokens_details as Record<string, unknown>)
      : undefined;
  return (
    safeIntCount(raw.reasoning_tokens) ??
    safeIntCount(details?.reasoning_tokens) ??
    safeIntCount(raw.thinking_tokens)
  );
}

export function calculateModelCostUsd(
  tokens: TokenCostInput,
  pricing: ModelPricing | undefined,
  options?: { allowOver200kTier?: boolean },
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
  const allowOver200k = options?.allowOver200kTier !== false;
  const over200k =
    allowOver200k && pricing.contextOver200k && totalInputContext > LONG_CONTEXT_TIER_THRESHOLD
      ? pricing.contextOver200k
      : undefined;
  const inputRate = over200k?.inputPerMillionUsd ?? pricing.inputPerMillionUsd;
  const outputRate = over200k?.outputPerMillionUsd ?? pricing.outputPerMillionUsd;
  // OpenCode #17121: providers without a separate cache rate bill cached tokens at the active tier's input rate.
  const cacheReadRate = over200k
    ? (over200k.cacheReadPerMillionUsd ?? over200k.inputPerMillionUsd)
    : (pricing.cacheReadPerMillionUsd ?? inputRate);
  const cacheWriteRate = over200k
    ? (over200k.cacheWritePerMillionUsd ?? over200k.inputPerMillionUsd)
    : (pricing.cacheWritePerMillionUsd ?? inputRate);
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
  pricingInput?: PricingInput,
  perStepCostUsd?: number | null,
) {
  const raw = result.usage;
  const input = safeIntCount(raw?.input_tokens);
  const output = safeIntCount(raw?.output_tokens);
  const cacheRead = safeIntCount(raw?.cache_read_input_tokens);
  const cacheCreation = safeIntCount(raw?.cache_creation_input_tokens);
  const reasoning = extractReasoningTokens(raw);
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
  const resolved = normalizePricing(pricingInput);
  const hasValidPerStepCost =
    typeof perStepCostUsd === 'number' && Number.isFinite(perStepCostUsd) && perStepCostUsd >= 0;
  // Multi-turn aggregate result.usage sums tokens across requests; do not trigger per-request >200K tier off the sum.
  const isSingleTurn = result.num_turns === undefined || result.num_turns <= 1;
  const costEstimateUsd = zeroedError
    ? null
    : resolved && hasValidPerStepCost
      ? perStepCostUsd
      : calculateModelCostUsd(
          {
            inputTokens: input,
            outputTokens: output,
            cacheReadTokens: cacheRead,
            cacheCreationTokens: cacheCreation,
          },
          resolved?.pricing,
          { allowOver200kTier: isSingleTurn },
        );
  const pricingBasis: PricingBasis =
    costEstimateUsd !== null && resolved ? resolved.basis : 'unknown';
  const usage: Usage = {
    model,
    inputTokens: zeroedError ? null : input,
    outputTokens: zeroedError ? null : output,
    cacheReadTokens: zeroedError ? null : cacheRead,
    cacheCreationTokens: zeroedError ? null : cacheCreation,
    ...(!zeroedError && reasoning !== null ? { reasoningTokens: reasoning } : {}),
    sdkEstimateUsd: estimate,
    costEstimateUsd,
    pricingBasis,
    complete: !result.is_error && input !== null && output !== null,
  };
  return { usage, cumulativeCost };
}

interface StepUsageEntry {
  input: number;
  output: number;
  cacheRead: number;
  cacheCreation: number;
  reasoning: number;
}

export function createLiveUsageTracker() {
  const entries = new Map<string, StepUsageEntry>();

  function record(id: string | undefined, raw: RawTokenUsage | undefined): boolean {
    if (!id || !raw) return false;
    const prev = entries.get(id);
    const next: StepUsageEntry = {
      input: Math.max(prev?.input ?? 0, safeIntCount(raw.input_tokens) ?? 0),
      output: Math.max(prev?.output ?? 0, safeIntCount(raw.output_tokens) ?? 0),
      cacheRead: Math.max(prev?.cacheRead ?? 0, safeIntCount(raw.cache_read_input_tokens) ?? 0),
      cacheCreation: Math.max(
        prev?.cacheCreation ?? 0,
        safeIntCount(raw.cache_creation_input_tokens) ?? 0,
      ),
      reasoning: Math.max(prev?.reasoning ?? 0, extractReasoningTokens(raw) ?? 0),
    };
    if (
      prev &&
      prev.input === next.input &&
      prev.output === next.output &&
      prev.cacheRead === next.cacheRead &&
      prev.cacheCreation === next.cacheCreation &&
      prev.reasoning === next.reasoning
    ) {
      return false;
    }
    entries.set(id, next);
    return true;
  }

  function snapshot(model: string, pricingInput?: PricingInput): Usage {
    let inputTokens = 0;
    let outputTokens = 0;
    let cacheReadTokens = 0;
    let cacheCreationTokens = 0;
    let reasoningTokens = 0;
    const resolved = normalizePricing(pricingInput);
    let stepCostSum = 0;
    let hasStepCost = false;
    for (const item of entries.values()) {
      inputTokens += item.input;
      outputTokens += item.output;
      cacheReadTokens += item.cacheRead;
      cacheCreationTokens += item.cacheCreation;
      reasoningTokens += item.reasoning;
      if (resolved) {
        const stepCost = calculateModelCostUsd(
          {
            inputTokens: item.input,
            outputTokens: item.output,
            cacheReadTokens: item.cacheRead,
            cacheCreationTokens: item.cacheCreation,
          },
          resolved.pricing,
        );
        if (stepCost !== null) {
          stepCostSum += stepCost;
          hasStepCost = true;
        }
      }
    }
    const costEstimateUsd = hasStepCost ? stepCostSum : null;
    return {
      model,
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheCreationTokens,
      ...(reasoningTokens > 0 ? { reasoningTokens } : {}),
      sdkEstimateUsd: null,
      costEstimateUsd,
      pricingBasis: costEstimateUsd !== null && resolved ? resolved.basis : 'unknown',
      complete: false,
    };
  }

  function matchesTotals(raw: RawTokenUsage | undefined): boolean {
    if (entries.size === 0 || !raw) return false;
    let input = 0;
    let output = 0;
    let cacheRead = 0;
    let cacheCreation = 0;
    for (const item of entries.values()) {
      input += item.input;
      output += item.output;
      cacheRead += item.cacheRead;
      cacheCreation += item.cacheCreation;
    }
    return (
      input === (safeIntCount(raw.input_tokens) ?? 0) &&
      output === (safeIntCount(raw.output_tokens) ?? 0) &&
      cacheRead === (safeIntCount(raw.cache_read_input_tokens) ?? 0) &&
      cacheCreation === (safeIntCount(raw.cache_creation_input_tokens) ?? 0)
    );
  }

  return {
    record,
    hasSamples: () => entries.size > 0,
    turnCount: () => entries.size,
    matchesTotals,
    snapshot,
  };
}
