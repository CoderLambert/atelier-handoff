/**
 * @file 将外部引擎的读屏和输入限定在当前会话、工作树及人工终端连接。
 * @implementation 每个运行目录独立保留主代理已观察的终端代次。附着、人工输入或授权变化时要求重新观察。
 * @updated 2027-01-01T02:43:47+08:00
 */
import { AppError } from '#shared/errors.js';
import { resolveRunScope, runScopeKey } from '#shared/run/scope.js';
import { terminalAttachment, type AgentTerminalListItem } from '#shared/terminal/agent.js';
import type { ToolExecutionContext } from '#server/modules/runs/capabilities/contract/types.js';
import type { TerminalToolService } from '../types.js';
import type { TerminalToolHost } from './schemas.js';
import { resolveTargetTerminal } from './validation.js';

function denied(): never {
  throw new AppError('FORBIDDEN', '终端授权已变化或来源不明，请重新确认当前会话和终端。', 403);
}

function inScope(item: AgentTerminalListItem, context: ToolExecutionContext) {
  const binding = item[terminalAttachment];
  return (
    !!binding &&
    context.scope.kind === 'workspace' &&
    binding.sessionId === context.sessionId &&
    binding.projectId === context.scope.projectId &&
    binding.worktreeId === (context.scope.worktreeId ?? null)
  );
}

function attached(item: AgentTerminalListItem, context: ToolExecutionContext) {
  if (!inScope(item, context)) denied();
  const binding = item[terminalAttachment];
  if (!binding?.attachmentId || !binding.isCurrent())
    throw new AppError('TERMINAL_NOT_READY', '终端尚未附着或用户已接管，请重新观察。', 409);
  return {
    binding,
    baseline: JSON.stringify([
      context.runId,
      context.generation,
      context.sessionId,
      item.terminalId,
      binding.attachmentId,
      binding.inputSeq,
    ]),
  };
}

/** IA06 verifyTarget for terminal_input. A model can select an ID, never the attachment or actor. */
export function terminalTargetBaseline(
  terminals: TerminalToolService,
  args: Record<string, unknown>,
  context: ToolExecutionContext,
): string {
  if (context.actor.kind !== 'main' || typeof args.terminalId !== 'string' || !args.terminalId)
    denied();
  const item = resolveTargetTerminal(terminals, context.sessionId, args.terminalId);
  return attached(item, context).baseline;
}

export function createTerminalAccess(host: TerminalToolHost) {
  const observed = new Map<string, string>();
  function verify(context: ToolExecutionContext, write = false) {
    context.signal.throwIfAborted();
    host.verifyCurrent();
    const current = host.getCurrentRun?.() ?? (write ? undefined : host.run);
    if (
      !current ||
      current.sessionId !== context.sessionId ||
      current.id !== context.runId ||
      (current.status !== 'running' && current.status !== 'awaiting_permission') ||
      current.projectId !== host.projectId ||
      runScopeKey(resolveRunScope(current)) !== runScopeKey(context.scope) ||
      !host.isPluginEnabled?.('atelier.terminal', host.projectId) ||
      !['main', 'subagent'].includes(context.actor.kind) ||
      (!host.allowed('read') && !host.allowed('command'))
    )
      denied();
    if (write) {
      const tool = host.getTool?.(context.toolCallId);
      if (
        context.actor.kind !== 'main' ||
        current.mode !== 'edit' ||
        current.retryOf ||
        !host.allowed('command') ||
        !tool ||
        tool.id !== context.toolCallId ||
        tool.sessionId !== current.sessionId ||
        tool.runId !== current.id ||
        tool.subagentId ||
        tool.status !== 'running' ||
        tool.name !== 'mcp__atelier__terminal_input'
      )
        denied();
    }
  }

  function pin(item: AgentTerminalListItem, context: ToolExecutionContext, write = false) {
    verify(context, write);
    const { binding, baseline } = attached(item, context);
    if (write && observed.get(item.terminalId) !== baseline)
      throw new AppError('FORBIDDEN', '请先用 terminal_snapshot 核对当前附着的目标终端。', 403);
    let sent = false;
    function check() {
      try {
        verify(context, write);
        if (!binding.isCurrent()) denied();
      } catch (error) {
        if (!sent) throw error;
        // A partially delivered action cannot be reported as a safe pre-execution refusal.
        throw new AppError('RUN_STOPPED', '终端输入已中止，部分内容可能已送达，请人工核对。', 409);
      }
    }
    return {
      check,
      verifyWrite() {
        check();
        sent = true;
      },
      finish(terminalId: string) {
        check();
        if (item.terminalId !== terminalId) denied();
        if (!write && context.actor.kind === 'main') observed.set(terminalId, baseline);
      },
    };
  }
  return { verify, inScope, pin };
}

export type TerminalAccess = ReturnType<typeof createTerminalAccess>;
