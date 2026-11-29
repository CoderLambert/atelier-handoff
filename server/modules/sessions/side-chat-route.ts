/**
 * @file 标识允许发送侧聊上下文的模型路线。
 * @implementation 只信任本机网关地址；托管网关可按经宿主核验的身份跨端口续接。
 * @updated 2026-11-29T23:50:00+08:00
 */
import type { AppConfig } from '../../../shared/types.js';
import { fingerprint } from '../../files.js';
import { magpieModel } from '../../magpie-models.js';

type RouteConfig = Pick<
  AppConfig,
  'gateway' | 'model' | 'managedGateway' | 'managedGatewayRouteId'
>;

export function sideChatRouteKey(config: RouteConfig): string | null {
  const parsed = URL.parse(config.gateway);
  if (
    !parsed ||
    !['http:', 'https:'].includes(parsed.protocol) ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  )
    return null;
  const origin = parsed.href.replace(/\/$/u, '');
  const magpie = magpieModel(config.model) !== undefined;
  if (!magpie && config.managedGateway) {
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
  return fingerprint(JSON.stringify([magpie ? 'magpie' : 'external', origin]));
}
