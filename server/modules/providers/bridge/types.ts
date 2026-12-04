/**
 * @file 定义内置 Anthropic 协议桥的句柄、配置项、归一化请求模型与错误类型。
 * @implementation 集中维护协议桥边界 DTO、请求体大小上限、Anthropic 服务端工具前缀列表及 BridgeRequestError。
 * @updated 2026-12-04T15:05:00+08:00
 */
import type {
  generateText,
  LanguageModel,
  ModelMessage,
  streamText,
  ToolChoice,
  ToolSet,
} from 'ai';
import type { ReasoningEffort } from '../../../../shared/types.js';
import type { ProviderOptionsMap } from '../adapters/types.js';
import type { ResolvedModelTarget } from '../resolver.js';

export const MAX_REQUEST_BODY_BYTES = 32 * 1024 * 1024;

export const SERVER_TOOL_PREFIXES = [
  'web_search',
  'web_fetch',
  'computer',
  'bash',
  'text_editor',
  'code_execution',
  'memory',
  'mcp_toolset',
] as const;

export class BridgeRequestError extends Error {
  constructor(
    readonly status: number,
    readonly errorType: string,
    message: string,
  ) {
    super(message);
    this.name = 'BridgeRequestError';
  }
}

export interface AnthropicBridgeHandle {
  readonly origin: string;
  readonly token: string;
  close(): Promise<void>;
}

export interface OpenAnthropicBridgeOptions {
  modelFactory?: (target: ResolvedModelTarget, overrideModelId?: string) => LanguageModel;
  streamTextFn?: typeof streamText;
  generateTextFn?: typeof generateText;
  defaultEffort?: ReasoningEffort;
}

export interface NormalizedBridgeRequest {
  modelId: string;
  stream: boolean;
  system?: string;
  messages: ModelMessage[];
  maxOutputTokens?: number;
  temperature?: number;
  topP?: number;
  stopSequences?: string[];
  tools?: ToolSet;
  toolChoice?: ToolChoice<ToolSet>;
  providerOptions?: ProviderOptionsMap;
}
