/**
 * @file 实现父分支主工作区协调会话创建/复用与结构化故障上下文草稿组装。
 * @implementation 直接绑定当前项目主工作区（仅检测是否检出 wave.parentBranch，绝不强制切分支），优先复用未归档的 wave.coordinatorSessionId 或新建项目会话并持久化，抽取失败命令、越界文件与 LogStream 尾部日志生成预填草稿（永不自动发送），并写入 coordination 时间线事件。
 * @updated 2026-12-26T16:30:00+08:00
 */
import { AppError } from '#shared/errors.js';
import type {
  BranchTaskCard,
  BranchWaveDetail,
  OpenCoordinatorSessionRequest,
  OpenCoordinatorSessionResponse,
  OrchestrationWave,
  TaskVerificationSnapshot,
} from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import { LocalGit } from '#server/modules/git/index.js';
import type { LogStreamService } from '#server/modules/log-streams/index.js';
import { recordWaveEvent } from './timeline.js';

const MAX_LOG_TAIL_CHARS = 4_000;

export interface CoordinatorSessionAdapter {
  findReusableSession(
    projectId: string,
    sessionId: string,
  ): {
    readonly id: string;
    readonly archived: boolean;
    readonly existingDraftText?: string;
  } | null;
  createSession(input: {
    readonly projectId: string;
    readonly title: string;
    readonly draftText: string;
  }): { readonly id: string };
  updateSessionDraft(sessionId: string, draftText: string): void;
}

export interface OpenCoordinatorSessionDeps {
  readonly repo: Omit<BranchOrchestrationRepository, 'listActiveWaves'>;
  readonly logStreams: LogStreamService;
  readonly sessionAdapter?: CoordinatorSessionAdapter;
  readonly requireProjectRoot: (projectId: string) => string;
  readonly requireWave: (projectId: string, waveId: string) => OrchestrationWave;
  readonly getTaskSnapshot: (
    waveId: string,
    taskId: string,
  ) => TaskVerificationSnapshot | undefined;
  readonly buildWaveDetail: (wave: OrchestrationWave) => BranchWaveDetail;
  readonly onMutation?: (projectId: string, waveId: string, reason: string) => void;
  readonly now: () => string;
}

