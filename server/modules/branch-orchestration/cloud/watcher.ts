/**
 * @file 实现 M4 低频云端会话监听器（CloudSessionWatcher）三信号判停与状态采样。
 * @implementation 采用保守三信号判停（停止按钮消失 + 输入框可编辑 + 归一化快照摘要连续静默 >= 10s），检测登录墙与审批冒泡并在稳态后拉取远端新提交。
 * @updated 2026-12-26T13:42:00Z
 */
import type {
  BranchTaskCard,
  BranchTaskStatus,
  CloudApprovalRequest,
} from '#shared/branch-orchestration/index.js';
import { LocalGit } from '#server/modules/git/index.js';
import {
  parseSnapshotFirstRef,
  parseSnapshotUrl,
  type CloudSessionBrowserDriver,
  type CloudSessionProvider,
} from '#server/modules/cloud-sessions/index.js';
import { fetchRemoteBranch } from '../verification/preview-runner.js';
import {
  classifyBrowserPollError,
  detectEditableInputInFullSnap,
  detectStopButtonInFullSnap,
  extractApprovalRequestFromSnapshot,
  extractHost,
  hashSnapshotDigest,
  normalizeSnapshotForDigest,
} from './watcher-snapshot.js';

export const DEFAULT_SETTLE_MS = 10_000;

export interface PollCloudTaskInput {
  readonly task: BranchTaskCard;
  readonly provider: CloudSessionProvider;
  readonly driver: CloudSessionBrowserDriver;
  readonly repoPath?: string;
  readonly remoteName?: string;
  readonly settleMs?: number;
  readonly captureThumbnail?: boolean;
  readonly skipGitFetch?: boolean;
  readonly signal?: AbortSignal;
}

export interface PollCloudTaskOutcome {
  readonly taskId: string;
  readonly branchName: string;
  readonly previousStatus: BranchTaskStatus;
  readonly status: BranchTaskStatus;
  readonly settled: boolean;
  readonly settledDurationMs: number;
  readonly digest?: string;
  readonly sessionUrl?: string;
  readonly newCommit?: string;
  readonly pendingApproval: CloudApprovalRequest | null;
  readonly thumbnailDataUrl?: string;
  readonly message: string;
  readonly stopButtonPresent?: boolean;
  readonly inputEditable?: boolean;
  readonly authHost?: string;
}

interface SettleTrackerEntry {
  digest: string;
  stableSinceMs: number;
}

async function capturePngThumbnail(
  driver: CloudSessionBrowserDriver,
  tabId: string,
  signal?: AbortSignal,
): Promise<string | undefined> {
  const shot = await driver.invoke(
    { name: 'browser_take_screenshot', tabId, args: { type: 'png' } },
    signal,
  );
  if (!shot.png) return undefined;
  const candidate = `data:image/png;base64,${shot.png}`;
  return candidate.length <= 4_000_000 ? candidate : undefined;
}

function makeOutcome(
  task: BranchTaskCard,
  overrides: Partial<Omit<PollCloudTaskOutcome, 'taskId' | 'branchName' | 'previousStatus'>> &
    Pick<PollCloudTaskOutcome, 'status' | 'message'>,
): PollCloudTaskOutcome {
  return {
    taskId: task.id,
    branchName: task.branchName,
    previousStatus: task.status,
    settled: false,
    settledDurationMs: 0,
    pendingApproval: null,
    ...overrides,
  };
}

async function checkRemoteNewCommit(
  input: PollCloudTaskInput,
  lastSettledCommit: string | undefined,
): Promise<string | undefined> {
  if (!input.repoPath || input.skipGitFetch) return undefined;
  const { task } = input;
  const remoteName = (input.remoteName ?? 'origin').trim();
  const targetBranch = (task.cloudBinding?.remoteBranchName ?? task.branchName).trim();
  try {
    await fetchRemoteBranch({
      repoPath: input.repoPath,
      remoteName,
      branchName: targetBranch,
      signal: input.signal,
    });
    const git = await LocalGit.open(input.repoPath);
    const remoteHead = await git.oid(`refs/remotes/${remoteName}/${targetBranch}`);
    const knownCommit = task.gitState?.latestCommit ?? task.baseCommit;
    const isInitialTurn = (task.cloudBinding?.turnCount ?? 0) <= 1;
    const hasPresyncedAheadCommit =
      Boolean(remoteHead) &&
      Boolean(task.baseCommit) &&
      remoteHead !== task.baseCommit &&
      (task.gitState?.aheadOfParent ?? 0) > 0 &&
      (isInitialTurn || (Boolean(lastSettledCommit) && remoteHead !== lastSettledCommit));
    if (remoteHead && (remoteHead !== knownCommit || hasPresyncedAheadCommit)) {
      return remoteHead;
    }
  } catch {
    // Remote branch may not be pushed yet.
  }
  return undefined;
}

