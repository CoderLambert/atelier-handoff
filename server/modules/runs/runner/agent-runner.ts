/**
 * @file 编排智能体运行生命周期、实时输入插入与取消控制。
 * @implementation 向普通运行传递可选的学习观察和经验读取端口，保持侧聊隔离。
 * @updated 2027-01-01T01:57:00+08:00
 */
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { BashControl } from '#shared/run/bash-execution.js';
import { AppError, type Run } from '#shared/types.js';
import type { PermissionService } from '#server/infra/agent/permissions.js';
import type { FileRecords } from '#server/infra/attachments/artifacts.js';
import type { DesktopBrowserAccess } from '#server/infra/desktop/browser-access.js';
import { McpSessions } from '#server/infra/skills/extension-mcp.js';
import type { EnabledMcp } from '#server/infra/skills/extensions.js';
import type { RunSkill } from '#server/infra/skills/run-skills.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import type { Store } from '#server/store.js';
import type { RunMcpToolHost } from '../mcp-tools/index.js';
import type { RunCancelReason } from '../run-outcome.js';
import { defaultAgentRuntimeAdapter, type AgentRuntimeAdapter } from '../sdk/runtime-adapter.js';
import { executeSideDiscussion } from '../side-chat/discussion.js';
import { ProjectWrites } from '../tools/invocation-gate.js';
import type { CompactForkTranscript } from './compact-resume.js';
import { executeAgentRun } from './execute-run.js';
import type { AttachmentImages, LiveInput, LiveRun, Runner } from './types.js';

export type { AttachmentImages, LiveInput, Runner } from './types.js';

export class AgentRunner implements Runner {
  experience?: Runner['experience'];
  learning?: Runner['learning'];
  tickets?: RunMcpToolHost['tickets'];
  branchOrchestration?: RunMcpToolHost['branchOrchestration'];
  pluginLifecycle?: RunMcpToolHost['pluginLifecycle'];
  pluginStorage?: RunMcpToolHost['pluginStorage'];
  pluginWorkerHost?: RunMcpToolHost['pluginWorkerHost'];
  lsp?: RunMcpToolHost['lsp'];
  terminals?: RunMcpToolHost['terminals'];
  quickCommands?: RunMcpToolHost['quickCommands'];
  resolveModelPricing?: Runner['resolveModelPricing'];
  private readonly active = new Map<string, LiveRun>();
  private readonly writes = new ProjectWrites();

  constructor(
    private readonly store: Store,
    private readonly permissions: PermissionService,
    private readonly files: FileRecords,
    private readonly mcpSessions = new McpSessions(),
    private readonly browserAccess?: DesktopBrowserAccess,
    private readonly verifyWorkspace?: (run: Run) => Promise<void>,
    private readonly onInputCheckpoint?: (sessionId: string) => void,
    private readonly schedules?: RunMcpToolHost['schedules'],
    private readonly runtimeAdapter: AgentRuntimeAdapter = defaultAgentRuntimeAdapter,
    private readonly forkTranscript?: CompactForkTranscript,
  ) {}

  start(
    run: Run,
    input: string,
    mcp: EnabledMcp[] = [],
    skills: RunSkill[] = [],
    validateAgent?: () => void,
    images?: AttachmentImages,
    promptMessageId?: NonNullable<SDKUserMessage['uuid']>,
  ): Promise<void> {
    const live: LiveRun = { cancellation: new AbortController(), done: Promise.resolve() };
    this.active.set(run.id, live);
    live.done = (
      run.sideChat?.mode === 'discussion'
        ? executeSideDiscussion({
            store: this.store,
            run,
            input,
            live,
            validate: validateAgent,
            images,
            promptMessageId,
            timeout: () => this.cancel(run.id, 'timeout'),
          })
        : executeAgentRun(
            {
              experience: this.experience,
              learning: this.learning,
              store: this.store,
              permissions: this.permissions,
              files: this.files,
              mcpSessions: this.mcpSessions,
              writes: this.writes,
              runtimeAdapter: this.runtimeAdapter,
              browserAccess: this.browserAccess,
              verifyWorkspace: this.verifyWorkspace,
              onInputCheckpoint: this.onInputCheckpoint,
              schedules: this.schedules,
              forkTranscript: this.forkTranscript,
              tickets: this.tickets,
              branchOrchestration: this.branchOrchestration,
              pluginLifecycle: this.pluginLifecycle,
              pluginStorage: this.pluginStorage,
              pluginWorkerHost: this.pluginWorkerHost,
              lsp: this.lsp,
              terminals: this.terminals,
              quickCommands: this.quickCommands,
              resolveModelPricing: this.resolveModelPricing,
              cancel: (id, reason) => this.cancel(id, reason),
              cleanError: (error, maxChars) => this.clean(error, maxChars),
            },
            run,
            input,
            live,
            mcp,
            skills,
            validateAgent,
            images,
            promptMessageId,
          )
    ).finally(() => this.active.delete(run.id));
    return live.done;
  }

  insert(id: string, message: LiveInput): void | Promise<void> {
    const live = this.active.get(id);
    if (!live?.insert || live.cancellation.signal.aborted)
      throw new AppError(
        'LIVE_INPUT_UNAVAILABLE',
        '当前轮尚未就绪或已经结束，消息仍在队列中。',
        409,
      );
    return live.insert(message);
  }

  hasLiveInputSlot(id: string) {
    const live = this.active.get(id);
    return Boolean(live?.insert && !live.cancellation.signal.aborted && live.hasLiveInputSlot?.());
  }

  canInsertNext(id: string) {
    return this.active.get(id)?.canInsertNext?.() === true;
  }

  canInsertNow(id: string) {
    return this.active.get(id)?.canInsertNow?.();
  }

  async controlBash(runId: string, toolId: string, action: BashControl['action']) {
    const live = this.active.get(runId);
    if (!live?.controlBash || live.cancellation.signal.aborted)
      throw new AppError('BASH_CONTROL_UNAVAILABLE', '命令所属运行已结束或尚未就绪。', 409);
    await live.controlBash(toolId, action);
  }

  async stopSubagent(runId: string, subagentId: string) {
    const live = this.active.get(runId);
    if (!live?.stopSubagent || live.cancellation.signal.aborted)
      throw new AppError('SUBAGENT_NOT_ACTIVE', '子任务已结束或无法停止。', 409);
    await live.stopSubagent(subagentId);
  }

  private cancel(id: string, reason: NonNullable<LiveRun['reason']>): void {
    const live = this.active.get(id);
    if (!live || live.reason) return;
    live.reason = reason;
    const run = this.store.update('runs', id, { status: 'stopping' });
    this.store.event(id, run.sessionId, 'run.status_changed', { status: 'stopping', reason });
    this.permissions.cancelRun(id);
    live.cancellation.abort();
  }

  stop(id: string, reason: RunCancelReason = 'user'): void {
    this.cancel(id, reason);
  }

  async shutdown(): Promise<void> {
    const tasks = [...this.active.entries()];
    for (const [id] of tasks) this.cancel(id, 'shutdown');
    await Promise.all(tasks.map(([, live]) => live.done));
    await this.mcpSessions.shutdown();
  }

  private clean(error: unknown, maxChars = 2000): string {
    const text =
      error instanceof Error ? error.message : typeof error === 'string' ? error : '执行失败。';
    return redactSecrets(text, 'diagnostic').slice(0, maxChars);
  }
}
