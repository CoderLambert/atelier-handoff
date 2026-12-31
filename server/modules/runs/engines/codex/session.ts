/**
 * @file 为单个 Atelier 会话和代次打开原生 Codex 线程。
 * @implementation 在握手和配置核验后注入单轮受控服务。按线程恢复历史，等 turn/start 确认目标后再投递先到的通知。
 * @updated 2027-01-01T03:11:44+08:00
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

const page = z.object({ data: z.array(turn).max(100), nextCursor: cursor });
async function history(transport: Transport, threadId: string, first?: string | null) {
  const turns: z.infer<typeof turn>[] = [];
  const cursors = new Set<string>();
  let next = first;
  do {
    if (next) {
      if (cursors.has(next) || cursors.size >= 100) throw new Error('pagination_limit');
      cursors.add(next);
    }
    const result = await transport.request(
      'thread/turns/list',
      { threadId, cursor: next, sortDirection: 'desc', limit: 100, itemsView: 'notLoaded' },
      page,
    );
    if (result.data.some((entry) => entry.status === 'inProgress')) throw new Error('active_turn');
    turns.push(...result.data);
    next = result.nextCursor;
  } while (next);
  return turns;
}

async function initialize(
  transport: Transport,
  options: z.infer<typeof startup>,
  host?: CodexOptions['host'],
) {
  const { cwd, binding } = options;
  await handshake(transport);
  if (host && !(await inspectProfile(transport, cwd)).includes(host.model))
    throw new Error('model_unavailable');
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
      approvalPolicy: 'on-request',
      approvalsReviewer: 'user',
      sandbox: 'read-only',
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
      sandbox: z.object({ type: z.string(), networkAccess: z.boolean().optional() }),
      turnsBackwardsCursor: cursor.optional(),
    }),
  );
  if (
    result.cwd !== cwd ||
    result.thread.cwd !== cwd ||
    (threadId && result.thread.id !== threadId)
  )
    throw new Error('thread_mismatch');
  if (
    result.sandbox.type !== 'readOnly' ||
    result.sandbox.networkAccess !== false ||
    result.approvalPolicy !== 'on-request' ||
    result.approvalsReviewer !== 'user'
  )
    throw new Error('unsafe_policy');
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
    controlled: Boolean(options.host),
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
      signal?.throwIfAborted();
      opening = true;
      const cancel = () => active?.interrupt();
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        const result = await transport.request(
          'turn/start',
          {
            threadId,
            model: input.model,
            clientUserMessageId: input.messageId,
            input: [{ type: 'text', text: input.text }],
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
      approvedRequest: (requestId: string, itemId: string) =>
        active?.approvedRequest(requestId, itemId) === true,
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
