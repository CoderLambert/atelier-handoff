/**
 * @file 封装并行分支波次时间线边沿事件采集与 Markdown 验收整理台账生成器。
 * @implementation 仅在关键状态跃迁、Git 里程碑、验收启停与主会话协调动作处写入 SQLite 事件流（零轮询噪音），并提供结构化 Markdown 验收摘要导出，供用户归档或粘贴至 PR / 评审记录。
 * @updated 2026-12-26T15:30:00+08:00
 */
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import { AppError } from '#shared/errors.js';
import type {
  BranchWaveDetail,
  CreateWaveTimelineNoteRequest,
  CreateWaveTimelineNoteResponse,
  ListWaveTimelineResponse,
  WaveTimelineCategory,
  WaveTimelineEvent,
} from '#shared/branch-orchestration/index.js';

export function recordWaveEvent(
  repo: Pick<BranchOrchestrationRepository, 'appendEvent'>,
  input: Parameters<BranchOrchestrationRepository['appendEvent']>[0],
): WaveTimelineEvent | null {
  try {
    return repo.appendEvent(input);
  } catch {
    return null;
  }
}

function shortSha(sha?: string | null): string {
  if (!sha) return '-';
  return sha.length > 8 ? sha.slice(0, 8) : sha;
}

function formatCategoryLabel(category: WaveTimelineEvent['category']): string {
  switch (category) {
    case 'git':
      return 'Git';
    case 'verify':
      return '验收';
    case 'execution':
      return '执行';
    case 'coordination':
      return '协调';
  }
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

export function formatWaveAcceptanceMarkdown(
  detail: BranchWaveDetail,
  events: readonly WaveTimelineEvent[],
): string {
  const { wave, tasks, taskVerifications, latestDryRun } = detail;
  const lines: string[] = [];

  lines.push(`# 波次验收摘要：${wave.title}`);
  lines.push('');
  lines.push(`- **波次 ID**：\`${wave.id}\``);
  lines.push(`- **父分支**：\`${wave.parentBranch}\``);
  lines.push(`- **状态**：\`${wave.status}\``);
  if (wave.checkpointCommit) {
    lines.push(`- **Checkpoint 提交**：\`${shortSha(wave.checkpointCommit)}\``);
  }
  if (wave.coordinatorSessionId) {
    lines.push(`- **主分支协调会话**：\`${wave.coordinatorSessionId}\``);
  }
  if (detail.parentSyncStatus) {
    lines.push(
      `- **父分支 HEAD**：\`${shortSha(detail.parentSyncStatus.parentHead)}\`（落后子分支：${detail.parentSyncStatus.outdatedTaskIds.length}）`,
    );
  }
  lines.push('');

  lines.push('## 分支任务清单');
  lines.push('');
  lines.push('| 任务 | 分支 | 状态 | 最新提交 | 验收状态 | 归因 |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const task of tasks) {
    const snap = taskVerifications?.[task.id];
    const verifyText = snap
      ? `${snap.status}${snap.failedCommand ? ` (${snap.failedCommand.command})` : ''}`
      : '-';
    const triageText = snap?.triage ? snap.triage.kind : '-';
    lines.push(
      `| ${escapeCell(task.title)} | \`${escapeCell(task.branchName)}\` | \`${task.status}\` | \`${shortSha(task.gitState?.latestCommit ?? task.baseCommit)}\` | ${escapeCell(verifyText)} | ${escapeCell(triageText)} |`,
    );
  }
  lines.push('');

  if (latestDryRun) {
    lines.push('## 最近一次 Dry-Run 预合并');
    lines.push('');
    lines.push(
      `- 状态：\`${latestDryRun.status}\`（父分支 \`${latestDryRun.parentBranch}\` @ \`${shortSha(latestDryRun.parentHead)}\`）`,
    );
    for (const entry of latestDryRun.entries) {
      lines.push(
        `  - \`${entry.branchName}\`: ${entry.ok ? 'CLEAN' : `CONFLICT (${entry.conflictedFiles.join(', ') || entry.message || 'conflict'})`}`,
      );
    }
    lines.push('');
  }

  lines.push('## 关键时间线（最新在前）');
  lines.push('');
  if (events.length === 0) {
    lines.push('_暂无时间线记录。_');
  } else {
    for (const ev of events) {
      const shaSuffix = ev.commitSha ? ` · \`${shortSha(ev.commitSha)}\`` : '';
      const streamSuffix = ev.logStreamId ? ` · log:\`${ev.logStreamId}\`` : '';
      lines.push(
        `- **[${formatCategoryLabel(ev.category)}]** ${ev.createdAt} — ${ev.title}${shaSuffix}${streamSuffix}`,
      );
      if (ev.summary) {
        lines.push(`  > ${ev.summary.replace(/\r?\n/g, '\n  > ')}`);
      }
    }
  }
  lines.push('');
  return lines.join('\n');
}

export function listWaveTimelineEvents(
  repo: Pick<BranchOrchestrationRepository, 'listEventsByWave'>,
  waveId: string,
  options?: {
    readonly taskId?: string;
    readonly category?: WaveTimelineCategory;
    readonly beforeId?: number;
    readonly limit?: number;
  },
): ListWaveTimelineResponse {
  const limit = Math.min(200, Math.max(1, options?.limit ?? 50));
  const page = repo.listEventsByWave(waveId, {
    taskId: options?.taskId,
    category: options?.category,
    beforeId: options?.beforeId,
    limit,
  });
  return { waveId, events: page.events, hasMore: page.hasMore, nextBeforeId: page.nextBeforeId };
}

export function addWaveTimelineNoteEvent(
  repo: Pick<BranchOrchestrationRepository, 'getTask' | 'appendEvent'>,
  waveId: string,
  input: CreateWaveTimelineNoteRequest,
  createdAt: string,
): CreateWaveTimelineNoteResponse {
  if (input.taskId && !repo.getTask(waveId, input.taskId)) {
    throw new AppError('BRANCH_TASK_NOT_FOUND', `未找到分支任务：${input.taskId}`, 404);
  }
  const tagPrefix =
    input.tag === 'baseline_issue'
      ? '[基线问题] '
      : input.tag === 'sub_branch_issue'
        ? '[子分支问题] '
        : '';
  const title = input.title.startsWith('[') ? input.title : `${tagPrefix}${input.title}`;
  const event = repo.appendEvent({
    waveId,
    taskId: input.taskId ?? null,
    category: input.category,
    kind: 'manual_note',
    actor: input.actor,
    title,
    summary: input.summary ?? null,
    payload: input.tag ? { tag: input.tag } : undefined,
    createdAt,
  });
  return { event };
}

export function recordSimpleWaveEvent(
  repo: Pick<BranchOrchestrationRepository, 'appendEvent'>,
  waveId: string,
  category: WaveTimelineEvent['category'],
  kind: string,
  actor: WaveTimelineEvent['actor'],
  title: string,
  createdAt: string,
  extra?: {
    readonly taskId?: string | null;
    readonly summary?: string | null;
    readonly commitSha?: string | null;
    readonly logStreamId?: string | null;
    readonly sessionId?: string | null;
  },
): WaveTimelineEvent | null {
  return recordWaveEvent(repo, {
    waveId,
    taskId: extra?.taskId ?? null,
    category,
    kind,
    actor,
    title,
    summary: extra?.summary ?? null,
    commitSha: extra?.commitSha ?? null,
    logStreamId: extra?.logStreamId ?? null,
    sessionId: extra?.sessionId ?? null,
    createdAt,
  });
}
