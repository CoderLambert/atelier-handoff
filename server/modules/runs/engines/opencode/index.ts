/**
 * @file OpenCode 原生 ACP 的模型发现与只读会话工厂。
 * @implementation 复用受监督的 ACP 传输，校验版本、会话归属和选择的模型，禁用工具，探测后清理临时会话。
 * @updated 2027-01-01T16:21:00+08:00
 */
import { z } from 'zod';
import { client, PROTOCOL_VERSION } from '@agentclientprotocol/sdk';
import { startAcpTransport } from '#server/infra/agent/acp/transport.js';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import { identifier } from '#shared/sessions/interop/binding.js';
import type { EngineContext, EngineFactory } from '../router/types.js';
import { AcpError, reason, verifySession } from '../acp/profile.js';
import { launch, readModels, type Options } from './profile.js';
import { createTurn } from './turn.js';

async function open(options: Options, signal: AbortSignal, ctx?: EngineContext) {
  signal.throwIfAborted();
  const config = await launch(options, ctx);
  signal.throwIfAborted();
  let turn: ReturnType<typeof createTurn> | undefined;
  const app = client()
    .onRequest('session/request_permission', () => ({ outcome: { outcome: 'cancelled' as const } }))
    .onNotification('session/update', ({ params }) => turn?.update(params));
  const { connection, close } = startAcpTransport(app, config);
  const { agent } = connection;
  const scope = new ResourceScope();
  const stop = () => connection.close();
  scope.setTimeout(stop, 12000);
  signal.addEventListener('abort', stop, { once: true });
  scope.add(() => signal.removeEventListener('abort', stop));
  try {
    const result = await agent.request('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      clientCapabilities: {},
      clientInfo: { name: 'atelier', version: '0.2.0' },
    });
    const caps = result.agentCapabilities?.sessionCapabilities;
    if (
      result.protocolVersion !== PROTOCOL_VERSION ||
      result.agentInfo?.name !== 'OpenCode' ||
      !/^2\.6\.\d+$/u.test(result.agentInfo.version) ||
      !caps?.list ||
      !caps.delete ||
      !caps.resume
    )
      throw new AcpError('unsupported_version');
    const { cwd } = config;
    const id = ctx?.binding.nativeSessionId;
    if (id) await verifySession(agent, cwd, id);
    const params = { cwd, mcpServers: [] };
    const response = id
      ? await agent.request('session/resume', { ...params, sessionId: id })
      : await agent.request('session/new', params);
    const sessionId = id ?? z.object({ sessionId: identifier }).parse(response).sessionId;
    if (!ctx) {
      try {
        return { models: readModels(response).models };
      } finally {
        await agent.request('session/delete', { sessionId });
      }
    }
    const model = ctx.run.config.model;
    const selected = readModels(response);
    if (!selected.models.includes(model)) throw new AcpError('model_unavailable');
    if (selected.current !== model) {
      const updated = await agent.request('session/set_config_option', {
        sessionId,
        configId: 'model',
        value: model,
      });
      if (readModels(updated).current !== model) throw new AcpError('model_unavailable');
    }
    await ctx.verifyDispatch();
    signal.throwIfAborted();
    if (connection.signal.aborted) throw new AcpError('disconnected');
    turn = createTurn(ctx, sessionId, connection);
    return {
      session: {
        binding: { ...ctx.binding, nativeSessionId: sessionId },
        capabilities: { resume: true, steer: false, approvals: false, mcp: [] },
        run: turn.run,
        reply: () => false,
        close: async () => {
          turn?.close();
          await close();
        },
      },
    };
  } catch (error) {
    throw new AcpError(signal.aborted ? 'aborted' : reason(error));
  } finally {
    scope.dispose();
    if (!turn) await close();
  }
}

export async function inspectOpenCode(options: Options, signal: AbortSignal) {
  try {
    const { models } = await open(options, signal);
    if (!models) throw new AcpError('no_models');
    return { available: true, reason: undefined, models };
  } catch (error) {
    return { available: false, reason: reason(error), models: [] };
  }
}
export function createOpenCodeFactory(options: Options): EngineFactory {
  return async (context) => {
    const { binding, run } = context;
    if (
      binding.engine !== 'opencode' ||
      !binding.profileId ||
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
    const { session } = await open(options, context.signal, context);
    if (!session) throw new AcpError('disconnected');
    return session;
  };
}