function readLogTail(logStreams: LogStreamService, streamId: string): string | null {
  try {
    const meta = logStreams.getMeta(streamId);
    if (!meta || meta.totalChars <= 0) return null;
    const fromOffset = Math.max(0, meta.totalChars - MAX_LOG_TAIL_CHARS);
    const chunk = logStreams.readOutput(streamId, fromOffset, MAX_LOG_TAIL_CHARS);
    const trimmed = chunk?.text.trim() ?? '';
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

export function buildCoordinatorDraftText(input: {
  readonly wave: OrchestrationWave;
  readonly currentBranch: string | null;
  readonly onParentBranch: boolean;
  readonly parentHead?: string;
  readonly focusTask?: BranchTaskCard;
  readonly focusSnapshot?: TaskVerificationSnapshot;
  readonly failedTasks: readonly BranchTaskCard[];
  readonly logTail?: string | null;
  readonly note?: string;
}): string {
  const lines: string[] = [];
  lines.push(`# 波次主分支协调排查：${input.wave.title}`);
  lines.push('');
  lines.push(`- **波次 ID**：\`${input.wave.id}\``);
  lines.push(
    `- **父分支**：\`${input.wave.parentBranch}\`${input.parentHead ? `（HEAD \`${input.parentHead.slice(0, 8)}\`）` : ''}`,
  );
  if (!input.onParentBranch) {
    lines.push(
      `- **注意**：当前主工作区检出分支为 \`${input.currentBranch ?? '(detached HEAD)'}\`，而非父分支 \`${input.wave.parentBranch}\`。请先确认或切换至 \`${input.wave.parentBranch}\` 后再提交修复。`,
    );
  }
  lines.push('');

  if (input.focusTask) {
    lines.push(`## 聚焦子分支：${input.focusTask.title} (\`${input.focusTask.branchName}\`)`);
    lines.push(`- 任务状态：\`${input.focusTask.status}\``);
    const commit = input.focusTask.gitState?.latestCommit ?? input.focusTask.baseCommit;
    lines.push(`- 分支提交：\`${commit.slice(0, 8)}\``);
    lines.push(
      `- 独占路径（exclusivePaths）：${input.focusTask.exclusivePaths.length > 0 ? input.focusTask.exclusivePaths.map((p) => `\`${p}\``).join(', ') : '未声明'}`,
    );
    if (input.focusSnapshot?.triage) {
      lines.push(
        `- 归因提示：\`${input.focusSnapshot.triage.kind}\`${input.focusSnapshot.triage.reasons.length > 0 ? ` — ${input.focusSnapshot.triage.reasons.join('；')}` : ''}`,
      );
      if (input.focusSnapshot.triage.referencedOutsidePaths.length > 0) {
        lines.push(
          `- 报错涉及范围外文件：${input.focusSnapshot.triage.referencedOutsidePaths.map((p) => `\`${p}\``).join(', ')}`,
        );
      }
    }
    if (input.focusSnapshot?.failedCommand) {
      lines.push(
        `- 失败命令：\`${input.focusSnapshot.failedCommand.command}\`（exit=${input.focusSnapshot.failedCommand.exitCode}${input.focusSnapshot.failedCommand.timedOut ? ', TIMED_OUT' : ''}）`,
      );
    }
    if (input.focusSnapshot && input.focusSnapshot.outOfScopeFiles.length > 0) {
      lines.push(
        `- 越界改动文件：${input.focusSnapshot.outOfScopeFiles.map((f) => `\`${f}\``).join(', ')}`,
      );
    }
    lines.push('');
  } else if (input.failedTasks.length > 0) {
    lines.push('## 当前波次待排查子分支');
    for (const task of input.failedTasks) {
      const commit = task.gitState?.latestCommit ?? task.baseCommit;
      lines.push(
        `- **${task.title}** (\`${task.branchName}\` @ \`${commit.slice(0, 8)}\`, 状态 \`${task.status}\`)`,
      );
    }
    lines.push('');
  }

  if (input.logTail) {
    lines.push('## 验收失败日志尾部摘录');
    lines.push('```text');
    lines.push(input.logTail);
    lines.push('```');
    lines.push('');
  }

  if (input.note && input.note.trim().length > 0) {
    lines.push('## 补充说明');
    lines.push(input.note.trim());
    lines.push('');
  }

  lines.push('## 协调目标');
  lines.push(
    `请先判断该问题是子分支改动引入还是父分支 \`${input.wave.parentBranch}\` 的基线/共性问题。若属于父分支基线问题，请在当前主工作区（\`${input.wave.parentBranch}\`）直接修复并提交；提交完成后，我将在波次看板执行「同步父分支至活跃子分支」并复验。`,
  );

  return lines.join('\n');
}

