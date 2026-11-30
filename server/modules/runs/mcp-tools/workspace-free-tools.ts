/**
 * @file 为 workspace_free 运行注册跨项目只读工具。
 * @implementation 复用 schedules.list 单次查询汇总真实项目的定时任务状态，绝不触发 N+1 查询，也不开放任何写操作或项目文件工具。
 * @updated 2026-11-30T14:15:00+08:00
 */
import { z } from 'zod';
import { channelAssistantProjectId } from '../../../../shared/channels.js';
import type { RunMcpToolHost, ToolRegistration } from './types.js';

export function registerWorkspaceFreeTools(host: RunMcpToolHost, registration: ToolRegistration) {
  const { schedules, listProjectNames, verifyCurrent } = host;
  if (!schedules) return;
  const { custom, mcpTools } = registration;

  mcpTools.push(
    custom(
      'list_cross_project_scheduled_tasks',
      'Read-only summary of scheduled automation tasks across authorized projects, including status, pauseReason, nextRunAt, lastRunAt, and consecutiveFailures.',
      {
        status: z.enum(['active', 'paused', 'ended']).optional(),
      },
      async (args) => {
        verifyCurrent();
        const projectNames = listProjectNames?.() ?? new Map<string, string>();
        const items = schedules
          .list({ status: args.status })
          .filter((task) => task.projectId !== channelAssistantProjectId)
          .map((task) => ({
            id: task.id,
            projectId: task.projectId,
            projectName: projectNames.get(task.projectId) ?? null,
            slug: task.slug,
            title: task.title,
            status: task.status,
            pauseReason: task.pauseReason,
            timing: task.timing,
            timeZone: task.timeZone,
            nextRunAt: task.nextRunAt,
            lastRunAt: task.lastRunAt,
            consecutiveFailures: task.consecutiveFailures,
          }));
        return { items };
      },
    ),
  );
}
