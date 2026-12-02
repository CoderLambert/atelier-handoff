/**
 * @file 定义多厂商 AI SDK 传输适配器的统一接口与桥接会话钩子契约。
 * @implementation 约束各协议适配器在模型创建、工具 Schema 清洗、请求参数覆盖、多轮会话元数据和用量提取上的统一边界，确保各厂商实现完全解耦。
 * @updated 2026-12-01T19:20:00-08:00
 */
import type {
  JSONSchema7,
  JSONValue,
  LanguageModel,
  LanguageModelUsage,
  ProviderMetadata,
  ToolChoice,
  ToolSet,
} from 'ai';
import type { ReasoningEffort } from '../../../../shared/types.js';
import type { ProviderProtocol, ResolvedModelTarget } from '../resolver.js';
import type { LlmRequest } from '../transport-types.js';

export type AiSdkBridgeProtocol = Exclude<ProviderProtocol, 'anthropic-messages'>;
export type ProviderOptionsMap = Record<string, Record<string, JSONValue>>;

export interface BridgeAdapterRequestContext {
  readonly rawBody: Record<string, unknown>;
  readonly target: ResolvedModelTarget;
  readonly toolChoice?: ToolChoice<ToolSet>;
  readonly defaultEffort?: ReasoningEffort;
}

export interface BridgeRequestOverrides {
  readonly providerOptions?: ProviderOptionsMap;
  readonly omitTemperature?: boolean;
  readonly omitTopP?: boolean;
  readonly toolChoiceOverride?: ToolChoice<ToolSet> | null;
}

export interface BridgeAdapterSessionState {
  decorateAssistantReasoningPart?(block: Record<string, unknown>): ProviderOptionsMap | undefined;
  decorateAssistantToolCallPart?(toolCallId: string): ProviderOptionsMap | undefined;
  extractReasoningSignature?(metadata: ProviderMetadata | undefined): string | undefined;
  observeToolMetadata?(toolCallId: string, metadata: ProviderMetadata | undefined): void;
  extractUsageDetails?(
    usage: LanguageModelUsage | undefined,
    providerMetadata?: ProviderMetadata,
  ): {
    cacheReadTokens?: number;
    cacheCreationTokens?: number;
  };
}

export interface ProviderAdapter {
  readonly protocol: AiSdkBridgeProtocol;
  createModel(target: ResolvedModelTarget, overrideModelId?: string): LanguageModel;
  normalizeToolSchema?(schema: unknown): JSONSchema7;
  buildBridgeRequestOverrides?(context: BridgeAdapterRequestContext): BridgeRequestOverrides;
  buildSingleTurnProviderOptions?(request: LlmRequest): ProviderOptionsMap | undefined;
  createBridgeSessionState?(legacyCache?: ReadonlyMap<string, string>): BridgeAdapterSessionState;
}
