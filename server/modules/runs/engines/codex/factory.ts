/**
 * @file 为受控运行组装 Codex、进程监督及单次 MCP 连接。
 * @implementation 每轮绑定显式配置，建连期间取消即回收进程，运行中先撤销工具并等待原生 interrupt 回执。
 * @updated 2027-01-01T03:11:44+08:00
 */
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
    const authority = createCodexAuthority();
    let bridge: Awaited<ReturnType<typeof openStdioBridge>> | undefined;
    const startup = new AbortController();
    const abort = () => startup.abort();
    signal.addEventListener('abort', abort, { once: true });
    let closing = false;
    try {
      const session = await openCodexSession({
        binding: { ...binding, engine: 'codex' },
        executable: profile.executable,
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
              host: createDispatchHost(context),
              ttlMs: 3600000,
              allow: isApprovedBuiltin,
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
          return session.approvedRequest(request.requestId, request.itemId) ? 'mcp' : undefined;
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
