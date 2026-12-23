/**
 * @file 装配并行分支编排工作台运行时、独立后台调度器与瞬态 SSE 事件同步。
 * @implementation 协调 BranchOrchestrationService、BranchWaveScheduler、HTTP 路由与优雅停机，保持 server/app.ts 精简并通过既有的 ephemeral SSE 通道广播状态变化。
 * @updated 2026-12-23T05:31:00-08:00
 */
import { createBranchOrchestrationRoutes } from '#server/http/branch-orchestration/routes.js';
import {
  createBranchOrchestrationService,
  createBranchWaveScheduler,
  type BranchOrchestrationService,
  type BranchWaveScheduler,
} from '#server/modules/branch-orchestration/index.js';
import { readWorktreeRootSettings } from '#server/modules/git/index.js';
import type { Store } from '#server/store.js';

export interface BranchOrchestrationRuntime {
  readonly service: BranchOrchestrationService;
  readonly scheduler: BranchWaveScheduler;
  readonly route: ReturnType<typeof createBranchOrchestrationRoutes>;
  close(): Promise<void>;
}

export function createBranchOrchestrationRuntime({
  store,
  enabled,
}: {
  store: Store;
  enabled?: boolean;
}): BranchOrchestrationRuntime {
  let schedulerRef: BranchWaveScheduler | null = null;

  const resolveProjectRoot = (projectId: string): string | null => {
    try {
      return store.get('projects', projectId).path;
    } catch {
      return null;
    }
  };

  const service = createBranchOrchestrationService({
    repo: store.repos.branchOrchestration,
    resolveProjectRoot,
    resolveWorktreeRoot: () => readWorktreeRootSettings(store).effectiveRoot,
    hooks: {
      onHeavyOpStart: (projectId) => {
        schedulerRef?.enterHeavyOperation(projectId);
      },
      onHeavyOpEnd: (projectId) => {
        schedulerRef?.leaveHeavyOperation(projectId);
      },
      onMutation: (projectId, waveId, reason) => {
        schedulerRef?.notifyActivity(projectId, waveId, {
          resetBackoff: true,
          reason,
        });
      },
    },
  });

  const scheduler = createBranchWaveScheduler({
    repo: store.repos.branchOrchestration,
    service,
    ...(enabled !== undefined ? { enabled } : {}),
    onStateChanged: (payload) => {
      try {
        store.events.emit('ephemeral', {
          type: 'branch_orchestration.updated',
          payload,
        });
      } catch {
        /* Ignore ephemeral SSE broadcast errors during shutdown. */
      }
    },
  });
  schedulerRef = scheduler;
  scheduler.start();

  const route = createBranchOrchestrationRoutes(service, { scheduler });

  return {
    service,
    scheduler,
    route,
    close: () => scheduler.stop(),
  };
}
