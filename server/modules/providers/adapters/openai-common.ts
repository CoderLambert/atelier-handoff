/**
 * @file 提供 OpenAI 系列适配器的基础地址归一化与 Provider 构造辅助。
 * @implementation 仅供 openai-chat 与 openai-responses 适配器复用，不引入其他厂商逻辑。
 * @updated 2026-12-01T19:20:00-08:00
 */
import { createOpenAI, type OpenAIProvider } from '@ai-sdk/openai';
import type { ResolvedModelTarget } from '../resolver.js';
import { LlmError } from '../transport-types.js';

export function normalizeOpenAiBaseUrl(rawUrl: string): string | undefined {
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
    }
    return parsed.href.replace(/\/+$/u, '');
  } catch {
    return undefined;
  }
}

export function createOpenAiProvider(target: ResolvedModelTarget): OpenAIProvider {
  const baseURL = normalizeOpenAiBaseUrl(target.baseUrl);
  if (!baseURL) {
    throw new LlmError('invalid-endpoint', 'OpenAI 网关地址无效。');
  }
  const extraHeaders =
    target.authScheme === 'x-api-key' && target.token ? { 'x-api-key': target.token } : undefined;
  return createOpenAI({
    baseURL,
    apiKey: target.authScheme === 'none' ? '' : target.token || 'unused',
    ...(extraHeaders ? { headers: extraHeaders } : {}),
  });
}
