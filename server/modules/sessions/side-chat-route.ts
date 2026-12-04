/**
 * @file 标识允许发送侧聊上下文的模型路线。
 * @implementation 通过统一模型目标解析器识别托管 Shunt、Magpie、自定义 Provider 与本机外部网关路线，避免重复前缀判断。
 * @updated 2026-12-01T01:15:00-06:00
 */
import { isSafeProviderEndpointUrl, type AppConfig } from '../../../shared/types.js';
import { fingerprint } from '../../infra/attachments/files.js';
import { resolveModelTarget } from '../providers/resolver.js';

type RouteConfig = Pick<
  AppConfig,
  'gateway' | 'model' | 'managedGateway' | 'managedGatewayRouteId' | 'providers'
>;

export function sideChatRouteKey(config: RouteConfig): string | null {
  const target = resolveModelTarget(config);
  const parsed = URL.parse(config.gateway);
  if (
    !parsed ||
    !['http:', 'https:'].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  )
    return null;

  const isLoopback = ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname);
  if (target.providerKind === 'provider') {
    if (!isSafeProviderEndpointUrl(config.gateway)) return null;
    const origin = parsed.href.replace(/\/$/u, '');
    return fingerprint(JSON.stringify(['provider', target.providerId, origin]));
  }
  if (!isLoopback) return null;

  const origin = parsed.href.replace(/\/$/u, '');
  if (target.providerKind !== 'magpie' && config.managedGateway) {
    const routeId = config.managedGatewayRouteId?.trim();
    // A historical managed Run may have used a different ephemeral port. Its route id was written
    // by the host, never by a message request. Current effectiveConfig supplies the live host id.
    if (
      !routeId ||
      parsed.protocol !== 'http:' ||
      parsed.hostname !== '127.0.0.1' ||
      !parsed.port ||
      parsed.pathname !== '/'
    )
      return null;
    return fingerprint(JSON.stringify(['managed', routeId]));
  }
  return fingerprint(
    JSON.stringify([target.providerKind === 'magpie' ? 'magpie' : 'external', origin]),
  );
}
