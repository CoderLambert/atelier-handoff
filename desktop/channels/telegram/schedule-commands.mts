/**
 * @file 处理 Telegram Bot 的 /tasks 定时任务统一菜单、结果查看与交互操控。
 * @implementation 支持分页浏览全部 AI/脚本定时任务、查看最新输出/退出码、立即执行、暂停/恢复、查看历史以及一键切换到目标项目通过 Bot 对话修改任务。
 * @updated 2026-12-02T22:45:00-06:00
 */
import type { ScheduledTask, ScheduledTaskRun } from '../../../shared/schedules.js';
import type { TaskButton, TaskChoice } from '../types.mjs';

export interface ScheduleCommandStore {
  listSchedules?(): Promise<ScheduledTask[]>;
  getSchedule?(id: string): Promise<ScheduledTask>;
  listScheduleRuns?(id: string, limit?: number): Promise<ScheduledTaskRun[]>;
  runScheduleNow?(id: string): Promise<{ run: ScheduledTaskRun }>;
  updateSchedule?(id: string, patch: Record<string, unknown>): Promise<ScheduledTask>;
}

export interface TaskMenuReply {
  replyText: string;
  taskButtons?: TaskButton[][];
  document?: { filename: string; content: string; caption?: string };
}

const TASK_PAGE_SIZE = 8;

function statusIcon(status: ScheduledTask['status']): string {
  if (status === 'active') return '🟢';
  if (status === 'paused') return '⏸';
  return '⚪';
}

function kindTag(kind: ScheduledTask['executorKind']): string {
  return kind === 'script' ? '[脚本]' : '[AI]';
}

function formatRunBrief(run: ScheduledTaskRun | undefined): string {
  if (!run) return '暂无运行记录。';
  const statusMap: Record<ScheduledTaskRun['status'], string> = {
    completed: '✅ 完成',
    failed: '❌ 失败',
    dispatched: '⏳ 执行中',
    skipped: '⏭ 已跳过',
  };
  const parts = [
    `状态：${statusMap[run.status]}（${run.createdAt.slice(0, 19).replace('T', ' ')}）`,
  ];
  if (run.exitCode !== null) parts.push(`退出码：${run.exitCode}`);
  if (run.durationMs !== null) {
    parts.push(
      run.durationMs < 1000
        ? `耗时：${run.durationMs}ms`
        : `耗时：${(run.durationMs / 1000).toFixed(1)}s`,
    );
  }
  if (run.outputChanged !== null) {
    parts.push(`输出变化：${run.outputChanged ? '有变化' : '无变化'}`);
  }
  if (run.error) parts.push(`错误：${run.error.slice(0, 400)}`);
  const out = run.stdout?.trim();
  const err = run.stderr?.trim();
  if (out) parts.push(`\nstdout:\n${out.slice(0, 1200)}`);
  if (err) parts.push(`\nstderr:\n${err.slice(0, 600)}`);
  return parts.join('\n');
}

function taskDetailButtons(task: ScheduledTask): TaskButton[][] {
  return [
    [
      { label: '▶ 立即执行', action: { kind: 'run', taskId: task.id } },
      {
        label: task.status === 'active' ? '⏸ 暂停' : '▶️ 恢复',
        action: { kind: 'toggle', taskId: task.id },
      },
    ],
    [
      { label: '📋 最近记录', action: { kind: 'history', taskId: task.id } },
      { label: '✏️ 用 Bot 修改', action: { kind: 'edit', taskId: task.id } },
    ],
    [
      { label: '📄 导出完整日志', action: { kind: 'exportLog', taskId: task.id } },
      { label: '⬅️ 返回任务列表', action: { kind: 'list', offset: 0 } },
    ],
  ];
}

export function buildAlertActionButtons(taskId: string): TaskButton[][] {
  return [
    [
      { label: '📋 查看详情', action: { kind: 'view', taskId } },
      { label: '▶ 立即执行', action: { kind: 'run', taskId } },
    ],
    [
      { label: '⏸ 暂停/恢复', action: { kind: 'toggle', taskId } },
      { label: '✏️ 用 Bot 修改', action: { kind: 'edit', taskId } },
    ],
  ];
}

