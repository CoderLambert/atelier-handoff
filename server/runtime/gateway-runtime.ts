/**
 * @file 将网关路由配置变更接入运行的取消生命周期。
 * @implementation 挂载独立 Provider 密钥存储与持久化 models.dev 目录缓存，启动时后台预热并只停止受已失效路线保护的侧聊。
 * @updated 2026-12-05T01:08:00+08:00
 */
import { join } from 'node:path';
import type { Runner } from '../infra/agent/agent.js';
import { createGatewayService } from '../modules/gateway/service.js';
import { createModelsDevCatalog, ProviderSecretStore } from '../modules/providers/index.js';
import { stopSideChatsOnRouteChange } from '../modules/runs/side-chat/policy.js';
import type { Store } from '../store.js';

export function createRuntimeGateway(
  store: Store,
  runner: Runner,
  nativeExecution: boolean,
  magpie: string | undefined,
) {
  const providerSecrets = new ProviderSecretStore(store.directory);
  const modelsDev = createModelsDevCatalog({ cacheDir: join(store.directory, 'cache') });
  void modelsDev.warm();
  return createGatewayService({
    settings: store,
    nativeExecution,
    magpie,
    providerSecrets,
    modelsDev,
    onRouteConfigChanged: (config, alternative) =>
      stopSideChatsOnRouteChange(store, config, alternative, (id, reason) =>
        runner.stop(id, reason),
      ),
  });
}
