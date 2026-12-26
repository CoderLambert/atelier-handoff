/**
 * @file 实现设计文档 / ADR 的 Git Diff 检测与受影响子分支的增量指令草案生成。
 * @implementation 校验文档路径不越出仓库根目录（防路径穿越与符号链接逃逸），通过受控 execFile('git', ['diff', ...]) 对比 wave.baseCommit 与当前工作树，按 exclusivePaths / sharedAppendPaths / 分支关键词匹配受影响的非终态任务并生成增量追问草案。
 * @updated 2026-12-23T03:15:00+08:00
 */
import { execFile as execFileCb } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import { AppError } from '#shared/errors.js';
import type {
  BranchTaskCard,
  DesignDocDiffDraft,
  PlanDesignDocDiffResponse,
} from '#shared/branch-orchestration/index.js';

const execFile = promisify(execFileCb);

const MAX_DIFF_EXCERPT_CHARS = 6_000;
const MAX_PROMPT_CHARS = 8_000;

function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}

export function resolveSafeDesignDocRelativePath(repoPath: string, rawDocPath: string): string {
  const trimmed = rawDocPath.trim();
  if (!trimmed || trimmed.includes('\0')) {
    throw new AppError('DESIGN_DOC_PATH_INVALID', '设计文档路径非法或为空。', 400);
  }

  const realRepo = realpathSync(repoPath);
  const candidate = isAbsolute(trimmed) ? resolve(trimmed) : resolve(realRepo, trimmed);
  const relCandidate = toPosix(relative(realRepo, candidate));
  if (
    !relCandidate ||
    relCandidate === '..' ||
    relCandidate.startsWith('../') ||
    isAbsolute(relCandidate)
  ) {
    throw new AppError(
      'DESIGN_DOC_PATH_INVALID',
      `设计文档路径必须位于项目仓库目录内：${trimmed}`,
      400,
    );
  }

  if (existsSync(candidate)) {
    const realCandidate = realpathSync(candidate);
    const relReal = toPosix(relative(realRepo, realCandidate));
    if (!relReal || relReal === '..' || relReal.startsWith('../') || isAbsolute(relReal)) {
      throw new AppError(
        'DESIGN_DOC_PATH_INVALID',
        `设计文档符号链接指向仓库外目录，已拒绝读取：${trimmed}`,
        400,
      );
    }
    return relReal;
  }

  return relCandidate;
}

