/**
 * @file 管理父运行内的原生子代理派发、分支中止信号与工具归属。
 * @implementation 逐实例绑定工具与 Profile 守卫，预留和工具归属时复核；独立管理启动、后台交接、终态及点名结果。
 * @updated 2027-01-02T02:12:00+08:00
 */
import type { AgentDefinition, Query } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import type { Subagent } from '#shared/run/subagents.js';
import { AppError, now, type Run } from '#shared/types.js';
import { agentTaskFrames } from './task-frames.js';

export const agentKinds = { 'atelier-explore': 'explore', 'atelier-worker': 'worker' } as const;
const isBuiltin = (name: string): name is keyof typeof agentKinds =>
  Object.hasOwn(agentKinds, name);
const dispatchSchema = z.object({
  description: z.string().trim().min(1).max(180),
  prompt: z.string().trim().min(1).max(20_000),
  subagent_type: z.string().min(1),
  run_in_background: z.boolean().optional(),
});
const startedSchema = agentTaskFrames.started.extend({ subagent_type: z.string().optional() });
const reportSchema = z.object({
  status: z.literal('completed'),
  agentId: z.string().optional(),
  agentType: z.string().optional(),
  content: z.array(z.object({ type: z.literal('text'), text: z.string() })),
});
const handoffSchema = z.object({ status: z.literal('async_launched'), agentId: z.string() });
type EndStatus = Exclude<Subagent['status'], 'running'>;
type TaskFrame = z.infer<typeof agentTaskFrames.base>;
type Terminal = z.infer<typeof agentTaskFrames.terminal>;

interface Journal {
  startSubagent(value: Subagent): void;
  finishSubagent(id: string, runId: string, status: EndStatus, summary: string | null): void;
}
interface ProfileGuard {
  verify(): void;
  attachments: boolean;
}
interface DynamicRole {
  tools: readonly string[];
  verify?: () => void;
  profile?: ProfileGuard;
}
interface Task {
  agentType: string;
  role?: DynamicRole;
  kind: Subagent['kind'];
  title: string;
  toolUseId: string;
  taskId?: string;
  sdkRunId?: string;
  background?: boolean;
  handoffAgentId?: string;
  terminal?: Terminal;
  moveRejected?: boolean;
  controller?: AbortController;
}

export class SubagentRun {
  private readonly tasks = new Map<string, Task>();
  // Keep IDs for the entire run: late frames must never bind to a later instance.
  private readonly bySdkId = new Map<string, string>();
  private readonly reserved = new Set<string>();
  private readonly roles = new Map<string, DynamicRole>();
  private readonly identities = new Map<
    string,
    Pick<Subagent, 'displayName' | 'roleVersion' | 'roleSource'>
  >();
  private readonly targets = new Map<string, 'unavailable' | 'pending' | 'started' | 'reported'>();

  bindDelegation(input: {
    agents: Record<string, AgentDefinition>;
    automatic?: readonly string[];
    guards?: ReadonlyMap<string, () => void>;
    requested: readonly string[];
    unavailable: readonly string[];
    identities?: ReadonlyMap<string, Pick<Subagent, 'displayName' | 'roleVersion' | 'roleSource'>>;
    profileGuards?: ReadonlyMap<string, ProfileGuard>;
  }) {
    if (this.roles.size || this.targets.size || this.reserved.size)
      throw new Error('本轮委派已装配。');
    const dynamicAgents: Record<string, AgentDefinition> = {};
    for (const name of input.unavailable) this.targets.set(name, 'unavailable');
    for (const name of [...input.requested, ...(input.automatic ?? [])]) {
      if (this.targets.has(name)) continue;
      if (!isBuiltin(name)) {
        const definition = Object.hasOwn(input.agents, name) ? input.agents[name] : undefined;
        if (!Array.isArray(definition?.tools) || Object.hasOwn(Object.prototype, name)) {
          this.targets.set(name, 'unavailable');
          continue;
        }
        const identity = input.identities?.get(name);
        const profile = input.profileGuards?.get(name);
        if ((identity?.roleSource === 'project_profile') !== Boolean(profile)) {
          this.targets.set(name, 'unavailable');
          continue;
        }
        if (identity) this.identities.set(name, { ...identity });
        this.roles.set(name, {
          tools: Object.freeze([...definition.tools]),
          verify: input.guards?.get(name),
          profile: profile && { ...profile },
        });
        dynamicAgents[name] = { ...definition, tools: [...definition.tools] };
      }
      if (input.requested.includes(name)) this.targets.set(name, 'pending');
    }
    return {
      dynamicAgents,
      automatic: input.automatic ?? [],
      requested: this.namesFor('pending'),
      unavailable: this.namesFor('unavailable'),
    };
  }

