/**
 * @file 组合显式启用的原生引擎及只读能力探测。
 * @implementation 启动时固定本机可执行文件与配置身份，按项目查询可见模型。探测不创建会话，取消和关停时回收所有短连接。
 * @updated 2027-01-01T03:11:44+08:00
 */
import { isAbsolute } from 'node:path';
import { fingerprint } from '#server/infra/attachments/files.js';
import { peerReader } from '#server/infra/agent/interop-channel/peer.js';
import {
  createCodexFactory,
  probeCodex,
  lspTools,
  terminalTools,
  type CodexProfile,
  type EngineFactories,
} from '#server/modules/runs/index.js';
import type { InteropEngine } from '#shared/sessions/interop/http.js';

function configured(enabled: boolean): CodexProfile | undefined {
  const { ATELIER_CODEX_BIN: executable, ATELIER_CODEX_HOME: home, HOME } = process.env;
  if (!enabled || !home || !HOME || !executable || ![home, HOME, executable].every(isAbsolute))
    return;
  return {
    executable,
    profileId: fingerprint(JSON.stringify([executable, home, HOME])),
    env: { HOME, CODEX_HOME: home, PATH: '/usr/bin:/bin' },
  };
}
export function unavailable(engine: InteropEngine['engine'], reason: string): InteropEngine {
  return {
    engine,
    available: false,
    reason,
    models: [],
    tools: [],
    approvalModes: [],
    nativePolicy: 'unavailable',
    capabilities: { resume: false, steer: false, approvals: false, mcp: [] },
  };
}

export function createInteropRuntime(enabled: boolean) {
  const profile = configured(enabled);
  const factories: EngineFactories = profile ? { codex: createCodexFactory(profile) } : {};
  const shutdown = new AbortController();
  const pending = new Set<Promise<string[]>>();
  async function inspect(
    cwd: string,
    signal: AbortSignal,
    terminal: boolean,
    root: boolean,
  ): Promise<InteropEngine> {
    if (!profile) return unavailable('codex', 'disabled');
    if (pending.size >= 4) return unavailable('codex', 'busy');
    try {
      peerReader().close();
      const task = probeCodex({
        ...profile,
        cwd,
        signal: AbortSignal.any([signal, shutdown.signal, AbortSignal.timeout(15000)]),
      });
      pending.add(task);
      const models = await task.finally(() => pending.delete(task));
      return {
        engine: 'codex',
        available: true,
        models,
        approvalModes: ['readonly', 'approval'],
        nativePolicy: 'read_only',
        capabilities: { resume: true, steer: true, approvals: true, mcp: ['stdio'] },
        tools: [...(root ? lspTools : []), ...(terminal ? terminalTools : [])],
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : '';
      return unavailable(
        'codex',
        [
          'missing_cli',
          'login_required',
          'unsupported_version',
          'mcp_conflict',
          'unsupported_profile',
          'interop_peer_unavailable',
          'no_models',
        ].includes(detail)
          ? detail
          : 'engine_unavailable',
      );
    }
  }
  return {
    factories,
    profileId: profile?.profileId,
    inspect,
    async close() {
      shutdown.abort();
      await Promise.allSettled(pending);
    },
  };
}
export type InteropRuntime = ReturnType<typeof createInteropRuntime>;
