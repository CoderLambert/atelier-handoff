/**
 * @file 处理引擎原生请求与工作台审批的隔离和关联。
 * @implementation 只将驱动明确识别的单次请求交给人工审批。异步等待期间继续消费停止、断线和原生终态，迟到决定不再发送。显式 Codex 原生单次命令仍需人工批准。
 * @updated 2027-01-01T19:35:00+08:00
 */
import { randomUUID } from 'node:crypto';
import type { EngineTurn } from '#shared/sessions/interop/index.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import type { createTrace } from './trace.js';
import type { EngineContext, EngineSession, Request } from './types.js';

export function createApprovals(
  context: EngineContext,
  session: EngineSession,
  trace: ReturnType<typeof createTrace>,
  fail: (reason: Error) => void,
) {
  const { signal, run, host, verifyDispatch, verifyCurrent } = context;
  const seen = new Set<string>();
  const active = new Map<string, AbortController>();

  async function decide(request: Request, toolCallId: string, scope: AbortSignal) {
    if (
      !session.capabilities.approvals ||
      request.origin !== 'native' ||
      request.summary.length > 4096 ||
      redactSecrets(request.summary, 'checkpoint') !== request.summary
    )
      return false;
    const kind = session.prepareApproval?.(request);
    const codexNative =
      session.binding.engine === 'codex' &&
      (run.config.codexAccess === 'read-only' || run.config.codexAccess === 'auto');
    if (kind !== 'mcp' && (kind !== 'command' || (run.mode !== 'edit' && !codexNative)))
      return false;
    await verifyDispatch();
    scope.throwIfAborted();
    const approval = await host.permissions.request(
      run,
      context.workingDirectory,
      {
        kind,
        toolCallId,
        command: request.summary,
        reason: session.binding.engine + ' · native',
        requireManual: true,
      },
      scope,
    );
    await verifyDispatch();
    return (
      approval.status === 'allowed' &&
      approval.runId === run.id &&
      approval.sessionId === run.sessionId &&
      approval.toolCallId === toolCallId
    );
  }

  function request(route: EngineTurn, payload: Request) {
    const { requestId, itemId, origin } = payload;
    const key = JSON.stringify([origin, requestId]);
    if (seen.has(key) || seen.size >= 1024 || active.size >= 32 || active.has(itemId))
      throw new Error('invalid_approval');
    seen.add(key);
    const existing = trace.operation(itemId);
    const toolCallId = existing ?? randomUUID();
    if (!existing) host.recorder.createTool(toolCallId, 'native_approval', {});
    if (trace.getTool(toolCallId).endedAt) throw new Error('stale_approval');
    const pending = new AbortController();
    active.set(itemId, pending);
    const scope = AbortSignal.any([signal, pending.signal]);
    const reply = async () => {
      const allowed = await decide(payload, toolCallId, scope).catch(() => false);
      if (scope.aborted) return;
      verifyCurrent();
      const decision = allowed ? 'allow' : 'deny';
      const sent = session.reply({ ...route, requestId, itemId, origin, decision });
      active.delete(itemId);
      trace.event('engine.approval', {
        ...route,
        requestId,
        itemId,
        origin,
        decision,
        sent,
        toolCallId,
      });
      if (!existing || !sent || !allowed)
        host.recorder.finishTool(
          toolCallId,
          !sent ? 'unknown' : allowed ? true : 'denied',
          decision,
        );
    };
    void reply().catch(() => fail(new Error('approval_reply_failed')));
  }
  return {
    request,
    cancel(itemId: string) {
      active.get(itemId)?.abort();
      active.delete(itemId);
    },
  };
}
