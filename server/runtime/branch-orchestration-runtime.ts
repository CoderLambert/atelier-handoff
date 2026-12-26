/**
 * @file 装配并行分支编排工作台运行时、通用任务日志流（LogStream）、独立后台调度器、主会话极简 MCP 工具与瞬态 SSE 事件同步。
 * @implementation 协调 LogStreamService、BranchOrchestrationService、BranchWaveScheduler、Runner MCP 宿主接口、HTTP 路由与优雅停机，保持 server/app.ts 精简并通过既有的 ephemeral SSE 通道广播状态与实时日志增量信标。
 * @updated 2026-12-26T12:20:00+08:00
 */
import { join } from 'node:path';
import { createBranchOrchestrationRoutes } from '#server/http/branch-orchestration/routes.js';
import { createLogStreamRoutes } from '#server/http/log-streams/routes.js';
import {
  createBranchOrchestrationService,
  createBranchWaveScheduler,
  type BranchOrchestrationService,
  type BranchWaveScheduler,
} from '#server/modules/branch-orchestration/index.js';
import { readWorktreeRootSettings } from '#server/modules/git/index.js';
import {
  createLogStreamService,
  type LogStreamService,
} from '#server/modules/log-streams/index.js';
import type { BranchOrchestrationToolService } from '#server/modules/runs/mcp-tools/types.js';
import type { Store } from '#server/store.js';

export interface BranchOrchestrationRuntime {
  readonly logStreams: LogStreamService;
  readonly service: BranchOrchestrationService;
  readonly scheduler: BranchWaveScheduler;
  readonly mcpHost: BranchOrchestrationToolService;
  readonly route: ReturnType<typeof createBranchOrchestrationRoutes>;
  close(): Promise<void>;
}

export function createBranchOrchestrationRuntime({
  store,
  runner,
  enabled,
}: {
  store: Store;
  runner?: { branchOrchestration?: BranchOrchestrationToolService };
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

  const logStreams = createLogStreamService({
    storageDir: join(store.directory, 'log-streams'),
    onUpdate: (payload) => {
      try {
        store.events.emit('ephemeral', {
          type: 'log_stream.updated',
          payload,
        });
      } catch {
        /* Ignore ephemeral SSE broadcast errors during shutdown. */
      }
    },
  });

  const service = createBranchOrchestrationService({
    repo: store.repos.branchOrchestration,
    logStreams,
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

  const mcpHost: BranchOrchestrationToolService = {
    hasActiveWaves: (projectId) =>
      store.repos.branchOrchestration
        .listActiveWaves()
        .some((wave) => wave.projectId === projectId),
    getActiveSummary: (projectId) => scheduler.getActiveSummary(projectId),
    refreshStatus: (projectId, waveId) =>
      scheduler.pollNow(projectId, waveId, { respectCooldown: true }),
    sendTaskFollowUp: async (projectId, waveId, taskId, input, signal) => {
      const res = await service.sendTaskFollowUp(
        projectId,
        waveId,
        taskId,
        { promptText: input.prompt },
        signal,
      );
      return {
        taskId: res.taskId,
        status: res.status,
        turnCount: res.turnCount,
        maxTurns: res.maxTurns,
      };
    },
    verifyTask: async (projectId, waveId, taskId, input, signal) => {
      const res = await service.verifyTask(projectId, waveId, taskId, input ?? {}, signal);
      const passedCount = res.commandResults.filter(
        (item) => item.exitCode === 0 && !item.timedOut,
      ).length;
      return {
        taskId: res.task.id,
        status: res.task.status,
        passed: res.ok,
        summary: res.ok
          ? `Verified ${res.headCommit.slice(0, 8)} (${passedCount}/${res.commandResults.length} commands passed)`
          : `Verification failed (${passedCount}/${res.commandResults.length} commands passed, ${res.outOfScopeFiles.length} out-of-scope files)`,
      };
    },
    closeTask: (projectId, waveId, taskId) => {
      const res = service.closeTask(projectId, waveId, taskId);
      return {
        taskId: res.taskId,
        status: res.status,
      };
    },
    reopenTask: (projectId, waveId, taskId) => {
      const detail = service.reopenTask(projectId, waveId, taskId);
      const task = detail.tasks.find((item) => item.id === taskId);
      return {
        taskId,
        status: task?.status ?? 'draft',
      };
    },
  };
  if (runner) runner.branchOrchestration = mcpHost;

  const logStreamRoute = createLogStreamRoutes(logStreams);
  const orchestrationRoute = createBranchOrchestrationRoutes(service, { scheduler });
  const route: ReturnType<typeof createBranchOrchestrationRoutes> = (ctx) =>
    logStreamRoute(ctx) || orchestrationRoute(ctx);

  return {
    logStreams,
    service,
    scheduler,
    mcpHost,
    route,
    async close() {
      if (runner && runner.branchOrchestration === mcpHost) {
        runner.branchOrchestration = undefined;
      }
      await Promise.all([scheduler.stop(), logStreams.close()]);
    },
  };
}
