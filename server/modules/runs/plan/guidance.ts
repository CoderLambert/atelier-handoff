/**
 * @file 解析本轮规划策略并生成工具和系统提示共用的模式约束。
 * @implementation 解析模式和自定义拆分提示，要求按真实交付阶段合并清单更新。
 * @updated 2026-11-30T01:00:00+08:00
 */
import { z } from 'zod';
import {
  defaultTaskPlanningPrompt,
  type TaskPlanningMode,
  type TaskPlanningPolicy,
  type TaskPlanningSettings,
} from '#shared/run/task-planning.js';
import type { Run } from '#shared/types.js';

export const taskPlanSteps = z
  .array(
    z.object({
      content: z.string().trim().min(1).max(1000),
      status: z.enum(['pending', 'in_progress', 'completed']),
    }),
  )
  .max(30);

export const nativeTaskPlanningTools = [
  'TodoWrite',
  'TaskCreate',
  'TaskGet',
  'TaskList',
  'TaskUpdate',
];

export function resolveTaskPlanning(
  settings: TaskPlanningSettings,
  model: string,
  agent: Run['agent'],
): TaskPlanningPolicy {
  const mode =
    agent && !agent.capabilities.includes('plan')
      ? 'off'
      : (settings.modelOverrides.find((override) => override.model === model)?.mode ??
        settings.mode);
  return {
    mode,
    ...(mode !== 'off' && settings.prompt !== null ? { prompt: settings.prompt } : {}),
    ...(mode !== 'off' && settings.taskGraph ? { taskGraph: true } : {}),
  };
}

const modeGuidance = {
  auto: '用户明确要求列任务或跟踪进度时建立清单。遇到值得追踪的依赖和验收阶段时也建立简明清单，并与首批已知的独立检查同轮发出。简单任务直接按要求交付。执行中发现新的依赖或验收阶段时，可以补建清单。',
  'on-request':
    '仅在用户明确要求列任务或跟踪进度时使用清单工具。没有明确要求时，直接执行任务，即使任务有多步。',
  off: '本轮关闭进度清单工具。用户要求方案时，可在回复中写出方案。',
} satisfies Record<TaskPlanningMode, string>;

export function buildTaskPlanGuidance({ mode, prompt, taskGraph }: TaskPlanningPolicy): string {
  if (mode === 'off') return modeGuidance.off;
  const toolLine = taskGraph
    ? '使用 TaskCreate、TaskUpdate（含 addBlockedBy / addBlocks / owner）、TaskList、TaskGet 增量维护任务依赖图，或用 update_plan 写入清单。默认按真实交付阶段合并进度，不为逐项切换状态安排单独回合。建立或更新任务可与不依赖回执的实际工具同轮发出。需求变化、阶段受阻或验收完成时及时更新，按用户要求的粒度跟踪。'
    : '使用 update_plan 或 TodoWrite 写入同一份清单，每次提交整份更新。默认按真实交付阶段合并进度，不为逐项切换状态安排单独回合。建立或更新清单可与不依赖清单回执的实际工具同轮发出。需求变化、阶段受阻或验收完成时及时更新，按用户要求的粒度跟踪。';
  return [
    '任务清单：' + modeGuidance[mode],
    toolLine,
    prompt ?? defaultTaskPlanningPrompt,
    '例如用户要求桌面、移动端和 A4 验收时，清单写出打开 HTML 检查两种窗口宽度，并打印核对 A4 分页。只在用户明确要求单页时才把页数设为验收条件。',
  ].join('\n');
}

export const taskPlanToolDescription =
  'Record or replace the task checklist. Write each step as a concrete action with an observable completion check. Combine related progress at real milestones, and send the update alongside independent work when possible. Use the same checklist for update_plan and TodoWrite.';

export const describeTaskPlanTool = (mode: TaskPlanningMode) =>
  taskPlanToolDescription + ' ' + modeGuidance[mode];
