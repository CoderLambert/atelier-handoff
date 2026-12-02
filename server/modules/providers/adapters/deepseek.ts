/**
 * @file 提供基于 @ai-sdk/deepseek 的独立 DeepSeek 协议适配器。
 * @implementation 封装 DeepSeek 端点归一化、thinking 开关与 reasoningEffort 映射、思考模式下 temperature/topP 与强制 toolChoice 约束处理，以及 promptCacheHitTokens 元数据提取，与其他厂商完全解耦。
 * @updated 2026-12-01T20:10:00-08:00
 */
import { createDeepSeek, type DeepSeekProvider } from '@ai-sdk/deepseek';
import type { JSONValue, LanguageModel, LanguageModelUsage, ProviderMetadata } from 'ai';
import type { ReasoningEffort } from '../../../../shared/types.js';
import type { ResolvedModelTarget } from '../resolver.js';
import { LlmError, type LlmRequest } from '../transport-types.js';
import type {
  BridgeAdapterRequestContext,
  BridgeAdapterSessionState,
  BridgeRequestOverrides,
  ProviderAdapter,
} from './types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function normalizeDeepSeekBaseUrl(rawUrl: string): string | undefined {
  try {
    const parsed = new URL(rawUrl);
    if (
      !['http:', 'https:'].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    ) {
      return undefined;
    }
    const trimmedPath = parsed.pathname.replace(/\/+$/u, '');
    if (!trimmedPath || trimmedPath === '/') {
      parsed.pathname = '/v1';
    } else if (/\/anthropic$/u.test(trimmedPath)) {
      parsed.pathname = trimmedPath.replace(/\/anthropic$/u, '/v1');
    }
    return parsed.href.replace(/\/+$/u, '');
  } catch {
    return undefined;
  }
}

export function createDeepSeekProvider(target: ResolvedModelTarget): DeepSeekProvider {
  const baseURL = normalizeDeepSeekBaseUrl(target.baseUrl);
  if (!baseURL) {
    throw new LlmError('invalid-endpoint', 'DeepSeek 网关地址无效。');
  }
  const extraHeaders =
    target.authScheme === 'x-api-key' && target.token ? { 'x-api-key': target.token } : undefined;
  return createDeepSeek({
    baseURL,
    apiKey: target.authScheme === 'none' ? '' : target.token || 'unused',
    ...(extraHeaders ? { headers: extraHeaders } : {}),
  });
}

function mapDeepSeekEffort(effort: string | undefined): 'low' | 'high' | 'max' | undefined {
  if (!effort) return undefined;
  if (effort === 'low') return 'low';
  if (effort === 'medium' || effort === 'high') return 'high';
  if (effort === 'xhigh' || effort === 'max') return 'max';
  return undefined;
}

function isDeepSeekThinkingByDefault(target: ResolvedModelTarget): boolean {
  if (target.profile.thinkingDefault === 'enabled') return true;
  const lower = target.upstreamModelId.toLowerCase();
  return (
    lower.includes('reasoner') ||
    lower.includes('deepseek-r1') ||
    lower.includes('deepseek-flash') ||
    lower.includes('deepseek-v4')
  );
}

function isForcedToolChoice(choice: BridgeAdapterRequestContext['toolChoice']): boolean {
  if (!choice) return false;
  if (choice === 'required') return true;
  return typeof choice === 'object' && choice.type === 'tool';
}

export const deepSeekAdapter: ProviderAdapter = {
  protocol: 'deepseek',

  createModel(target: ResolvedModelTarget, overrideModelId?: string): LanguageModel {
    const modelId = overrideModelId || target.upstreamModelId;
    return createDeepSeekProvider(target).chat(modelId);
  },

  buildBridgeRequestOverrides({
    rawBody,
    target,
    toolChoice,
    defaultEffort,
  }: BridgeAdapterRequestContext): BridgeRequestOverrides {
    const thinking = isRecord(rawBody.thinking) ? rawBody.thinking : undefined;
    const outputConfig = isRecord(rawBody.output_config) ? rawBody.output_config : undefined;
    const bodyEffort = typeof outputConfig?.effort === 'string' ? outputConfig.effort : undefined;
    const effort = bodyEffort ?? defaultEffort;

    const explicitDisabled =
      defaultEffort === 'off' || thinking?.type === 'disabled' || effort === 'off';
    const explicitEnabled =
      thinking?.type === 'enabled' ||
      thinking?.type === 'adaptive' ||
      Boolean(effort && effort !== 'off');
    const thinkingEnabled = explicitDisabled
      ? false
      : explicitEnabled || isDeepSeekThinkingByDefault(target);

    const mappedEffort = thinkingEnabled ? mapDeepSeekEffort(effort) : undefined;
    const deepseekOptions: Record<string, JSONValue> = {
      thinking: { type: thinkingEnabled ? 'enabled' : 'disabled' },
      ...(mappedEffort ? { reasoningEffort: mappedEffort } : {}),
    };

    return {
      providerOptions: { deepseek: deepseekOptions },
      ...(thinkingEnabled ? { omitTemperature: true, omitTopP: true } : {}),
      ...(thinkingEnabled && isForcedToolChoice(toolChoice) ? { toolChoiceOverride: 'auto' } : {}),
    };
  },

  buildSingleTurnProviderOptions(request: LlmRequest) {
    const disableThinking =
      request.effort === 'off' ||
      (request.taskKind === 'utility' && isDeepSeekThinkingByDefault(request.target));
    const thinkingEnabled =
      !disableThinking &&
      (isDeepSeekThinkingByDefault(request.target) ||
        Boolean(request.effort && request.taskKind === 'reasoning'));
    const mappedEffort =
      thinkingEnabled && request.taskKind === 'reasoning'
        ? mapDeepSeekEffort(request.effort as ReasoningEffort | undefined)
        : undefined;
    return {
      deepseek: {
        thinking: { type: thinkingEnabled ? 'enabled' : 'disabled' },
        ...(mappedEffort ? { reasoningEffort: mappedEffort } : {}),
      },
    };
  },

  createBridgeSessionState(): BridgeAdapterSessionState {
    return {
      extractUsageDetails(
        usage: LanguageModelUsage | undefined,
        providerMetadata?: ProviderMetadata,
      ) {
        const directRead = usage?.inputTokenDetails?.cacheReadTokens;
        const deepseekMeta = isRecord(providerMetadata?.deepseek)
          ? providerMetadata.deepseek
          : undefined;
        const metaCacheHit =
          typeof deepseekMeta?.promptCacheHitTokens === 'number' &&
          Number.isFinite(deepseekMeta.promptCacheHitTokens)
            ? deepseekMeta.promptCacheHitTokens
            : undefined;
        return {
          cacheReadTokens: directRead ?? metaCacheHit,
          cacheCreationTokens: usage?.inputTokenDetails?.cacheWriteTokens,
        };
      },
    };
  },
};
