/**
 * @file 将网关路由配置变更接入运行的取消生命周期。
 * @implementation 挂载独立 Provider 密钥存储并只停止受已失效路线保护的侧聊；普通会话继续使用原有网关行为。
 * @updated 2026-12-01T01:40:00-06:00
 */
import type { Runner } from '../infra/agent/agent.js';
import { createGatewayService } from '../modules/gateway/service.js';
import { ProviderSecretStore } from '../modules/providers/secret-store.js';
import { stopSideChatsOnRouteChange } from '../modules/runs/side-chat-policy.js';
import type { Store } from '../store.js';

export function createRuntimeGateway(
  store: Store,
  runner: Runner,
  nativeExecution: boolean,
  magpie: string | undefined,
) {
  const providerSecrets = new ProviderSecretStore(store.directory);
  return createGatewayService({
    settings: store,
    nativeExecution,
    magpie,
    providerSecrets,
    onRouteConfigChanged: (config, alternative) =>
      stopSideChatsOnRouteChange(store, config, alternative, (id, reason) =>
        runner.stop(id, reason),
      ),
  });
}
