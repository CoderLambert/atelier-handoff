/**
 * @file 定义委派调度器依赖的宿主端口。
 * @implementation 仅在协作服务装配时引入运行启动、排队与停止端口，约束工具注册对调度器的依赖。
 * @updated 2027-01-01T03:23:00+08:00
 */
import type { Grant } from './types.js';
import type { Store } from '#server/store.js';
import type { DevelopmentWorktrees } from '#server/modules/git/index.js';
import type { Runner } from '../runner/types.js';
import type { StartRun } from '../create-run.js';
import type { MessageQueue } from '../message-queue.js';
import type { createExecutionSlots } from '../execution-slots.js';
export interface Options {
  store: Store;
  runner: Pick<Runner, 'stop'>;
  createRun: StartRun;
  messageQueue: Pick<MessageQueue, 'hasPending'>;
  execution: Pick<
    ReturnType<typeof createExecutionSlots>,
    'sameSessionRunning' | 'assertExecutionSlot'
  >;
  worktrees: Pick<DevelopmentWorktrees, 'directory' | 'assertUnlocked'>;
  /** Both endpoints, their engine and the disclosed references need current grants. */
  authorize(request: Grant): boolean;
}
