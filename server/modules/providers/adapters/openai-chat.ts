/**
 * @file 提供 OpenAI Chat Completions 协议的独立 AI SDK 适配器。
 * @implementation 封装 @ai-sdk/openai .chat() 模型实例化，适用于标准 OpenAI Chat 兼容网关，与其他厂商完全解耦。
 * @updated 2026-12-01T19:22:00-08:00
 */
import type { LanguageModel } from 'ai';
import type { ResolvedModelTarget } from '../resolver.js';
import { createOpenAiProvider } from './openai-common.js';
import type { ProviderAdapter } from './types.js';

export const openAiChatAdapter: ProviderAdapter = {
  protocol: 'openai-chat',

  createModel(target: ResolvedModelTarget, overrideModelId?: string): LanguageModel {
    const modelId = overrideModelId || target.upstreamModelId;
    return createOpenAiProvider(target).chat(modelId);
  },
};
