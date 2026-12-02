/**
 * @file 维护多厂商 AI SDK 协议适配器注册表与统一分发入口。
 * @implementation 按 ProviderProtocol 注册并查表返回对应 ProviderAdapter，避免主干桥接层与单轮传输层硬编码厂商分支。
 * @updated 2026-12-01T19:22:00-08:00
 */
import type { ProviderProtocol } from '../resolver.js';
import { LlmError } from '../transport-types.js';
import { deepSeekAdapter } from './deepseek.js';
import { googleGeminiAdapter } from './google-gemini.js';
import { openAiChatAdapter } from './openai-chat.js';
import { openAiResponsesAdapter } from './openai-responses.js';
import type { AiSdkBridgeProtocol, ProviderAdapter } from './types.js';

const ADAPTER_REGISTRY: ReadonlyMap<AiSdkBridgeProtocol, ProviderAdapter> = new Map<
  AiSdkBridgeProtocol,
  ProviderAdapter
>([
  [googleGeminiAdapter.protocol, googleGeminiAdapter],
  [openAiChatAdapter.protocol, openAiChatAdapter],
  [openAiResponsesAdapter.protocol, openAiResponsesAdapter],
  [deepSeekAdapter.protocol, deepSeekAdapter],
]);

export function getProviderAdapter(protocol: ProviderProtocol): ProviderAdapter {
  if (protocol === 'anthropic-messages') {
    throw new LlmError('invalid-endpoint', `不支持通过 AI SDK 桥接的协议：${protocol}`);
  }
  const adapter = ADAPTER_REGISTRY.get(protocol);
  if (!adapter) {
    throw new LlmError('invalid-endpoint', `未注册的模型传输协议适配器：${protocol}`);
  }
  return adapter;
}

export function listProviderAdapters(): readonly ProviderAdapter[] {
  return [...ADAPTER_REGISTRY.values()];
}
