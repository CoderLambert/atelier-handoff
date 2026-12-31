/**
 * @file 按当前网关配置解析有界的只读记忆分析。
 * @implementation 通过 LlmClient 的 utility 路径发送一条纯数据消息，不带工具、历史、重试或凭据回显。
 * @updated 2027-01-01T01:47:00+08:00
 */
import type { GatewayService } from '#server/modules/gateway/index.js';
import { defaultLlmClient, resolveEffectiveModelRoute } from '#server/modules/providers/index.js';
import { sensitiveText } from './sensitive.js';

export interface ReviewModel {
  model: string;
  route: string;
  send: (
    system: string,
    input: string,
    signal: AbortSignal,
    maxTokens?: number,
  ) => Promise<unknown>;
}
export function reviewModel(gateway: GatewayService): ReviewModel | undefined {
  const config = gateway.effectiveConfig();
  const result = resolveEffectiveModelRoute(config, { magpieOrigin: gateway.magpie });
  if (!result.ok) return;
  const { target } = result;
  if (sensitiveText(target.rawModelId)) return;
  return {
    model: target.rawModelId,
    route: JSON.stringify([
      target.providerKind,
      target.providerId,
      target.protocol,
      target.baseUrl,
      target.upstreamModelId,
      config.managedGatewayRouteId,
    ]),
    async send(system, input, signal, maxTokens = 1800) {
      const response = await defaultLlmClient.send({
        target,
        system,
        taskKind: 'utility',
        messages: [{ role: 'user', content: input }],
        stream: false,
        maxTokens,
        maxResponseBytes: 64 * 1024,
        signal,
      });
      if (
        response.stopReason !== 'end_turn' ||
        !response.content.length ||
        response.content.some((b) => !['text', 'thinking', 'redacted_thinking'].includes(b.type))
      )
        return null;
      try {
        const result: unknown = JSON.parse(response.text);
        return result;
      } catch {
        return null;
      }
    },
  };
}