export function createCloudSessionWatcher(options?: { nowMs?: () => number }) {
  const nowMs = options?.nowMs ?? (() => Date.now());
  const trackers = new Map<string, SettleTrackerEntry>();
  const noCommitCounts = new Map<string, number>();
  const lastSettledCommits = new Map<string, string>();

  function clearTask(taskId: string): void {
    trackers.delete(taskId);
    noCommitCounts.delete(taskId);
    lastSettledCommits.delete(taskId);
  }

  async function pollTask(input: PollCloudTaskInput): Promise<PollCloudTaskOutcome> {
    const { task, provider, driver } = input;
    const tabId = task.cloudBinding?.tabId;
    if (!tabId) {
      return makeOutcome(task, {
        status: task.status,
        pendingApproval: task.pendingApproval ?? null,
        message: '任务尚未绑定浏览器标签页，跳过采样。',
      });
    }

    if (
      task.status === 'ready_for_verify' ||
      task.status === 'needs_human_review' ||
      task.status === 'verified'
    ) {
      if (!input.captureThumbnail) {
        return makeOutcome(task, {
          status: task.status,
          settled: true,
          pendingApproval: task.pendingApproval ?? null,
          message: '任务已处于待验收/复核状态，状态保持不变。',
        });
      }
      try {
        const settledThumb = await capturePngThumbnail(driver, tabId, input.signal);
        return makeOutcome(task, {
          status: task.status,
          settled: true,
          pendingApproval: task.pendingApproval ?? null,
          thumbnailDataUrl: settledThumb,
          message: settledThumb
            ? '已刷新当前画面缩略图（状态保持不变）。'
            : '未获取到有效缩略图，可点击「聚焦实景」直接查看。',
        });
      } catch (err) {
        const errKind = classifyBrowserPollError(err);
        if (errKind === 'human_controlled' || errKind === 'tab_detached') throw err;
        return makeOutcome(task, {
          status: task.status,
          settled: true,
          pendingApproval: task.pendingApproval ?? null,
          message: '缩略图抓取失败，可点击「聚焦实景」直接查看。',
        });
      }
    }

    const settleMs = input.settleMs ?? DEFAULT_SETTLE_MS;
    const currentMs = nowMs();
    const detectedAt = new Date(currentMs).toISOString();

    const fullSnap = await driver.invoke(
      { name: 'browser_snapshot', tabId, args: { maxNodes: 250 } },
      input.signal,
    );
    const snapText = fullSnap.text ?? '';
    const currentUrl = parseSnapshotUrl(snapText);
    const sessionUrl = currentUrl ? provider.extractSessionUrl(currentUrl) : undefined;

    let thumbnailDataUrl: string | undefined;
    if (input.captureThumbnail) {
      try {
        thumbnailDataUrl = await capturePngThumbnail(driver, tabId, input.signal);
      } catch {
        // Non-fatal: human-controlled or occluded tab still returns status poll cleanly.
      }
    }

    if (currentUrl && provider.isAuthWallUrl(currentUrl)) {
      trackers.delete(task.id);
      return makeOutcome(task, {
        status: 'needs_human_auth',
        sessionUrl,
        authHost: extractHost(currentUrl),
        thumbnailDataUrl,
        message: '检测到登录/验证跳转，等待人工完成登录。',
      });
    }

    const approval = extractApprovalRequestFromSnapshot(snapText, detectedAt);
    if (approval) {
      trackers.delete(task.id);
      return makeOutcome(task, {
        status: 'needs_approval',
        sessionUrl,
        pendingApproval: approval,
        thumbnailDataUrl,
        message: `检测到待审批动作（风险：${approval.riskLevel}），请单标签接管确认。`,
      });
    }

    let stopButtonPresent = detectStopButtonInFullSnap(snapText, provider);
    if (!stopButtonPresent) {
      const stopQueries = provider.stopButtonFindQueries ?? [
        { role: 'button', name: '停止' },
        { role: 'button', name: 'Stop' },
      ];
      for (const find of stopQueries) {
        const res = await driver.invoke(
          { name: 'browser_snapshot', tabId, args: { find } },
          input.signal,
        );
        const findText = res.text ?? '';
        if (parseSnapshotFirstRef(findText) && detectStopButtonInFullSnap(findText, provider)) {
          stopButtonPresent = true;
          break;
        }
      }
    }

    const digest = hashSnapshotDigest(normalizeSnapshotForDigest(snapText));

    if (task.status === 'prefilled') {
      const hasNewSessionUrl = Boolean(sessionUrl && sessionUrl !== task.cloudBinding?.sessionUrl);
      if (stopButtonPresent || hasNewSessionUrl) {
        trackers.delete(task.id);
        return makeOutcome(task, {
          status: 'running',
          digest,
          sessionUrl,
          stopButtonPresent,
          inputEditable: !stopButtonPresent,
          thumbnailDataUrl,
          message: '检测到用户已发送预填 Prompt，自动转为运行跟踪中。',
        });
      }
      return makeOutcome(task, {
        status: 'prefilled',
        digest,
        sessionUrl,
        stopButtonPresent: false,
        inputEditable: true,
        thumbnailDataUrl,
        message: '任务仍处于预填草稿状态，等待发送。',
      });
    }

    let inputEditable = false;
    if (!stopButtonPresent) {
      inputEditable = detectEditableInputInFullSnap(snapText);
      if (!inputEditable) {
        for (const find of provider.inputFindQueries) {
          const res = await driver.invoke(
            { name: 'browser_snapshot', tabId, args: { find } },
            input.signal,
          );
          if (parseSnapshotFirstRef(res.text ?? '')) {
            inputEditable = true;
            break;
          }
        }
      }
    }

    if (stopButtonPresent || !inputEditable) {
      trackers.delete(task.id);
      return makeOutcome(task, {
        status: 'running',
        digest,
        sessionUrl,
        stopButtonPresent,
        inputEditable,
        thumbnailDataUrl,
        message: stopButtonPresent ? '云端会话正在生成中。' : '输入框暂不可编辑，继续等待。',
      });
    }

    const prev = trackers.get(task.id);
    if (!prev || prev.digest !== digest) {
      trackers.set(task.id, { digest, stableSinceMs: currentMs });
      return makeOutcome(task, {
        status: 'running',
        digest,
        sessionUrl,
        thumbnailDataUrl,
        message: '页面初步静默，等待 ≥10s 稳态确认。',
      });
    }

    const settledDurationMs = Math.max(0, currentMs - prev.stableSinceMs);
    if (settledDurationMs < settleMs) {
      return makeOutcome(task, {
        status: 'running',
        settledDurationMs,
        digest,
        sessionUrl,
        thumbnailDataUrl,
        message: `页面已静默 ${Math.round(settledDurationMs / 1000)}s，等待达到 ${Math.round(settleMs / 1000)}s 稳态阈值。`,
      });
    }

    const newCommit = await checkRemoteNewCommit(input, lastSettledCommits.get(task.id));
    if (newCommit) {
      trackers.delete(task.id);
      noCommitCounts.delete(task.id);
      lastSettledCommits.set(task.id, newCommit);
      return makeOutcome(task, {
        status: 'ready_for_verify',
        settled: true,
        settledDurationMs,
        digest,
        sessionUrl,
        newCommit,
        thumbnailDataUrl,
        message: `检测到远端新提交 ${newCommit.slice(0, 8)}，已就绪待单分支验收。`,
      });
    }

    const turnCount = task.cloudBinding?.turnCount ?? 0;
    const maxTurns = task.cloudBinding?.maxTurns ?? 3;
    const consecutiveNoCommit = (noCommitCounts.get(task.id) ?? 0) + 1;
    noCommitCounts.set(task.id, consecutiveNoCommit);
    const nextStatus: BranchTaskStatus =
      turnCount >= maxTurns || consecutiveNoCommit >= 2 ? 'needs_human_review' : 'ready_for_verify';
    trackers.delete(task.id);
    return makeOutcome(task, {
      status: nextStatus,
      settled: true,
      settledDurationMs,
      digest,
      sessionUrl,
      thumbnailDataUrl,
      message:
        nextStatus === 'needs_human_review'
          ? `会话已静默且未检测到远端新提交（轮次 ${turnCount}/${maxTurns}，连续静默 ${consecutiveNoCommit} 次），请人工复核。`
          : '会话已静默稳态（未检测到远端新提交），可追问或人工验收。',
    });
  }

  return { pollTask, clearTask };
}
