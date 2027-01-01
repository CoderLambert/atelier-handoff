/**
 * @file 为受控的 Copilot CLI 提供引擎探测和单轮会话工厂。
 * @implementation 握手后才传入单轮 MCP，按配置绑定恢复，回放不进入新轮，失败、中止与退出统一清理。
 * @updated 2027-01-01T03:19:21+08:00
 */
import { z } from 'zod';
import { client, RequestError } from '@agentclientprotocol/sdk';
import { startAcpTransport } from '#server/infra/agent/acp/transport.js';
import { peerReader } from '#server/infra/agent/interop-channel/peer.js';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import { engineBindingSchema } from '#shared/sessions/interop/index.js';
import { identifier } from '#shared/sessions/interop/binding.js';
import type { DispatchHost } from '#server/modules/runs/capabilities/dispatch/types.js';
import type { EngineContext, EngineFactory, EngineSession } from '../router/types.js';
import {
  acpProfileId,
  AcpError,
  diagnostic,
  initialize,
  launch,
  profile,
  readConfig,
  reason,
  selectModel,
  verifySession,
  version,
  type AcpOptions,
} from './profile.js';
import { connectBridge, type Bridge } from './bridge.js';
import { cancelled, createTurn } from './turn.js';
export { acpProfileId };

function capabilities(resume: boolean, enabled = true): EngineSession['capabilities'] {
  return { resume, approvals: enabled, steer: false, mcp: enabled ? ['stdio'] : [] };
}

async function start(raw: AcpOptions, signal: AbortSignal, context?: EngineContext) {
  signal.throwIfAborted();
  const options = profile.parse(raw);
  const config = await launch(options, context);
  signal.throwIfAborted();
  let bridge: Bridge | undefined;
  let turn: ReturnType<typeof createTurn> | undefined;
  const app = client()
    .onRequest('session/request_permission', (request) => turn?.permission(request) ?? cancelled)
    .onNotification('session/update', ({ params }) => turn?.update(params));
  const transport = startAcpTransport(app, config);
  const { connection, child } = transport;
  const { agent } = connection;
  const deadline = new ResourceScope();
  let timedOut = false;
  let waitingForTools = false;
  const stop = () => connection.close();
  deadline.setTimeout(() => {
    timedOut = true;
    stop();
  }, options.timeoutMs);
  signal.addEventListener('abort', stop, { once: true });
  deadline.add(() => signal.removeEventListener('abort', stop));
  async function close() {
    deadline.dispose();
    turn?.close();
    bridge?.close();
    await transport.close();
  }
  return {
    close,
    async setup<T>(
      open: (capabilities: Awaited<ReturnType<typeof initialize>>, cwd: string) => Promise<T>,
    ) {
      try {
        const negotiated = await initialize(agent);
        const result = await open(negotiated, config.cwd);
        signal.throwIfAborted();
        if (connection.signal.aborted) throw new AcpError('disconnected');
        return result;
      } catch (error) {
        await close();
        if (timedOut) throw new AcpError(waitingForTools ? 'mcp_unavailable' : 'request_timeout');
        if (signal.aborted) throw new AcpError('aborted');
        throw new AcpError(reason(error));
      } finally {
        deadline.dispose();
      }
    },
    agent,
    async attach(ctx: EngineContext, host: DispatchHost, sessionId: string | null) {
      bridge = await connectBridge(child, ctx, host, options.proxyEntry);
      const link = bridge;
      void link.closed.then(() => {
        if (!signal.aborted) connection.close();
      });
      const params = {
        cwd: config.cwd,
        mcpServers: [{ name: 'atelier', command: link.command, args: link.args, env: [] }],
      };
      const result = await (
        sessionId
          ? agent.request('session/load', { ...params, sessionId })
          : agent.request('session/new', params)
      ).catch((error) => {
        if (error instanceof RequestError && error.code !== -32000)
          throw new AcpError('mcp_rejected');
        throw error;
      });
      const id = sessionId ?? z.object({ sessionId: identifier }).parse(result).sessionId;
      await selectModel(agent, id, result, ctx.run.config.model);
      waitingForTools = true;
      await Promise.race([link.listing, connection.closed, link.closed]);
      if (!timedOut) waitingForTools = false;
      if (connection.signal.aborted) throw new AcpError('mcp_unavailable');
      await ctx.verifyDispatch();
      turn = createTurn(ctx, id, connection, link);
      const { run, prepareApproval, reply } = turn;
      return {
        binding: { ...ctx.binding, nativeSessionId: id },
        run,
        prepareApproval,
        reply,
        close,
      };
    },
  };
}

export async function inspectAcp(options: AcpOptions, signal = new AbortController().signal) {
  const base = { engine: 'acp' as const, profileId: acpProfileId, version };
  try {
    const session = await start(options, signal);
    try {
      return await session.setup(async ({ resume, canClose }, cwd) => {
        const result = await session.agent.request('session/new', { cwd, mcpServers: [] });
        const { models } = readConfig(result);
        if (canClose)
          await session.agent.request('session/close', {
            sessionId: identifier.parse(result.sessionId),
          });
        try {
          peerReader().close();
        } catch {
          throw new AcpError('mcp_unavailable');
        }
        return {
          ...base,
          available: true,
          reason: undefined,
          models,
          approvalModes: ['readonly' as const],
          nativePolicy: 'read_only' as const,
          tools: [diagnostic],
          capabilities: capabilities(resume),
        };
      });
    } finally {
      await session.close();
    }
  } catch (error) {
    return {
      ...base,
      available: false,
      reason: reason(error),
      models: [],
      approvalModes: [],
      nativePolicy: 'unavailable' as const,
      tools: [],
      capabilities: capabilities(false, false),
    };
  }
}

export function createAcpFactory(
  options: AcpOptions & {
    profileId?: string;
    createDispatchHost: (context: EngineContext) => DispatchHost;
  },
): EngineFactory {
  return async (context) => {
    const binding = engineBindingSchema.parse(context.binding);
    const { run, signal } = context;
    if (
      binding.engine !== 'acp' ||
      binding.profileId !== (options.profileId ?? acpProfileId) ||
      binding.sessionId !== run.sessionId ||
      binding.scope.kind !== 'workspace' ||
      binding.scope.projectId !== run.projectId ||
      binding.scope.worktreeId ||
      run.mode !== 'readonly' ||
      run.executor === 'native-v1' ||
      run.approvalMode
    )
      throw new AcpError('unsafe_policy');
    await context.verifyDispatch();
    const session = await start(options, signal, context);
    return session.setup(async ({ resume }, cwd) => {
      const id = binding.nativeSessionId;
      if (id) {
        if (!resume) throw new AcpError('resume_unsupported');
        await verifySession(session.agent, cwd, id);
      }
      await context.verifyDispatch();
      const opened = await session.attach(context, options.createDispatchHost(context), id);
      return { ...opened, capabilities: capabilities(resume) };
    });
  };
}