function stripGlobPrefix(pattern: string): string {
  const cleaned = toPosix(pattern.trim()).replace(/^\.\//, '');
  const wildcardIdx = cleaned.search(/[*?[\]{}]/);
  const prefix = wildcardIdx === -1 ? cleaned : cleaned.slice(0, wildcardIdx);
  return prefix.replace(/\/+$/, '');
}

function extractAddedOrChangedLines(diffText: string): string[] {
  return diffText
    .split('\n')
    .filter(
      (line) =>
        (line.startsWith('+') || line.startsWith('-')) &&
        !line.startsWith('+++') &&
        !line.startsWith('---'),
    );
}

function matchTaskAgainstDiff(task: BranchTaskCard, changedContent: string): string[] {
  const lower = changedContent.toLowerCase();
  const reasons: string[] = [];

  for (const pathPattern of [...task.exclusivePaths, ...task.sharedAppendPaths]) {
    const prefix = stripGlobPrefix(pathPattern);
    if (prefix.length >= 3 && lower.includes(prefix.toLowerCase())) {
      reasons.push(`命中路径范围：${pathPattern}`);
    }
  }

  const branchSlug = task.branchName.split('/').pop() ?? task.branchName;
  if (branchSlug.length >= 4 && lower.includes(branchSlug.toLowerCase())) {
    reasons.push(`命中分支标识：${branchSlug}`);
  }

  const titleTokens = task.title
    .split(/[\s/,:;()\-_]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4);
  for (const token of titleTokens) {
    if (lower.includes(token.toLowerCase())) {
      reasons.push(`命中任务关键词：${token}`);
      break;
    }
  }

  return [...new Set(reasons)].slice(0, 6);
}

function buildIncrementalPrompt(
  task: BranchTaskCard,
  designDocPath: string,
  diffExcerpt: string,
  matchedReasons: string[],
): string {
  const scopeLine =
    task.exclusivePaths.length > 0
      ? `请严格保持修改范围在 ${task.exclusivePaths.join(', ')} 内。`
      : '请仅修改与你当前子任务相关的代码。';
  return [
    `设计文档 \`${designDocPath}\` 相对波次基线有增量变更（${matchedReasons.join('；')}）。`,
    `请根据以下变更同步更新分支 \`${task.branchName}\`（任务：${task.title}），补齐对应单测并提交推送：`,
    '```diff',
    diffExcerpt.slice(0, 4_500),
    '```',
    scopeLine,
  ]
    .join('\n\n')
    .slice(0, MAX_PROMPT_CHARS);
}

export async function computeDesignDocDiffPlan(options: {
  repoPath: string;
  baseCommit: string;
  designDocPath: string;
  tasks: readonly BranchTaskCard[];
  signal?: AbortSignal;
}): Promise<PlanDesignDocDiffResponse> {
  const baseCommit = options.baseCommit.trim();
  if (!/^[0-9a-f]{7,64}$/i.test(baseCommit)) {
    throw new AppError('GIT_REF_INVALID', `非法的基线提交 SHA：${options.baseCommit}`, 400);
  }
  const relPath = resolveSafeDesignDocRelativePath(options.repoPath, options.designDocPath);

  const { stdout } = await execFile('git', ['diff', '--unified=3', baseCommit, '--', relPath], {
    cwd: options.repoPath,
    signal: options.signal,
    maxBuffer: 2 * 1024 * 1024,
  });

  const diffText = stdout.trim();
  if (!diffText) {
    return {
      designDocPath: relPath,
      baseCommit: options.baseCommit,
      hasChanges: false,
      diffSummary: '设计文档相对波次基线暂无变更。',
      diffExcerpt: '',
      drafts: [],
    };
  }

  const changedLines = extractAddedOrChangedLines(diffText);
  const addedCount = changedLines.filter((l) => l.startsWith('+')).length;
  const removedCount = changedLines.filter((l) => l.startsWith('-')).length;
  const diffExcerpt = diffText.slice(0, MAX_DIFF_EXCERPT_CHARS);
  const changedContent = changedLines.join('\n');

  const activeTasks = options.tasks.filter(
    (task) => task.status !== 'closed' && task.status !== 'merged',
  );

  const drafts: DesignDocDiffDraft[] = [];
  for (const task of activeTasks) {
    const reasons = matchTaskAgainstDiff(task, changedContent);
    if (reasons.length > 0) {
      drafts.push({
        taskId: task.id,
        branchName: task.branchName,
        title: task.title,
        matchedReasons: reasons,
        suggestedPrompt: buildIncrementalPrompt(task, relPath, diffExcerpt, reasons),
        currentTurnCount: task.cloudBinding?.turnCount ?? 0,
        currentMaxTurns: task.cloudBinding?.maxTurns ?? 3,
      });
    }
  }

  // Fallback: if the doc changed globally and no specific path/keyword matched, offer all active tasks as candidates.
  if (drafts.length === 0 && activeTasks.length > 0) {
    const fallbackReason = ['文档全局变更（未精确命中单一分支路径，供人工勾选派发）'];
    for (const task of activeTasks) {
      drafts.push({
        taskId: task.id,
        branchName: task.branchName,
        title: task.title,
        matchedReasons: fallbackReason,
        suggestedPrompt: buildIncrementalPrompt(task, relPath, diffExcerpt, fallbackReason),
        currentTurnCount: task.cloudBinding?.turnCount ?? 0,
        currentMaxTurns: task.cloudBinding?.maxTurns ?? 3,
      });
    }
  }

  return {
    designDocPath: relPath,
    baseCommit: options.baseCommit,
    hasChanges: true,
    diffSummary: `检测到文档变更（+${addedCount} / -${removedCount} 行），匹配 ${drafts.length} 个活跃子分支。`,
    diffExcerpt,
    drafts,
  };
}
