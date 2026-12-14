/**
 * @file 装配运行的任务规划权限、提示与持久化。
 * @implementation 在当前运行有效时原子替换清单并记录事件，支持扁平清单与按需启用的 SDK Tasks DAG 依赖图。
 * @updated 2026-12-14T00:26:00+08:00
 */
import { AppError } from '#shared/errors.js';
import { channelAssistantProjectId } from '#shared/channels/channels.js';
import type { AgentCapability, Run } from '#shared/types.js';
import type { Store } from '#server/store.js';
import { buildTaskPlanGuidance, nativeTaskPlanningTools } from './guidance.js';
import { RunTaskGraph, sdkTaskGraphTools } from './task-graph.js';

export function createRunPlanning(
  store: Pick<Store, 'transaction' | 'update' | 'event'>,
  run: Run,
  verifyCurrent: () => void,
  options?: { delegate?: boolean },
) {
  const hasCapability = (capability: AgentCapability) =>
    run.projectId !== null &&
    run.projectId !== channelAssistantProjectId &&
    (!run.agent || run.agent.capabilities.includes(capability));
  const canPlan = run.taskPlanning?.mode !== 'off' && hasCapability('plan');
  const taskGraphEnabled =
    canPlan &&
    (options?.delegate ?? false) &&
    (run.taskPlanning?.taskGraph === true || process.env.ATELIER_ENABLE_TASK_GRAPH === '1');
  const taskGraph = taskGraphEnabled ? new RunTaskGraph(run.plan) : undefined;
  const planGuidance = buildTaskPlanGuidance(
    canPlan
      ? { ...(run.taskPlanning ?? { mode: 'auto' }), taskGraph: taskGraphEnabled }
      : { mode: 'off' },
  );
  return {
    taskGraphEnabled,
    taskGraph,
    enableTasksEnv: taskGraphEnabled ? ('1' as const) : ('0' as const),
    enabledNativeTools: !canPlan
      ? []
      : taskGraphEnabled
        ? [...sdkTaskGraphTools]
        : ['TodoWrite'],
    disabledNativeTools: !canPlan
      ? nativeTaskPlanningTools
      : taskGraphEnabled
        ? ['TodoWrite']
        : [...sdkTaskGraphTools],
    planGuidance,
    allowed: (capability: AgentCapability) =>
      capability === 'plan' ? canPlan : hasCapability(capability),
    updatePlan(plan: Run['plan'], updateOptions?: { syncGraph?: boolean }) {
      verifyCurrent();
      if (!canPlan) throw new AppError('AGENT_CAPABILITY_DENIED', '本轮未开放任务清单。', 403);
      if (taskGraph && updateOptions?.syncGraph !== false) taskGraph.replaceFromFlatPlan(plan);
      store.transaction(() => {
        store.update('runs', run.id, { plan });
        store.event(run.id, run.sessionId, 'plan.updated', { plan });
      });
    },
  };
}
