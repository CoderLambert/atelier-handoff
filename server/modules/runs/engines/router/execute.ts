/**
 * @file 编排受控会话的建连、恢复、取消与持久化收尾。
 * @implementation 核对一次性委派预留，普通运行比较写入代次与原生线程。停止时先撤销工具与审批，等驱动中断回执，关闭本轮连接后再发布一次终态。
 * @updated 2027-01-01T20:35:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { activeStatuses, now, type Run } from '#shared/types.js';
import { engineBindingSchema, engineCapabilitiesSchema } from '#shared/sessions/interop/index.js';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import { resolveRunOutcome } from '#server/modules/runs/run-outcome.js';
import { finalizeUnfinishedRunTools } from '#server/modules/runs/recovery.js';
import type { AgentRunContext, LiveRun } from '#server/modules/runs/runner/types.js';
import { takeReservation } from '#server/modules/runs/collaboration/reservation.js';
import { stale, unsupported } from './selection.js';
import { createEngineContext } from './context.js';
import { consume } from './consume.js';
import { createTrace } from './trace.js';
import type { Binding, EngineFactory, EngineSession } from './types.js';

interface Execution {
  ctx: AgentRunContext;
  run: Run;
  live: LiveRun;
  external: { open: EngineFactory; binding: Binding };
  inputText: string;
  promptMessageId?: string;
  validateAgent?: () => void;
}

export async function executeExternalRun({
  ctx,
  run,
  live,
  external,
  inputText,
  promptMessageId,
  validateAgent,
}: Execution) {
  const { id, sessionId, projectId } = run;
  const { store } = ctx;
  const trace = createTrace(ctx, run, promptMessageId);
  if (!projectId) unsupported();
  const workingDirectory = run.workspacePath ?? store.get('projects', projectId).path;
  const binding = store.transaction(() => {
    const initial = store.get('runs', id);
    if (
      initial.status !== 'queued' ||
      initial.sessionId !== sessionId ||
      initial.projectId !== projectId
    )
      stale();
    const advanced =
      takeReservation(store, run, external.binding) ??
      store.interop.advanceBinding(sessionId, external.binding.generation);
    if (!advanced) stale();
    trace.initialize();
    store.update('runs', id, { status: 'running', startedAt: now() });
    trace.event('run.status_changed', {
      status: 'running',
      engine: advanced.engine,
      generation: advanced.generation,
    });
    return advanced;
  });
  const scope = new ResourceScope();
  const end = new AbortController();
  const signal = AbortSignal.any([live.cancellation.signal, end.signal]);
  const context = createEngineContext(
    ctx,
    run,
    binding,
    workingDirectory,
    signal,
    trace,
    validateAgent,
  );
  let session: EngineSession | undefined;
  let failure: string | null = null;
  let cleanupUncertain = false;
  let terminal: Awaited<ReturnType<typeof consume>>;
  let sent = false;
  if (run.config.limitExecution)
    scope.setTimeout(() => ctx.cancel(id, 'timeout'), run.config.timeoutMs);
  try {
    await context.verifyDispatch();
    await resolveProjectPath(workingDirectory, '', { directory: true });
    context.verifyCurrent();
    session = await external.open(context);
    await context.verifyDispatch();
    const attached = engineBindingSchema.parse(session.binding);
    const capabilities = engineCapabilitiesSchema.parse(session.capabilities);
    if (binding.nativeSessionId && !capabilities.resume) unsupported();
    if (
      !attached.nativeSessionId ||
      !isDeepStrictEqual({ ...attached, nativeSessionId: binding.nativeSessionId }, binding) ||
      !store.interop.attachThread(sessionId, binding.generation, attached.nativeSessionId)
    )
      stale();
    binding.nativeSessionId = attached.nativeSessionId;
    let fail: (reason: Error) => void = () => {};
    const failed = new Promise<never>((_, reject) => {
      fail = reject;
    });
    scope.setInterval(() => {
      try {
        trace.flush();
      } catch {
        fail(new Error('trace_flush_failed'));
      }
    }, 80);
    const cancel = () => scope.setTimeout(() => fail(new Error('interrupt_timeout')), 8000);
    signal.addEventListener('abort', cancel, { once: true });
    scope.add(() => signal.removeEventListener('abort', cancel));
    sent = true;
    terminal = await Promise.race([
      consume(context, live, session, trace, inputText, promptMessageId ?? randomUUID(), fail),
      failed,
    ]);
    if (!terminal || terminal.status !== 'completed')
      failure = ctx.cleanError(terminal?.reason ?? terminal?.status ?? 'engine_disconnected');
  } catch (error) {
    failure = ctx.cleanError(error);
    if (!signal.aborted)
      trace.event('sdk.error', { stage: sent ? 'stream' : 'startup', engine: binding.engine });
  } finally {
    scope.dispose();
    live.insert = live.hasLiveInputSlot = live.canInsertNow = undefined;
    end.abort();
    ctx.permissions.cancelRun(id);
    try {
      await session?.close();
    } catch (error) {
      cleanupUncertain = true;
      failure = ctx.cleanError(error);
    }
    if (sent && live.reason === 'user' && terminal?.status !== 'stopped') {
      cleanupUncertain = true;
      failure = '无法确认原生轮次已停止，请核对执行结果。';
    }
    const outcome = resolveRunOutcome({
      cancelReason: live.reason ?? (terminal?.status === 'stopped' ? 'user' : undefined),
      hasFinalResult: !sent || terminal?.status === 'completed' || terminal?.status === 'failed',
      cleanupUncertain,
      failure,
    });
    live.stopSubagent = undefined;
    store.transaction(() => {
      trace.children.close();
      if (!activeStatuses.includes(store.get('runs', id).status)) return;
      trace.flush();
      finalizeUnfinishedRunTools(store, id, {
        output: '结果未知，请核对执行记录。',
        emitFinishedEvent: true,
      });
      store.update('runs', id, { ...outcome, endedAt: now() });
      store.update('sessions', sessionId, { updatedAt: now() });
      trace.event('run.finished', {
        status: outcome.status,
        reason: outcome.reason,
        engine: binding.engine,
        generation: binding.generation,
      });
    });
  }
}
