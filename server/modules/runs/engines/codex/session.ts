/**
 * @file 为单个 Atelier 会话和代次打开原生 Codex 线程。
 * @implementation 在握手和配置核验后注入单轮受控服务。按线程恢复历史并以原生字段发送技能与协作模式，等 turn/start 确认目标后再投递先到的通知。按轮校验原生线程权限和模型强度。可信项目核验生效的 MCP 配置。子任务停止仅通过当前活动轮次投递。
 * @updated 2027-01-01T20:59:23+08:00
 */
import { z } from 'zod';
import {
  engineInputSchema,
  engineTurnSchema,
  type EngineEvent,
} from '#shared/sessions/interop/index.js';
import { startCodexTransport, type CodexMessage } from '#server/infra/agent/codex/transport.js';
import { handshake, inspectProfile } from './profile.js';
import { rejectRequest } from './approvals.js';
import { policy } from './policy.js';
import { history } from './history.js';
import { commandInput } from './skills.js';
import { createTurn } from './turn.js';
import {
  cursor,
  startup,
  thread,
  turn,
  type Approval,
  type CodexOptions,
  type Input,
  type Transport,
} from './types.js';

async function initialize(
  transport: Transport,
  options: z.infer<typeof startup>,
  host?: CodexOptions['host'],
) {
  const { cwd, binding } = options;
  await handshake(transport, true);
  const models =
    host || options.trustedRoot
      ? await inspectProfile(transport, cwd, options.personal, options.trustedRoot)
      : [];
  if (host) {
    const model = models.find((item) => item.model === host.model);
    if (!model) throw new Error('model_unavailable');
    if (options.codexEffort && !model.efforts.includes(options.codexEffort))
      throw new Error('codex_effort_unavailable');
  }
  const selected = policy(options.codexAccess);
  const mcp = host ? startup.shape.mcp.unwrap().parse(await host.connect(transport)) : options.mcp;
  const threadId = binding.nativeSessionId;
  if (threadId) {
    // Verify the stored owner before supplying a cwd override on resume.
    const stored = await transport.request(
      'thread/read',
      { threadId, includeTurns: false },
      z.object({ thread }),
    );
    if (stored.thread.id !== threadId || stored.thread.cwd !== cwd)
      throw new Error('thread_mismatch');
  }
  const result = await transport.request(
    threadId ? 'thread/resume' : 'thread/start',
    {
      ...(threadId ? { threadId, excludeTurns: true } : {}),
      cwd,
      ...selected.params,
      // Session-local configuration only. CLI settings are never written to disk by Atelier.
      ...(mcp
        ? {
            config: {
              ...(host && { web_search: 'disabled' }),
              mcp_servers: { atelier: { ...mcp, required: true } },
            },
          }
        : {}),
    },
    z.object({
      thread,
      cwd: z.string(),
      approvalPolicy: z.unknown(),
      approvalsReviewer: z.string(),
      sandbox: z.object({
        type: z.string(),
        networkAccess: z.boolean().optional(),
        writableRoots: z.array(z.string()).optional(),
      }),
      turnsBackwardsCursor: cursor.optional(),
    }),
  );
  if (
    result.cwd !== cwd ||
    result.thread.cwd !== cwd ||
    (threadId && result.thread.id !== threadId)
  )
    throw new Error('thread_mismatch');
  selected.verify(result);
  return {
    threadId: result.thread.id,
    history: threadId ? await history(transport, threadId, result.turnsBackwardsCursor) : [],
  };
}

export async function openCodexSession(options: CodexOptions) {
  options.signal?.throwIfAborted();
  const config = startup.parse(options);
  const { binding, timeoutMs } = config;
  let active: ReturnType<typeof createTurn> | undefined;
  let opening = false;
  let disconnected: string | undefined;
  let earlyBytes = 0;
  const early: CodexMessage[] = [];
  const transport = startCodexTransport({
    ...config,
    controlled: Boolean(options.host || config.trustedRoot),
    validateTrust: options.validateTrust,
    nativeShell: config.codexAccess !== undefined,
    executable: config.executable ?? 'codex',
    signal: options.signal,
    receive(message, bytes) {
      if (active) active.receive(message);
      else if (opening) {
        earlyBytes += bytes;
        if (early.length >= 256 || earlyBytes > 2 * 1024 * 1024)
          void transport.close('queue_overflow');
        else early.push(message);
      } else rejectRequest(transport, message);
    },
    disconnected(reason) {
      disconnected = reason;
      active?.disconnect(reason);
    },
  });
  try {
    const { threadId, history } = await initialize(transport, config, options.host);
    if (disconnected) throw new Error(disconnected);
    async function* run(
      runId: string,
      value: Input,
      signal?: AbortSignal,
    ): AsyncGenerator<EngineEvent, void> {
      const input = engineInputSchema.parse(value);
      engineTurnSchema.shape.runId.parse(runId);
      if (input.type !== 'start' || opening || active) throw new Error('inactive_or_busy');
      if (options.host && input.model !== options.host.model) throw new Error('model_unavailable');
      signal?.throwIfAborted();
      opening = true;
      const cancel = () => active?.interrupt();
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        const content = await commandInput(
          transport,
          config.cwd,
          { ...config, signal },
          input,
          config.codexEffort,
        );
        signal?.throwIfAborted();
        const result = await transport.request(
          'turn/start',
          {
            threadId,
            model: input.model,
            effort: config.codexEffort,
            clientUserMessageId: input.messageId,
            ...content,
          },
          z.object({ turn }),
        );
        active = createTurn(
          transport,
          threadId,
          {
            sessionId: binding.sessionId,
            generation: binding.generation,
            runId,
            turnId: result.turn.id,
          },
          timeoutMs,
          config.cwd,
          options.host?.authority.begin(threadId, result.turn.id),
        );
        opening = false;
        try {
          for (const message of early) active.receive(message);
          if (result.turn.status !== 'inProgress' && !active.done)
            active.receive({ method: 'turn/completed', params: { threadId, turn: result.turn } });
        } catch {
          void transport.close('invalid_frame');
        }
        early.length = earlyBytes = 0;
        if (disconnected) active.disconnect(disconnected);
        else if (signal?.aborted) active.interrupt();
        yield* active.events();
      } finally {
        signal?.removeEventListener('abort', cancel);
        if (!active?.done) await transport.close('abandoned_turn');
        active = undefined;
        opening = false;
        early.length = earlyBytes = 0;
      }
    }
    return {
      binding: { ...binding, nativeSessionId: threadId },
      history,
      run,
      approvalKind: (requestId: string, itemId: string, summary: string) =>
        active?.approvalKind(requestId, itemId, summary),
      async stopChild(threadId: string, itemId: string) {
        if (!active) throw new Error('inactive_turn');
        await active.stopChild(threadId, itemId);
      },
      async steer(input: Input) {
        if (!active) throw new Error('inactive_turn');
        await active.steer(input);
      },
      reply(answer: Approval) {
        return active?.reply(answer) ?? false;
      },
      close() {
        return transport.close();
      },
    };
  } catch (error) {
    await transport.close();
    throw error;
  }
}
