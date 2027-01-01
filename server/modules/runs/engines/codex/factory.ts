/**
 * @file 为受控运行组装 Codex、进程监督及单次 MCP 连接。
 * @implementation 按启动配置投影内置与插件工具，每次调用核销主线程审批，建连取消和运行中止均先回收代理，支持本机引擎配置与隔离。仅将经驱动核实的命令请求交给人工审批。传入协作模式快照与专用配置绑定的信任目录。
 * @updated 2027-01-01T20:57:22+08:00
 */
import { isPluginRead } from '#server/modules/runs/capabilities/stdio/plugins.js';
import { openStdioBridge } from '#server/modules/runs/capabilities/stdio/index.js';
import {
  createDispatchHost,
  isApprovedBuiltin,
} from '#server/modules/runs/capabilities/stdio/host.js';
import type { EngineFactory } from '../router/types.js';
import { createCodexAuthority } from './authority.js';
import { openCodexSession } from './session.js';
import type { CodexOptions } from './types.js';

export interface CodexProfile {
  profileId: string;
  executable: string;
  env: CodexOptions['env'];
  proxyEntry?: string;
  pluginReads?: boolean;
  personal?: boolean;
  trustedRoot?: string;
  validateTrust?: (cwd: string) => boolean;
}

export function createCodexFactory(profile: CodexProfile): EngineFactory {
  return async (context) => {
    const { binding, run, signal } = context;
    if (
      binding.engine !== 'codex' ||
      binding.profileId !== profile.profileId ||
      run.approvalMode ||
      run.executor === 'native-v1'
    )
      throw new Error('unsupported_profile');
    await context.verifyDispatch();
    signal.throwIfAborted();
    const authority = createCodexAuthority(profile.trustedRoot !== undefined);
    let bridge: Awaited<ReturnType<typeof openStdioBridge>> | undefined;
    const startup = new AbortController();
    const abort = () => startup.abort();
    signal.addEventListener('abort', abort, { once: true });
    let closing = false;
    try {
      const session = await openCodexSession({
        binding: { ...binding, engine: 'codex' },
        executable: profile.executable,
        codexAccess: run.config.codexAccess,
        codexEffort: run.config.codexEffort,
        codexMode: run.config.codexMode,
        personal: profile.personal,
        trustedRoot: profile.trustedRoot,
        validateTrust: profile.validateTrust,
        env: profile.env,
        cwd: context.workingDirectory,
        signal: startup.signal,
        host: {
          authority,
          model: run.config.model,
          async connect(transport) {
            await context.verifyDispatch();
            bridge = await openStdioBridge({
              engine: transport.child,
              proxyEntry: profile.proxyEntry,
              host: createDispatchHost(context, profile.pluginReads),
              ttlMs: 3600000,
              allow: (tool) =>
                isApprovedBuiltin(tool) || (profile.pluginReads === true && isPluginRead(tool)),
              claim: authority.claim,
            });
            void bridge.closed.then(() => {
              if (!signal.aborted && !closing) void transport.close('interop_disconnected');
            });
            const { command, args, env } = bridge;
            return { command, args, env };
          },
        },
      });
      return {
        ...session,
        capabilities: { resume: true, steer: true, approvals: true, mcp: ['stdio'] },
        prepareApproval(request) {
          const kind = session.approvalKind(request.requestId, request.itemId, request.summary);
          if (
            kind === 'command' &&
            (!run.config.codexAccess || run.config.codexAccess === 'full-access')
          )
            return;
          return kind;
        },
        async close() {
          closing = true;
          bridge?.close();
          await session.close();
        },
      };
    } catch (error) {
      closing = true;
      bridge?.close();
      throw error;
    } finally {
      signal.removeEventListener('abort', abort);
    }
  };
}
