/**
 * @file 提供 OpenAI Responses 协议的独立 AI SDK 适配器。
 * @implementation 封装 @ai-sdk/openai .responses() 模型实例化及 reasoningSummary/reasoningEffort 参数映射，与其他厂商完全解耦。
 * @updated 2026-12-01T19:22:00-08:00
 */
import type { LanguageModel } from 'ai';
import type { ReasoningEffort } from '../../../../shared/types.js';
import type { ResolvedModelTarget } from '../resolver.js';
import type { LlmRequest } from '../transport-types.js';
import { createOpenAiProvider } from './openai-common.js';
import type {
  BridgeAdapterRequestContext,
  BridgeRequestOverrides,
  ProviderAdapter,
} from './types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function mapOpenAiEffort(effort: string | undefined): 'low' | 'medium' | 'high' | undefined {
  if (!effort) return undefined;
  if (effort === 'low' || effort === 'medium' || effort === 'high') return effort;
  if (effort === 'xhigh' || effort === 'max') return 'high';
  return undefined;
}

export const openAiResponsesAdapter: ProviderAdapter = {
  protocol: 'openai-responses',

  createModel(target: ResolvedModelTarget, overrideModelId?: string): LanguageModel {
    const modelId = overrideModelId || target.upstreamModelId;
    return createOpenAiProvider(target).responses(modelId);
  },

  buildBridgeRequestOverrides({
    rawBody,
    defaultEffort,
  }: BridgeAdapterRequestContext): BridgeRequestOverrides {
    const thinking = isRecord(rawBody.thinking) ? rawBody.thinking : undefined;
    const outputConfig = isRecord(rawBody.output_config) ? rawBody.output_config : undefined;
    const bodyEffort = typeof outputConfig?.effort === 'string' ? outputConfig.effort : undefined;
    const effort = bodyEffort ?? defaultEffort;
    const mappedEffort = mapOpenAiEffort(effort);
    if (!mappedEffort && thinking?.type !== 'enabled') {
      return {};
    }
    return {
      providerOptions: {
        openai: {
          reasoningSummary: 'auto',
          ...(mappedEffort ? { reasoningEffort: mappedEffort } : {}),
        },
      },
    };
  },

  buildSingleTurnProviderOptions(request: LlmRequest) {
    if (request.taskKind !== 'reasoning' || !request.effort) {
      return undefined;
    }
    const mappedEffort = mapOpenAiEffort(request.effort as ReasoningEffort);
    return mappedEffort ? { openai: { reasoningEffort: mappedEffort } } : undefined;
  },
};