  endDelegationTurn() {
    // Live input reuses this SDK connection, but must not inherit manual grants.
    this.roles.clear();
  }

  private namesFor(status: 'unavailable' | 'pending' | 'started') {
    return [...this.targets].filter(([, value]) => value === status).map(([name]) => name);
  }

  delegationFailure() {
    const missing = this.namesFor('pending');
    const unavailable = this.namesFor('unavailable');
    const incomplete = this.namesFor('started');
    return (
      [
        unavailable.length && `子代理不可用，未派发：${unavailable.join('、')}`,
        missing.length && `子代理未派发：${missing.join('、')}`,
        incomplete.length && `子代理未完成或缺少报告：${incomplete.join('、')}`,
      ]
        .filter(Boolean)
        .join('；') || null
    );
  }

  constructor(
    private readonly run: Pick<Run, 'id' | 'sessionId'>,
    private readonly sdkSessionId: string,
    private readonly native: boolean,
    private readonly journal: Journal,
    private readonly onFinish: (id: string, status: EndStatus, summary: string | null) => void,
  ) {}

  get active() {
    return this.tasks.size > 0;
  }

  get hasBackground() {
    return [...this.tasks.values()].some((task) => task.background);
  }

  isActive(id: string): boolean {
    const task = this.tasks.get(id);
    return !!task?.taskId && !task.terminal && !task.controller?.signal.aborted;
  }

  isBackground(id: string) {
    return this.tasks.get(id)?.background === true;
  }

  branchSignal(id: string): AbortSignal | undefined {
    return this.tasks.get(id)?.controller?.signal;
  }

  ensureBranchSignal(id: string): AbortSignal {
    const task = this.tasks.get(id);
    if (!task || !this.isActive(id)) throw new Error('当前子任务身份无效或已结束。');
    task.controller ??= new AbortController();
    return task.controller.signal;
  }

  canMove(id: string) {
    const task = this.tasks.get(id);
    return this.native && !!task?.taskId && !task.background && !task.moveRejected;
  }

  async moveToBackground(sdk: Pick<Query, 'backgroundTasks'>, id: string) {
    const task = this.tasks.get(id);
    if (!task || task.background) return;
    const moved = await sdk.backgroundTasks(task.toolUseId);
    if (this.tasks.get(id) !== task) return;
    if (moved) task.background = true;
    else if (!task.background && !task.terminal) {
      task.moveRejected = true;
      throw new AppError('LIVE_INPUT_UNAVAILABLE', '当前运行无法插入消息。', 409);
    }
  }

  async stop(sdk: Pick<Query, 'stopTask'>, id: string): Promise<void> {
    const task = this.tasks.get(id);
    const sdkId = task?.taskId;
    if (!task || !sdkId) throw new AppError('SUBAGENT_NOT_ACTIVE', '子任务已结束或尚未就绪。', 409);
    // Abort workbench-owned approvals and commands independently of the parent run.
    task.controller ??= new AbortController();
    const stopping = sdk.stopTask(sdkId);
    task.controller.abort();
    await stopping;
  }

  reserve(id: string, toolUseId: string, input: unknown) {
    const args = dispatchSchema.strict().parse(input);
    if (!this.native && args.run_in_background) throw new Error('受控子代理只能在前台运行。');
    const agentType = args.subagent_type;
    const role = this.roles.get(agentType);
    if (!isBuiltin(agentType) && !role) throw new Error('此子代理不在本轮可委派名单中。');
    if (!toolUseId || id !== `${this.run.id}:${toolUseId}` || this.reserved.has(id))
      throw new Error('子任务标识无效或已分配。');
    role?.verify?.();
    role?.profile?.verify();
    this.reserved.add(id);
    this.tasks.set(id, {
      agentType,
      role,
      kind: isBuiltin(agentType) ? agentKinds[agentType] : 'explore',
      title: args.description,
      toolUseId,
    });
    return this.native ? args : { ...args, run_in_background: false };
  }

  started(input: unknown) {
    const parsed = startedSchema.safeParse(input);
    if (!parsed.success || parsed.data.session_id !== this.sdkSessionId) return;
    const message = parsed.data;
    if (!message.tool_use_id || !message.task_id) return;
    const id = `${this.run.id}:${message.tool_use_id}`;
    const task = this.tasks.get(id);
    if (
      !task ||
      task.taskId ||
      task.toolUseId !== message.tool_use_id ||
      (message.subagent_type !== undefined && message.subagent_type !== task.agentType) ||
      this.bySdkId.has(message.task_id)
    )
      return;
    this.journal.startSubagent({
      id,
      runId: this.run.id,
      sessionId: this.run.sessionId,
      kind: task.kind,
      ...(task.role && {
        agentType: task.agentType,
        displayName: task.agentType,
        ...this.identities.get(task.agentType),
      }),
      title: task.title,
      status: 'running',
      summary: null,
      startedAt: now(),
      endedAt: null,
    });
    if (this.targets.get(task.agentType) === 'pending') this.targets.set(task.agentType, 'started');
    task.taskId = message.task_id;
    task.sdkRunId = message.run_id;
    this.bySdkId.set(message.task_id, id);
    if (this.native && message.is_backgrounded) task.background = true;
    if (task.handoffAgentId && task.handoffAgentId !== message.task_id)
      this.finish(id, 'failed', '子代理后台交接与当前任务不匹配。');
  }