export async function openWaveCoordinatorSession(
  deps: OpenCoordinatorSessionDeps,
  projectId: string,
  waveId: string,
  input: OpenCoordinatorSessionRequest = {},
): Promise<OpenCoordinatorSessionResponse> {
  if (!deps.sessionAdapter) {
    throw new AppError(
      'COORDINATOR_SESSION_UNAVAILABLE',
      '当前运行时未挂载主分支协调会话适配器。',
      501,
    );
  }

  const repoPath = deps.requireProjectRoot(projectId);
  const wave = deps.requireWave(projectId, waveId);
  const tasks = deps.repo.listTasksByWave(wave.id);

  const focusTask = input.taskId ? tasks.find((item) => item.id === input.taskId) : undefined;
  if (input.taskId && !focusTask) {
    throw new AppError('BRANCH_TASK_NOT_FOUND', `未找到分支任务：${input.taskId}`, 404);
  }

  const focusSnapshot = focusTask ? deps.getTaskSnapshot(wave.id, focusTask.id) : undefined;
  const failedTasks = tasks.filter(
    (item) => item.status === 'failed' || item.status === 'needs_human_review',
  );

  let currentBranch: string | null = null;
  let parentHead: string | undefined;
  try {
    const git = await LocalGit.open(repoPath);
    const branchText = (await git.text(['branch', '--show-current'])).trim();
    currentBranch = branchText.length > 0 ? branchText : null;
    parentHead = (await git.oid(`refs/heads/${wave.parentBranch}`)) ?? undefined;
  } catch {
    currentBranch = null;
  }
  const onParentBranch = currentBranch === wave.parentBranch;

  const targetStreamId = input.streamId ?? focusSnapshot?.streamId;
  const logTail = targetStreamId ? readLogTail(deps.logStreams, targetStreamId) : null;

  const draftText = buildCoordinatorDraftText({
    wave,
    currentBranch,
    onParentBranch,
    parentHead,
    focusTask,
    focusSnapshot,
    failedTasks,
    logTail,
    note: input.note,
  });

  const existingId = wave.coordinatorSessionId;
  const reusable = existingId
    ? deps.sessionAdapter.findReusableSession(projectId, existingId)
    : null;

  let sessionId: string;
  let reused = false;
  let finalDraftText = draftText;
  const timestamp = deps.now();

  if (reusable && !reusable.archived) {
    sessionId = reusable.id;
    reused = true;
    const existingRaw = reusable.existingDraftText ?? '';
    const existingTrimmed = existingRaw.trim();
    const hasExplicitContext = Boolean(
      input.taskId || input.streamId || (input.note && input.note.trim().length > 0),
    );
    if (existingTrimmed.length > 0) {
      if (!hasExplicitContext || existingTrimmed.includes(draftText.trim())) {
        finalDraftText = existingRaw;
      } else {
        finalDraftText = `${existingTrimmed}\n\n---\n\n${draftText}`;
        deps.sessionAdapter.updateSessionDraft(sessionId, finalDraftText);
      }
    } else {
      deps.sessionAdapter.updateSessionDraft(sessionId, finalDraftText);
    }
  } else {
    const created = deps.sessionAdapter.createSession({
      projectId,
      title: `波次协调 · ${wave.title}`,
      draftText,
    });
    sessionId = created.id;
    reused = false;
    deps.repo.updateWaveCoordinatorSession(wave.id, sessionId, timestamp);
  }

  recordWaveEvent(deps.repo, {
    waveId: wave.id,
    taskId: focusTask?.id ?? null,
    category: 'coordination',
    kind: reused ? 'coordinator_session_reused' : 'coordinator_session_created',
    actor: 'user',
    title: focusTask
      ? `转交主分支协调会话排查：${focusTask.branchName}`
      : reused
        ? '打开主分支协调会话'
        : '创建主分支协调会话',
    summary: onParentBranch
      ? `主工作区已检出父分支 ${wave.parentBranch}${parentHead ? ` (${parentHead.slice(0, 8)})` : ''}`
      : `提示：主工作区当前检出 ${currentBranch ?? '(detached HEAD)'}，非父分支 ${wave.parentBranch}`,
    commitSha: parentHead ?? null,
    logStreamId: targetStreamId ?? null,
    sessionId,
    createdAt: timestamp,
  });

  deps.onMutation?.(projectId, wave.id, 'coordinator_session_opened');

  return {
    sessionId,
    reused,
    parentBranch: wave.parentBranch,
    currentBranch,
    onParentBranch,
    ...(parentHead ? { parentHead } : {}),
    draftText: finalDraftText,
    detail: deps.buildWaveDetail(deps.requireWave(projectId, wave.id)),
  };
}
