/**
 * @file 统一解析 SDK 任务帧并维护单一前台工具与后台交接协调视图。
 * @implementation 共享 local_agent 与 local_bash 的 task_started/task_updated/task_notification 帧校验，集中持有活跃工具表与前台/后台判定。
 * @updated 2027-01-02T15:00:00+08:00
 */
import type { Query } from '@anthropic-ai/claude-agent-sdk';
import { AppError } from '#shared/errors.js';
import type { BashTaskReceipt, NativeBashTasks } from '#server/infra/agent/native-bash.js';
import type { SubagentRun } from '#server/infra/agent/subagent-run.js';

export {
  agentTaskFrames,
  bashTaskFrames,
  sdkTaskBackgroundPatchSchema,
  sdkTaskIdentifierSchema,
  sdkTaskRestartReasonSchema,
  sdkTaskTerminalStatusSchema,
} from './task-frames.js';

export interface RunningToolEntry {
  useId?: string;
  subagentId?: string;
}

export type TaskBackgroundControl = Pick<Query, 'backgroundTasks' | 'stopTask'>;

type SubagentTaskSlice = Pick<
  SubagentRun,
  'active' | 'hasBackground' | 'isBackground' | 'canMove' | 'moveToBackground'
>;
type BashTaskSlice = Pick<
  NativeBashTasks,
  'hasDeferredReceipt' | 'isBackground' | 'canMove' | 'control'
>;
type SubagentFrameConsumer = SubagentTaskSlice &
  Pick<SubagentRun, 'started' | 'updated' | 'notify'>;
type BashFrameConsumer = BashTaskSlice & Pick<NativeBashTasks, 'started' | 'updated' | 'terminal'>;

export interface SdkTaskCoordinationView {
  readonly hasBash: boolean;
  readonly hasActiveSubagents: boolean;
  readonly hasDeferredWork: boolean;
  foregroundTools(): string[];
  isForeground(id: string): boolean;
  canBackground(id: string): boolean;
  backgroundTool(sdk: TaskBackgroundControl, id: string): Promise<void>;
}

/** Creates the narrow foreground/background coordination view shared with LiveTurnCoordinator. */
export function createTaskCoordinationView(options: {
  runningTools: ReadonlyMap<string, RunningToolEntry>;
  subagents: SubagentTaskSlice;
  bash?: BashTaskSlice;
  isTeamWait?: (id: string) => boolean;
}): SdkTaskCoordinationView {
  const { runningTools, subagents, bash } = options;

  function isForeground(id: string): boolean {
    const entry = runningTools.get(id);
    return Boolean(
      entry &&
      !entry.subagentId &&
      !bash?.isBackground(id) &&
      !subagents.isBackground(id) &&
      !options.isTeamWait?.(id),
    );
  }

  function foregroundTools(): string[] {
    return [...runningTools].filter(([id]) => isForeground(id)).map(([id]) => id);
  }

  function canBackground(id: string): boolean {
    const useId = runningTools.get(id)?.useId;
    if (!useId || !(subagents.canMove(id) || bash?.canMove(id))) return false;
    let count = 0;
    for (const call of runningTools.values()) {
      if (call.useId === useId) count++;
    }
    return count === 1;
  }

  async function backgroundTool(sdk: TaskBackgroundControl, id: string): Promise<void> {
    if (!canBackground(id))
      throw new AppError('LIVE_INPUT_UNAVAILABLE', '当前运行无法插入消息。', 409);
    if (subagents.canMove(id)) await subagents.moveToBackground(sdk, id);
    else if (bash) await bash.control(sdk, id, 'background');
  }

  return {
    get hasBash() {
      return Boolean(bash);
    },
    get hasActiveSubagents() {
      return subagents.active;
    },
    get hasDeferredWork() {
      return Boolean(bash?.hasDeferredReceipt || subagents.hasBackground);
    },
    foregroundTools,
    isForeground,
    canBackground,
    backgroundTool,
  };
}

/** Coordinates SDK task frames and owns the single live tool registry for a run. */
export class SdkTaskCoordinator implements SdkTaskCoordinationView {
  private readonly activeTools = new Map<string, RunningToolEntry>();
  private readonly teamWaits = new Map<
    string,
    { work: Promise<unknown>; interrupt: AbortController }
  >();
  private readonly view: SdkTaskCoordinationView;

  constructor(
    private readonly subagents: SubagentFrameConsumer,
    private readonly bash?: BashFrameConsumer,
  ) {
    this.view = createTaskCoordinationView({
      runningTools: this.activeTools,
      subagents,
      bash,
      isTeamWait: (id) => this.teamWaits.has(id),
    });
  }

  get runningTools(): ReadonlyMap<string, RunningToolEntry> {
    return this.activeTools;
  }

  get hasBash() {
    return this.view.hasBash;
  }

  get hasActiveSubagents() {
    return this.view.hasActiveSubagents;
  }

  get hasDeferredWork() {
    return this.view.hasDeferredWork;
  }

  trackTool(id: string, entry: RunningToolEntry): void {
    this.activeTools.set(id, entry);
  }

  untrackTool(id: string): void {
    this.activeTools.delete(id);
  }

  trackTeamWait(id: string, work: Promise<unknown>) {
    const interrupt = new AbortController();
    this.teamWaits.set(id, { work, interrupt });
    return () => this.teamWaits.delete(id);
  }

  teamWaitSignal(id: string) {
    return this.teamWaits.get(id)?.interrupt.signal;
  }

  isTeamWaitWork(work: Promise<unknown>) {
    return [...this.teamWaits.values()].some((wait) => wait.work === work);
  }

  get hasTeamWait() {
    return this.teamWaits.size > 0;
  }

  teamWaitCheckpoint() {
    const waits = [...this.teamWaits.values()];
    return () => {
      for (const { interrupt } of waits) interrupt.abort();
    };
  }

  foregroundTools(): string[] {
    return this.view.foregroundTools();
  }

  isForeground(id: string): boolean {
    return this.view.isForeground(id);
  }

  canBackground(id: string): boolean {
    return this.view.canBackground(id);
  }

  backgroundTool(sdk: TaskBackgroundControl, id: string): Promise<void> {
    return this.view.backgroundTool(sdk, id);
  }

  handleStarted(frame: unknown): void {
    const taskType =
      typeof frame === 'object' && frame !== null && 'task_type' in frame
        ? frame.task_type
        : undefined;
    if (taskType === 'local_agent') {
      this.subagents.started(frame);
      return;
    }
    if (taskType === 'local_bash') {
      this.bash?.started(frame);
      return;
    }
    this.subagents.started(frame);
    this.bash?.started(frame);
  }

  handleUpdated(frame: unknown): void {
    this.subagents.updated(frame);
    this.bash?.updated(frame);
  }

  handleNotification(frame: unknown): {
    subagentFinished: boolean;
    bashReceipt?: BashTaskReceipt;
  } {
    const subagentFinished = this.subagents.notify(frame);
    const bashReceipt = this.bash?.terminal(frame);
    return { subagentFinished, bashReceipt };
  }
}