export async function handleScheduleTaskAction(
  store: ScheduleCommandStore,
  choice: TaskChoice,
  switchProject: (projectId: string) => Promise<string | null>,
): Promise<TaskMenuReply> {
  if (!store.listSchedules || !store.getSchedule || !store.listScheduleRuns) {
    return { replyText: '当前运行时暂不支持定时任务管理。' };
  }

  if (choice.kind === 'list') {
    const tasks = await store.listSchedules();
    if (tasks.length === 0) {
      return {
        replyText: '当前还没有定时任务。\n你可以直接在对话中让我帮你创建 AI 任务或 Bash 脚本任务。',
      };
    }
    const offset = choice.offset < tasks.length ? Math.max(0, choice.offset) : 0;
    const page = tasks.slice(offset, offset + TASK_PAGE_SIZE);
    const rows: TaskButton[][] = page.map((task) => [
      {
        label: `${statusIcon(task.status)} ${kindTag(task.executorKind)} ${task.title}`.slice(
          0,
          60,
        ),
        action: { kind: 'view', taskId: task.id },
      },
    ]);
    const nav: TaskButton[] = [];
    if (offset > 0) {
      nav.push({
        label: '⬅️ 上一页',
        action: { kind: 'list', offset: Math.max(0, offset - TASK_PAGE_SIZE) },
      });
    }
    if (offset + TASK_PAGE_SIZE < tasks.length) {
      nav.push({
        label: '下一页 ➡️',
        action: { kind: 'list', offset: offset + TASK_PAGE_SIZE },
      });
    }
    if (nav.length > 0) rows.push(nav);
    const scriptCount = tasks.filter((t) => t.executorKind === 'script').length;
    const aiCount = tasks.length - scriptCount;
    return {
      replyText: `📋 定时任务菜单（共 ${tasks.length} 个：AI ${aiCount} / 脚本 ${scriptCount}）\n点击下方任务查看最新结果或进行操控：`,
      taskButtons: rows,
    };
  }

  if (choice.kind === 'view') {
    const [task, runs] = await Promise.all([
      store.getSchedule(choice.taskId),
      store.listScheduleRuns(choice.taskId, 1),
    ]);
    const header = [
      `${statusIcon(task.status)} ${kindTag(task.executorKind)} ${task.title}`,
      task.slug ? `别名：${task.slug}` : null,
      `下次运行：${task.nextRunAt ? task.nextRunAt.slice(0, 19).replace('T', ' ') : '无计划（手动）'}`,
      task.executorKind === 'script'
        ? `脚本预览：\n${task.prompt.slice(0, 300)}`
        : `内容预览：${task.prompt.slice(0, 160)}`,
      '',
      '— 最新运行结果 —',
      formatRunBrief(runs[0]),
    ]
      .filter((line): line is string => line !== null)
      .join('\n');
    return {
      replyText: header.slice(0, 3800),
      taskButtons: taskDetailButtons(task),
    };
  }

  if (choice.kind === 'run') {
    if (!store.runScheduleNow) return { replyText: '当前不支持立即触发任务。' };
    const task = await store.getSchedule(choice.taskId);
    await store.runScheduleNow(choice.taskId);
    return {
      replyText: `⚡ 已触发「${task.title}」执行，稍后可点击下方按钮刷新最新结果。`,
      taskButtons: [
        [
          { label: '🔄 刷新最新结果', action: { kind: 'view', taskId: task.id } },
          { label: '⬅️ 返回列表', action: { kind: 'list', offset: 0 } },
        ],
      ],
    };
  }

  if (choice.kind === 'toggle') {
    if (!store.updateSchedule) return { replyText: '当前不支持修改任务状态。' };
    const current = await store.getSchedule(choice.taskId);
    const nextStatus = current.status === 'active' ? 'paused' : 'active';
    const updated = await store.updateSchedule(current.id, {
      expectedUpdatedAt: current.updatedAt,
      status: nextStatus,
    });
    return {
      replyText: `${nextStatus === 'active' ? '▶️ 已恢复' : '⏸ 已暂停'}任务「${updated.title}」。`,
      taskButtons: taskDetailButtons(updated),
    };
  }

  if (choice.kind === 'history') {
    const [task, runs] = await Promise.all([
      store.getSchedule(choice.taskId),
      store.listScheduleRuns(choice.taskId, 5),
    ]);
    const lines = [
      `📜 「${task.title}」最近 ${runs.length} 次运行记录：`,
      ...runs.map((run, idx) => {
        const icon =
          run.status === 'completed'
            ? '✅'
            : run.status === 'failed'
              ? '❌'
              : run.status === 'skipped'
                ? '⏭'
                : '⏳';
        const code = run.exitCode !== null ? ` · exit ${run.exitCode}` : '';
        const diff =
          run.outputChanged !== null ? (run.outputChanged ? ' · 有变化' : ' · 无变化') : '';
        const snippet = (run.error ?? run.stdout ?? '').trim().replace(/\s+/gu, ' ').slice(0, 90);
        return `${idx + 1}. ${icon} ${run.createdAt.slice(5, 19).replace('T', ' ')}${code}${diff}${snippet ? `\n   ${snippet}` : ''}`;
      }),
    ];
    return {
      replyText: lines.join('\n').slice(0, 3800),
      taskButtons: [
        [
          { label: '⬅️ 返回任务详情', action: { kind: 'view', taskId: task.id } },
          { label: '📋 返回列表', action: { kind: 'list', offset: 0 } },
        ],
      ],
    };
  }

  if (choice.kind === 'exportLog') {
    const [task, runs] = await Promise.all([
      store.getSchedule(choice.taskId),
      store.listScheduleRuns(choice.taskId, 3),
    ]);
    const latest = runs[0];
    if (!latest) {
      return {
        replyText: `定时任务「${task.title}」暂无运行日志可导出。`,
        taskButtons: taskDetailButtons(task),
      };
    }
    const content = [
      `# ${task.title}`,
      `- Task ID: ${task.id}`,
      `- Run ID: ${latest.id}`,
      `- Status: ${latest.status}`,
      `- Exit Code: ${latest.exitCode ?? 'N/A'}`,
      `- Duration: ${latest.durationMs ?? 'N/A'}ms`,
      `- Started: ${latest.scheduledFor}`,
      `- Finished: ${latest.finishedAt ?? 'N/A'}`,
      '',
      '## STDOUT',
      latest.stdout || '(empty)',
      '',
      '## STDERR',
      latest.stderr || '(empty)',
      '',
      '## Error',
      latest.error || '(none)',
    ].join('\n');
    return {
      replyText: `📄 已导出「${task.title}」最近一次运行的完整日志。`,
      document: {
        filename: `schedule-${task.slug || task.id.slice(0, 8)}-${latest.id.slice(0, 8)}.log`,
        content,
        caption: `${task.title} 完整运行日志`,
      },
      taskButtons: taskDetailButtons(task),
    };
  }

  // choice.kind === 'edit'
  const task = await store.getSchedule(choice.taskId);
  const switchedName = await switchProject(task.projectId);
  const projectHint = switchedName ? `已自动切换到所属项目「${switchedName}」。\n` : '';
  return {
    replyText: [
      `✏️ 准备通过 Bot 修改任务：${kindTag(task.executorKind)} ${task.title}（ID: ${task.id}）`,
      projectHint +
        '请直接发送消息说明要修改的内容（例如：“把脚本改成只列出带 bug 标签的 issue”或“把定时改成每 30 分钟执行一次”），Bot 会调用工具修改并发送确认按钮。',
      '',
      `当前${task.executorKind === 'script' ? '脚本' : '内容'}：`,
      task.prompt.slice(0, 800),
    ].join('\n'),
    taskButtons: [[{ label: '⬅️ 返回任务详情', action: { kind: 'view', taskId: task.id } }]],
  };
}
