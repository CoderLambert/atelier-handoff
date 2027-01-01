/**
 * @file 串联一次工具调用的审批、目标复核、取消与终态记录。
 * @implementation 绑定现有 PermissionService 和单次票据，审批后重新读取基线，按写入确认状态处理超时，持久化终态优先于迟到成功回执。
 * @updated 2027-01-01T02:29:32+08:00
 */
import { AppError } from '#shared/errors.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import { ToolInvocationGate } from '#server/modules/runs/tools/invocation-gate.js';
import type { ToolExecutionContext } from '../contract/types.js';
import { checkGrant, denied } from '../authorization/check.js';
import { safeText, summarize } from './output.js';
import type { Approve, Binding, Connection, DispatchHost, Receipt } from './types.js';

interface Invocation {
  host: DispatchHost;
  bound: Connection;
  binding: Binding;
  pageSource?: Binding;
  args: Record<string, unknown>;
  context: ToolExecutionContext;
  timedOut: () => boolean;
  invoke: (approve: Approve) => Promise<unknown>;
}

function outcome(error: unknown, call: Invocation, unconfirmed: boolean): Receipt['status'] {
  const { host, context, timedOut } = call;
  if (context.signal.aborted)
    return unconfirmed ? 'unknown' : timedOut() ? 'timed_out' : 'canceled';
  const status = host.permissionStatus(context.toolCallId);
  if (status === 'expired') return 'timed_out';
  if (status === 'canceled') return 'canceled';
  if (status === 'denied') return 'denied';
  if (error instanceof AppError) {
    if (error.status === 403 || error.code === 'OPERATION_CHANGED') return 'denied';
    if (error.code === 'RUN_STOPPED') return unconfirmed ? 'unknown' : 'canceled';
    if (error.status === 504 || error.code === 'MCP_TIMEOUT' || error.code === 'PERMISSION_EXPIRED')
      return unconfirmed ? 'unknown' : 'timed_out';
  }
  return 'failed';
}

export async function execute(call: Invocation): Promise<Receipt> {
  const {
    host,
    bound,
    binding: { descriptor: tool },
    args,
    context,
    invoke,
  } = call;
  const { toolCallId: id, signal, actor } = context;
  const subagentId = actor.kind === 'subagent' ? actor.subagentId : undefined;
  const gate = new ToolInvocationGate();
  const verify = () => {
    if (call.pageSource) checkGrant(host, bound, call.pageSource.descriptor, context);
    return checkGrant(host, bound, tool, context);
  };
  const target = () => host.verifyTarget(tool, structuredClone(args), context);
  const name = 'mcp__atelier__' + tool.publicName;
  host.recorder.createTool(id, name, JSON.parse(safeText(args)), subagentId);
  let enteredHandler = false;
  let unconfirmed = false;
  let resolving = false;
  let settled = false;

  async function run() {
    verify();
    const baseline = await target();
    if (!baseline) denied();
    verify();
    const ticket = gate.issue(id, name, args, subagentId);
    const recheck = async () => {
      if ((await target()) !== baseline) denied();
      verify();
    };
    const approve: Approve = async (operation, requestedSignal) => {
      if (settled || resolving || operation.toolCallId !== id) denied();
      resolving = true;
      unconfirmed = false;
      const combined = AbortSignal.any([signal, requestedSignal]);
      combined.throwIfAborted();
      const permission = await host.permissions.request(
        verify(),
        host.workingDirectory,
        {
          ...operation,
          reason: redactSecrets(operation.reason, 'diagnostic'),
          ...(operation.command !== undefined && {
            command: redactSecrets(operation.command, 'diagnostic'),
          }),
        },
        combined,
      );
      combined.throwIfAborted();
      if (
        permission.status !== 'allowed' ||
        permission.toolCallId !== id ||
        permission.runId !== bound.runId ||
        permission.sessionId !== bound.sessionId ||
        permission.subagentId !== subagentId
      )
        denied();
      await recheck();
      combined.throwIfAborted();
      unconfirmed = tool.access !== 'read' && enteredHandler;
      return permission;
    };
    if (tool.access === 'approval') {
      const operation = host.prepareApproval?.(tool, structuredClone(args), context);
      if (!operation) denied();
      if (operation !== 'handler') await approve({ ...operation, toolCallId: id }, signal);
    }
    verify();
    if (!gate.claim(ticket, name, args)) denied();
    unconfirmed = tool.access !== 'read';
    enteredHandler = true;
    const result = await invoke(approve);
    try {
      verify();
    } catch (error) {
      if (unconfirmed) throw new AppError('RUN_STOPPED', 'Tool grant expired', 409);
      throw error;
    }
    unconfirmed = false;
    return summarize(tool, id, result);
  }

  let abort = (): void => {};
  const interrupted = new Promise<never>((_, reject) => {
    abort = () => reject(new Error('Interrupted'));
    signal.addEventListener('abort', abort, { once: true });
  });
  let receipt: Receipt;
  let output: string;
  try {
    const work = run();
    const auditLate = () => {
      if (!settled) return;
      try {
        host.event('tool.late', { toolCallId: id });
      } catch {
        // A canceled tool can outlive the runtime store. Never re-open it for a late result.
        console.warn('[tool-dispatch] late receipt after shutdown');
      }
    };
    void work.then(auditLate, auditLate);
    ({ receipt, output } = await Promise.race([work, interrupted]));
    signal.throwIfAborted();
  } catch (error) {
    const status = outcome(error, call, unconfirmed);
    output = status;
    receipt = { status, toolCallId: id, summary: output, truncated: false, sourceTruncated: false };
  } finally {
    settled = true;
    signal.removeEventListener('abort', abort);
    gate.clear();
  }
  try {
    const { status } = receipt;
    const saved = host.recorder.finishTool(
      id,
      status === 'succeeded'
        ? true
        : status === 'failed'
          ? false
          : status === 'canceled'
            ? 'stopped'
            : status,
      output,
    );

    if (saved) {
      // The recorder preserves a concurrent permission denial or stop, even when the handler returned.
      if (status !== 'succeeded' || saved.status === 'succeeded') return receipt;
      if (saved.status === 'denied' || saved.status === 'canceled')
        return {
          toolCallId: id,
          status: saved.status,
          summary: saved.status,
          truncated: false,
          sourceTruncated: false,
        };
    }
  } catch {
    // Do not retry a terminal write: the database may have committed before notification failed.
    console.warn('[tool-dispatch] terminal receipt unavailable');
  }
  const status = enteredHandler && tool.access !== 'read' ? 'unknown' : 'failed';
  return {
    toolCallId: id,
    status,
    summary: status,
    truncated: false,
    sourceTruncated: false,
  } satisfies Receipt;
}
