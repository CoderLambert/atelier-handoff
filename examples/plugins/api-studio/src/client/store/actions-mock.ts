/**
 * @file examples/plugins/api-studio/src/client/store/actions-mock.ts
 * @implementation API Studio 本地 Mock Server 启停与环境变量基址写入动作。
 * @updated 2026-12-26T10:15:00-06:00
 */

import { type MockServerState } from '../../shared/types.js';
import type { ApiStudioStoreController, StoreRuntime } from './types.js';

export type MockActionKeys = 'startMockServer' | 'stopMockServer' | 'applyMockBaseUrlToActiveEnv';

export function createMockActions(
  runtime: StoreRuntime,
): Pick<ApiStudioStoreController['actions'], MockActionKeys> {
  return {
    async startMockServer(port) {
      const mock = await runtime.sdk.worker.call<MockServerState>(
        'mock.start',
        typeof port === 'number' ? { port } : {},
        { projectId: runtime.getState().projectId },
      );
      runtime.setState({ mock });
      runtime.sdk.ui.toast({
        message: `Mock server running at ${mock.baseUrl}`,
        tone: 'success',
        durationMs: 3000,
      });
    },
    async stopMockServer() {
      const mock = await runtime.sdk.worker.call<MockServerState>(
        'mock.stop',
        {},
        { projectId: runtime.getState().projectId },
      );
      runtime.setState({ mock });
      runtime.sdk.ui.toast({ message: 'Mock server stopped', tone: 'info', durationMs: 2000 });
    },
    async applyMockBaseUrlToActiveEnv() {
      if (!runtime.getState().mock.baseUrl) return;
      const activeId = runtime.getState().activeEnvId ?? runtime.getState().environments[0]?.id;
      if (!activeId) return;
      const nextEnvs = runtime.getState().environments.map((env) => {
        if (env.id !== activeId) return env;
        const hasBase = env.variables.some((v) => v.key === 'baseUrl');
        const variables = hasBase
          ? env.variables.map((v) =>
              v.key === 'baseUrl'
                ? { ...v, value: runtime.getState().mock.baseUrl!, enabled: true, secret: false }
                : v,
            )
          : [
              ...env.variables,
              {
                id: `var-mock-base`,
                key: 'baseUrl',
                value: runtime.getState().mock.baseUrl!,
                secret: false,
                enabled: true,
              },
            ];
        return {
          ...env,
          baseUrl: runtime.getState().mock.baseUrl!,
          variables,
          updatedAt: new Date().toISOString(),
        };
      });
      await runtime.getActions().saveEnvironments(nextEnvs, activeId);
      runtime.sdk.ui.toast({
        message: `baseUrl set to ${runtime.getState().mock.baseUrl}`,
        tone: 'success',
        durationMs: 2500,
      });
    },
  };
}
