/**
 * @file 注册主会话可寻址的子任务和持久角色工具。
 * @implementation 复核主调用者及宿主权限，等待有独立中断和进度回执，正常返回时领取结算结果。
 * @updated 2027-01-02T16:10:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import { subagentSlugSchema } from '#shared/subagents/schema.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import type { TeamRoleApproval } from '#server/modules/subagents/index.js';
import { teamMessageSchema, teamSpawnSchema, type TeamTask } from '../team/scheduler-types.js';
import { teamRoleToolInputSchema } from './team-types.js';
import type { RunMcpToolHost, ToolRegistration } from './types.js';

export const teamGuidance = [
  'Use team tools for parallel assignments, individually addressable tasks, and follow-ups on the original child. Spawn independent assignments before waiting. Include one bounded assignment per child.',
  'Use tools under the mcp__atelier__ namespace: spawn_agent, list_agents, wait_agent, send_message, interrupt_agent, resume_agent, close_agent, manage_agent.',
  'Use existing native Agent assignments for explicit role targets already mounted this turn. Never substitute another role for a named target.',
  'Temporary team assignments do not create a persistent role. Use manage_agent only when asked to manage persistent roles. After listing or enabling a role, use its roleSlug in spawn_agent; a stale version must be listed again.',
  'For corrections or follow-ups, use send_message with the original task id and a new message id. Resume retries an interrupted task only where the host can verify safety.',
  'Use wait_agent to collect actual completion and follow-up receipts before summarizing. A pending or steered response is progress only. Use send_message to apply a correction and wait again for settlement.',
].join('\n');

function teamToolAvailable(host: RunMcpToolHost) {
  const { team, run, projectId } = host;
  return Boolean(
    team &&
    projectId &&
    projectId === run.projectId &&
    host.allowed('read') &&
    !run.purpose &&
    !run.agent &&
    !run.advisor &&
    !run.sideChat &&
    !run.scheduleMeta &&
    !run.channelRouteRevision &&
    !run.literalInitialPrompt &&
    !run.retryOf,
  );
}

const publicText = (value?: string) =>
  value === undefined ? undefined : redactSecrets(value, 'diagnostic');

function taskReceipt(task: TeamTask) {
  const receiptText = (value?: string) =>
    publicText(task.nativeThreadId ? value?.replaceAll(task.nativeThreadId, '[已隐藏]') : value);
  return {
    id: publicText(task.id),
    name: publicText(task.name),
    status: task.status,
    turn: task.turn,
    role: task.role,
    dependsOn: task.dependsOn?.map(publicText),
    readOnly: task.readOnly,
    createdAt: task.createdAt,
    startedAt: task.startedAt,
    finishedAt: task.finishedAt,
    result: receiptText(task.result),
    error: receiptText(task.error),
    retryable: task.retryable,
    closed: task.closed,
    messages: task.messages.map(({ id, status, turn }) => ({ id: publicText(id), status, turn })),
  };
}

function approvalSummary(operation: TeamRoleApproval) {
  const verb = {
    create: operation.enable ? '创建角色并启用自动委派' : '创建角色',
    update: '更新角色描述',
    enable: '启用角色自动委派',
    revoke: '撤销角色自动委派授权',
  }[operation.action];
  return [
    `${verb} ${operation.name ?? operation.id ?? ''}`,
    operation.target,
    operation.tools?.join(', '),
    `版本 ${operation.version}`,
    operation.before === undefined ? undefined : `原描述 ${operation.before}`,
    operation.after,
  ]
    .filter(Boolean)
    .join('\n');
}

export function registerTeamTools(host: RunMcpToolHost, { custom, mcpTools }: ToolRegistration) {
  const { team, run } = host;
  if (!team || !teamToolAvailable(host)) return;
  const taskId = { id: teamSpawnSchema.shape.id };
  const canWrite = () => (host.getCurrentRun?.() ?? run).mode === 'edit' && host.allowed('write');
  const verify = (name: string, id: string) => {
    host.toolSignal().throwIfAborted();
    host.verifyCurrent();
    const tool = host.getTool(id);
    if (
      !teamToolAvailable(host) ||
      tool.id !== id ||
      tool.name !== `mcp__atelier__${name}` ||
      tool.runId !== run.id ||
      tool.sessionId !== run.sessionId ||
      tool.subagentId !== undefined ||
      tool.endedAt ||
      (tool.status !== 'running' && tool.status !== 'awaiting_permission')
    )
      throw new AppError('TEAM_TOOL_DENIED', '团队工具仅允许当前主会话使用。', 403);
  };
  const add = <S extends z.ZodRawShape>(
    name: string,
    description: string,
    schema: S,
    use: (args: z.infer<z.ZodObject<S>>, id: string) => Promise<unknown>,
    read = false,
  ) =>
    mcpTools.push(
      custom(
        name,
        description,
        schema,
        async (args, id) => {
          verify(name, id);
          return use(args, id);
        },
        { alwaysLoad: true, annotations: { readOnlyHint: read } },
      ),
    );

  add(
    'spawn_agent',
    'Start a distinct child task. Use a stable unique id for safe retries and readOnly for exploration. For edits declare the files to modify in writes. Independent assignments can run concurrently. For an existing authorized role pass roleSlug from manage_agent or its exact role identity. Set model or effort only when requested by the user or role configuration.',
    { ...teamSpawnSchema.shape, roleSlug: subagentSlugSchema.optional() },
    async ({ roleSlug, ...task }) => {
      if (task.role && roleSlug) throw new AppError('INVALID_INPUT', '请只提供一种角色引用。', 400);
      if (!task.readOnly && !canWrite())
        throw new AppError('TEAM_TOOL_DENIED', '当前运行只允许只读团队任务。', 403);
      return taskReceipt(await team.spawn(task, roleSlug));
    },
  );
  add(
    'list_agents',
    'List public receipts and current states for this team.',
    {},
    async () => ({ tasks: team.list().map(taskReceipt) }),
    true,
  );
  add(
    'wait_agent',
    'Wait up to 30 seconds for selected team tasks to settle, or all current tasks if ids is omitted. A user correction can release the wait while child tasks continue. Wait again to collect completion receipts.',
    { ids: z.array(taskId.id).min(1).max(64).optional() },
    async ({ ids }, id) => {
      const active = host.toolSignal();
      const interrupt = host.teamWaits?.teamWaitSignal(id);
      const timeout = AbortSignal.timeout(30_000);
      const scope = AbortSignal.any(interrupt ? [active, timeout, interrupt] : [active, timeout]);
      try {
        return { status: 'settled', tasks: (await team.wait(ids, scope)).map(taskReceipt) };
      } catch (error) {
        active.throwIfAborted();
        if (!scope.aborted || error !== scope.reason) throw error;
        verify('wait_agent', id);
        const selected = ids ? new Set(ids) : undefined;
        return {
          status: interrupt?.aborted ? 'steered' : 'pending',
          tasks: team
            .list()
            .filter((task) => !selected || selected.has(task.id))
            .map(taskReceipt),
        };
      }
    },
    true,
  );
  add(
    'send_message',
    'Send a correction to an active task or follow up in the same completed child thread. Use a stable unique message id.',
    { ...taskId, message: teamMessageSchema.strict() },
    async ({ id, message }) => taskReceipt(team.send(id, message)),
  );
  add(
    'interrupt_agent',
    'Stop only this task, including any pending child tool approvals.',
    taskId,
    async ({ id }) => taskReceipt(team.stop(id)),
  );
  add(
    'resume_agent',
    'Resume this same interrupted task when the host reports it can be retried safely.',
    taskId,
    async ({ id }) => taskReceipt(team.resume(id)),
  );
  add(
    'close_agent',
    'Close an individual finished task and release its retained thread.',
    taskId,
    async ({ id }) => taskReceipt(team.closeAgent(id)),
  );
  add(
    'manage_agent',
    'List persistent project roles, create a read-only role, update its description, or enable or revoke the exact version. For enable or revoke, a roleSlug from this turn also identifies the listed version. Set enable:true on create when requested so writing and enabling share one approval.',
    { operation: teamRoleToolInputSchema },
    async ({ operation }, toolCallId) => {
      if (operation.action !== 'list' && !canWrite())
        throw new AppError('TEAM_TOOL_DENIED', '当前运行只允许读取持久角色。', 403);
      return team.mutateRole(operation, async (details) => {
        verify('manage_agent', toolCallId);
        await host.verifyDispatch();
        if (!host.native) {
          const decision = await host.approve(
            {
              toolCallId,
              kind: 'mcp',
              command: approvalSummary(details),
              reason: '批准此项目角色及其具体版本的变更。',
            },
            host.toolSignal(),
          );
          if (!z.looseObject({ status: z.literal('allowed') }).safeParse(decision).success)
            return false;
        }
        await host.verifyDispatch();
        verify('manage_agent', toolCallId);
        return canWrite();
      });
    },
  );
}