  actor(sdkAgentId: string, agentType?: string) {
    const id = this.bySdkId.get(sdkAgentId);
    const task = id ? this.tasks.get(id) : undefined;
    if (!id || !task || (agentType !== undefined && agentType !== task.agentType))
      throw new Error('当前子任务身份无效或已结束。');
    const { role } = task;
    role?.verify?.();
    role?.profile?.verify();
    return {
      id,
      kind: task.kind,
      ...(role && { tools: role.tools, attachments: role.profile?.attachments === true }),
    };
  }

  taskId(appTaskId: string): string | undefined {
    return this.tasks.get(appTaskId)?.taskId;
  }

  private matches(task: Task, message: TaskFrame) {
    return (
      message.session_id === this.sdkSessionId &&
      task.sdkRunId === message.run_id &&
      (message.tool_use_id === undefined || task.toolUseId === message.tool_use_id)
    );
  }

  updated(input: unknown) {
    if (!this.native) return;
    const parsed = agentTaskFrames.updated.safeParse(input);
    if (!parsed.success) return;
    const id = this.bySdkId.get(parsed.data.task_id);
    const task = id ? this.tasks.get(id) : undefined;
    if (task && this.matches(task, parsed.data)) task.background = true;
  }

  notify(input: unknown) {
    const parsed = agentTaskFrames.terminal.safeParse(input);
    if (!parsed.success) return false;
    const message = parsed.data;
    const id = this.bySdkId.get(message.task_id);
    const task = id ? this.tasks.get(id) : undefined;
    if (!id || !task || !this.matches(task, message)) return false;
    // Foreground completion is recorded from the Agent hook, which carries the full report.
    const terminal = (task.terminal ??= message);
    if (task.handoffAgentId === message.task_id || terminal.status !== 'completed')
      this.finishFromNotice(id, terminal);
    return true;
  }

  private finishFromNotice(id: string, terminal: Terminal) {
    this.finish(
      id,
      terminal.reason === 'worker_restart' ? 'interrupted' : terminal.status,
      terminal.summary,
    );
  }

  report(id: string, output: unknown) {
    const task = this.tasks.get(id);
    if (!task) return;
    const handoff = handoffSchema.safeParse(output);
    if (this.native && handoff.success) {
      const agentId = handoff.data.agentId;
      if (
        (task.taskId && task.taskId !== agentId) ||
        (task.handoffAgentId && task.handoffAgentId !== agentId)
      ) {
        this.finish(id, 'failed', '子代理后台交接与当前任务不匹配。');
        return;
      }
      task.background = true;
      task.handoffAgentId = agentId;
      if (task.terminal) this.finishFromNotice(id, task.terminal);
      return;
    }
    const report = reportSchema.safeParse(output);
    if (
      !task.taskId ||
      !report.success ||
      (report.data.agentType !== undefined && report.data.agentType !== task.agentType) ||
      (report.data.agentId !== undefined && report.data.agentId !== task.taskId)
    ) {
      this.finish(id, 'failed', !task.taskId ? '子代理未派发。' : '子代理未返回匹配的已完成报告。');
      return;
    }
    const summary = report.data.content
      .map(({ text }) =>
        text
          .replace(/^<tools-used-before-summary>[^<]*<\/tools-used-before-summary>\s*/, '')
          .trim(),
      )
      .filter(Boolean)
      .join('\n\n');
    this.finish(id, 'completed', summary || null);
  }

  finish(id: string, status: EndStatus, summary: string | null) {
    const task = this.tasks.get(id);
    if (!task) return;
    if (task.controller?.signal.aborted && status === 'completed') {
      status = 'stopped';
      summary = null;
    }
    const preview = summary?.slice(0, 16_000) ?? null;
    if (task.taskId) {
      this.journal.finishSubagent(id, this.run.id, status, preview);
      if (
        status === 'completed' &&
        preview?.trim() &&
        this.targets.get(task.agentType) === 'started'
      )
        this.targets.set(task.agentType, 'reported');
    }
    this.tasks.delete(id);
    task.controller?.abort();
    this.onFinish(id, status, preview);
  }

  close(status: EndStatus, reason: string) {
    for (const id of [...this.tasks.keys()]) this.finish(id, status, reason);
  }
}
