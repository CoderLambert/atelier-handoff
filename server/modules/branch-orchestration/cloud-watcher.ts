/**
 * @file 实现 M4 低频云端会话监听器（CloudSessionWatcher）、语义审批指纹提取与多轮追问回灌。
 * @implementation 采用保守三信号判停（停止按钮消失 + 输入框可编辑 + 归一化快照摘要连续静默 >= 10s），零持久化瞬态 AXTree ref；检测登录墙与审批控件冒泡，稳态后通过受控 fetchRemoteBranch 检查远端新 commit 并推进到 ready_for_verify，同时支持低频 CDP 缩略图采样与受 maxTurns 保护的追问回灌。
 * @updated 2026-12-25T19:12:00-08:00
 */
import { createHash } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import type {
  BranchTaskCard,
  CloudTaskPollErrorKind,
  BranchTaskStatus,
  CloudApprovalAction,
  CloudApprovalRequest,
  VerificationCommandResult,
} from '#shared/branch-orchestration/index.js';
import { LocalGit } from '#server/modules/git/index.js';
import type {
  CloudSessionBrowserDriver,
  CloudSessionProvider,
} from '#server/modules/cloud-sessions/index.js';
import {
  inspectEditablePrompt,
  isStalePageRefError,
  parseSnapshotFirstRef,
  parseSnapshotUrl,
} from '#server/modules/cloud-sessions/index.js';
import { fetchRemoteBranch } from './preview-runner.js';

export const DEFAULT_SETTLE_MS = 10_000;

const APPROVAL_LINE_PATTERN = /^\s*-\s*(button|menuitem)\s+"([^"]+)"(?:\s+\[[^\]]+\])*/i;

const APPROVE_LABEL_PATTERNS = [
  /^approve$/i,
  /^allow(?:\s+once|\s+always)?$/i,
  /^confirm$/i,
  /^accept$/i,
  /^continue$/i,
  /^run(?:\s+command|\s+now)?$/i,
  /^(?:批准|允许|确认|同意|继续执行|执行)$/,
];

const REJECT_LABEL_PATTERNS = [
  /^reject$/i,
  /^deny$/i,
  /^decline$/i,
  /^cancel$/i,
  /^(?:拒绝|取消|驳回|不允许)$/,
];

const HIGH_RISK_CONTEXT_PATTERN =
  /\b(push\s+--force|force\s+push|rm\s+-rf|rm\b|delete|drop\s+table|drop\s+|reset\s+--hard|deploy|production|publish|sudo|npm\s+install|git\s+push|curl|wget|chmod|chown|eval|secret|token|password|overwrite)\b|\.env\b|\|\s*(?:ba)?sh\b|强制推送|删除|生产环境|清空/i;

const LOW_RISK_CONTEXT_PATTERN =
  /\b(test|lint|read|inspect|view|search|diff|status|plan|sandbox)\b|单测|测试|读取|查看|检查/i;

export function normalizeSnapshotForDigest(snapshotText: string): string {
  return snapshotText
    .replace(/\[ref=r[1-9]\d*-[1-9]\d*\]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\r\n/g, '\n')
    .trim();
}

export function hashSnapshotDigest(normalizedText: string): string {
  return createHash('sha256').update(normalizedText).digest('hex').slice(0, 24);
}

function classifyApprovalActionKind(name: string): CloudApprovalAction['kind'] | null {
  const trimmed = name.trim();
  if (APPROVE_LABEL_PATTERNS.some((p) => p.test(trimmed))) return 'approve';
  if (REJECT_LABEL_PATTERNS.some((p) => p.test(trimmed))) return 'reject';
  return null;
}

function classifyApprovalRisk(context: string): CloudApprovalRequest['riskLevel'] {
  if (HIGH_RISK_CONTEXT_PATTERN.test(context)) return 'high';
  if (LOW_RISK_CONTEXT_PATTERN.test(context)) return 'low';
  return 'unknown';
}

export function extractApprovalRequestFromSnapshot(
  snapshotText: string,
  detectedAt: string,
): CloudApprovalRequest | null {
  const lines = snapshotText.split('\n');
  const actions: CloudApprovalAction[] = [];
  const contextEntries: Array<{ idx: number; text: string }> = [];
  let firstApprovalIdx = -1;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i] ?? '';
    const trimmed = rawLine.trim();
    if (!trimmed || /^url:/i.test(trimmed) || /^title:/i.test(trimmed)) continue;
    if (trimmed.includes('[disabled]')) continue;

    const match = APPROVAL_LINE_PATTERN.exec(rawLine);
    if (match) {
      const role = (match[1] ?? 'button').toLowerCase();
      const name = (match[2] ?? '').trim();
      const kind = classifyApprovalActionKind(name);
      if (kind) {
        if (firstApprovalIdx === -1) firstApprovalIdx = i;
        actions.push({ role, name, kind });
        continue;
      }
    }
    contextEntries.push({
      idx: i,
      text: trimmed.replace(/\[ref=r[1-9]\d*-[1-9]\d*\]/g, '').trim(),
    });
  }

  // Require at least one explicit approve-class control to avoid false positives on generic Cancel buttons.
  const hasApprove = actions.some((a) => a.kind === 'approve');
  if (!hasApprove) return null;

  const nearbyContext = contextEntries
    .filter((entry) => entry.idx < firstApprovalIdx)
    .slice(-6)
    .map((entry) => entry.text);
  const summarySource =
    (nearbyContext.length > 0 ? nearbyContext : contextEntries.slice(-4).map((e) => e.text))
      .join(' | ')
      .slice(0, 500) || actions.map((a) => a.name).join(' / ');
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        actions: actions.map((a) => ({ role: a.role, name: a.name, kind: a.kind })),
        summarySource,
      }),
    )
    .digest('hex')
    .slice(0, 16);

  return {
    id: `apr-${fingerprint}`,
    detectedAt,
    summary: summarySource.slice(0, 2_000),
    riskLevel: classifyApprovalRisk(`${summarySource} ${actions.map((a) => a.name).join(' ')}`),
    actions: actions.slice(0, 12),
  };
}

export function classifyBrowserPollError(error: unknown): CloudTaskPollErrorKind {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  if (msg.includes('浏览器由用户控制') || /controlled by (?:the )?user/i.test(msg)) {
    return 'human_controlled';
  }
  if (
    msg.includes('该标签不属于当前项目') ||
    msg.includes('tab does not belong') ||
    msg.includes('标签页已关闭')
  ) {
    return 'tab_detached';
  }
  return 'transient';
}

function extractHost(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) return undefined;
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return undefined;
  }
}

const NON_GENERATION_STOP_BUTTON_PATTERN =
  /停止(?:计算机|沙箱|虚拟机|共享|屏幕|录制)|stop\s+(?:computer|sandbox|vm|virtual\s+machine|sharing|screen|recording)/iu;

const GENERATION_STOP_BUTTON_PATTERN =
  /^(?:停止|停止生成(?:回答|内容)?|停止回答|停止响应|停止输出|stop|stop\s+generating(?:\s+response)?|stop\s+response|stop\s+responding|stop\s+streaming|cancel\s+generation)$/iu;

function detectStopButtonInFullSnap(snapText: string, provider: CloudSessionProvider): boolean {
  const queries = provider.stopButtonFindQueries ?? [
    { role: 'button', name: '停止' },
    { role: 'button', name: 'Stop' },
  ];
  const lines = snapText.split('\n');
  for (const line of lines) {
    if (line.includes('[disabled]')) continue;
    const m = /^\s*-\s*button\s+"([^"]+)"/i.exec(line);
    if (!m?.[1]) continue;
    const rawLabel = m[1].trim();
    if (NON_GENERATION_STOP_BUTTON_PATTERN.test(rawLabel)) continue;
    if (GENERATION_STOP_BUTTON_PATTERN.test(rawLabel)) return true;
    const label = rawLabel.toLowerCase();
    for (const q of queries) {
      if (!q.name) continue;
      const qName = q.name.trim().toLowerCase();
      // Short generic tokens ("停止" / "stop") require generation-stop phrasing; longer provider-specific labels may substring-match.
      if (qName === '停止' || qName === 'stop') continue;
      if (label.includes(qName)) return true;
    }
  }
  return false;
}

function detectEditableInputInFullSnap(snapText: string): boolean {
  for (const line of snapText.split('\n')) {
    if (line.includes('[disabled]') || line.includes('[readonly]')) continue;
    if (
      line.includes('[editable]') &&
      /-\s*(?:textbox|searchbox|combobox|paragraph|generic)/i.test(line)
    ) {
      return true;
    }
  }
  return false;
}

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
      return {
        taskId: task.id,
        branchName: task.branchName,
        previousStatus: task.status,
        status: task.status,
        settled: false,
        settledDurationMs: 0,
        pendingApproval: task.pendingApproval ?? null,
        message: '任务尚未绑定浏览器标签页，跳过采样。',
      };
    }

    if (
      task.status === 'ready_for_verify' ||
      task.status === 'needs_human_review' ||
      task.status === 'verified'
    ) {
      if (!input.captureThumbnail) {
        return {
          taskId: task.id,
          branchName: task.branchName,
          previousStatus: task.status,
          status: task.status,
          settled: true,
          settledDurationMs: 0,
          pendingApproval: task.pendingApproval ?? null,
          message: '任务已处于待验收/复核状态，状态保持不变。',
        };
      }
      let settledThumb: string | undefined;
      try {
        const shot = await driver.invoke(
          {
            name: 'browser_take_screenshot',
            tabId,
            args: { type: 'png' },
          },
          input.signal,
        );
        if (shot.png) {
          const candidate = `data:image/png;base64,${shot.png}`;
          if (candidate.length <= 4_000_000) {
            settledThumb = candidate;
          }
        }
      } catch (err) {
        const errKind = classifyBrowserPollError(err);
        if (errKind === 'human_controlled' || errKind === 'tab_detached') {
          throw err;
        }
        return {
          taskId: task.id,
          branchName: task.branchName,
          previousStatus: task.status,
          status: task.status,
          settled: true,
          settledDurationMs: 0,
          pendingApproval: task.pendingApproval ?? null,
          message: '缩略图抓取失败，可点击「聚焦实景」直接查看。',
        };
      }
      return {
        taskId: task.id,
        branchName: task.branchName,
        previousStatus: task.status,
        status: task.status,
        settled: true,
        settledDurationMs: 0,
        pendingApproval: task.pendingApproval ?? null,
        thumbnailDataUrl: settledThumb,
        message: settledThumb
          ? '已刷新当前画面缩略图（状态保持不变）。'
          : '未获取到有效缩略图，可点击「聚焦实景」直接查看。',
      };
    }

    const settleMs = input.settleMs ?? DEFAULT_SETTLE_MS;
    const currentMs = nowMs();
    const detectedAt = new Date(currentMs).toISOString();

    // 1. Full accessibility snapshot (bounded to 250 nodes) for URL, auth wall, approval, and text digest
    const fullSnap = await driver.invoke(
      {
        name: 'browser_snapshot',
        tabId,
        args: { maxNodes: 250 },
      },
      input.signal,
    );
    const snapText = fullSnap.text ?? '';
    const currentUrl = parseSnapshotUrl(snapText);
    const sessionUrl = currentUrl ? provider.extractSessionUrl(currentUrl) : undefined;

    // Optional low-frequency thumbnail capture (non-blocking if screenshot fails)
    let thumbnailDataUrl: string | undefined;
    if (input.captureThumbnail) {
      try {
        const shot = await driver.invoke(
          {
            name: 'browser_take_screenshot',
            tabId,
            args: { type: 'png' },
          },
          input.signal,
        );
        if (shot.png) {
          const candidate = `data:image/png;base64,${shot.png}`;
          if (candidate.length <= 4_000_000) {
            thumbnailDataUrl = candidate;
          }
        }
      } catch {
        // Non-fatal: human-controlled or occluded tab still returns status poll cleanly.
      }
    }

    // 2. Auth wall check
    if (currentUrl && provider.isAuthWallUrl(currentUrl)) {
      trackers.delete(task.id);
      return {
        taskId: task.id,
        branchName: task.branchName,
        previousStatus: task.status,
        status: 'needs_human_auth',
        settled: false,
        settledDurationMs: 0,
        sessionUrl,
        authHost: extractHost(currentUrl),
        pendingApproval: null,
        thumbnailDataUrl,
        message: '检测到登录/验证跳转，等待人工完成登录。',
      };
    }

    // 3. Semantic-fingerprint approval bubbling check
    const approval = extractApprovalRequestFromSnapshot(snapText, detectedAt);
    if (approval) {
      trackers.delete(task.id);
      return {
        taskId: task.id,
        branchName: task.branchName,
        previousStatus: task.status,
        status: 'needs_approval',
        settled: false,
        settledDurationMs: 0,
        sessionUrl,
        pendingApproval: approval,
        thumbnailDataUrl,
        message: `检测到待审批动作（风险：${approval.riskLevel}），请单标签接管确认。`,
      };
    }

    // 4. Conservative 3-signal settling check (fullSnap-first to keep AXTree calls to 1-3):
    //    (a) Stop button presence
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

    const normalized = normalizeSnapshotForDigest(snapText);
    const digest = hashSnapshotDigest(normalized);

    // Safe prefilled probe: NEVER enter 3-signal 10s settling; only promote to running when stop button or concrete sessionUrl appears
    if (task.status === 'prefilled') {
      const hasNewSessionUrl = Boolean(sessionUrl && sessionUrl !== task.cloudBinding?.sessionUrl);
      if (stopButtonPresent || hasNewSessionUrl) {
        trackers.delete(task.id);
        return {
          taskId: task.id,
          branchName: task.branchName,
          previousStatus: task.status,
          status: 'running',
          settled: false,
          settledDurationMs: 0,
          digest,
          sessionUrl,
          stopButtonPresent,
          inputEditable: !stopButtonPresent,
          pendingApproval: null,
          thumbnailDataUrl,
          message: '检测到用户已发送预填 Prompt，自动转为运行跟踪中。',
        };
      }
      return {
        taskId: task.id,
        branchName: task.branchName,
        previousStatus: task.status,
        status: 'prefilled',
        settled: false,
        settledDurationMs: 0,
        digest,
        sessionUrl,
        stopButtonPresent: false,
        inputEditable: true,
        pendingApproval: null,
        thumbnailDataUrl,
        message: '任务仍处于预填草稿状态，等待发送。',
      };
    }

    //    (b) Editable input box present (check fullSnap first, fallback to single find query)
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
      return {
        taskId: task.id,
        branchName: task.branchName,
        previousStatus: task.status,
        status: 'running',
        settled: false,
        settledDurationMs: 0,
        digest,
        sessionUrl,
        stopButtonPresent,
        inputEditable,
        pendingApproval: null,
        thumbnailDataUrl,
        message: stopButtonPresent ? '云端会话正在生成中。' : '输入框暂不可编辑，继续等待。',
      };
    }

    //    (c) Text digest unchanged for >= settleMs (default 10s)
    const prev = trackers.get(task.id);
    if (!prev || prev.digest !== digest) {
      trackers.set(task.id, { digest, stableSinceMs: currentMs });
      return {
        taskId: task.id,
        branchName: task.branchName,
        previousStatus: task.status,
        status: 'running',
        settled: false,
        settledDurationMs: 0,
        digest,
        sessionUrl,
        pendingApproval: null,
        thumbnailDataUrl,
        message: '页面初步静默，等待 ≥10s 稳态确认。',
      };
    }

    const settledDurationMs = Math.max(0, currentMs - prev.stableSinceMs);
    if (settledDurationMs < settleMs) {
      return {
        taskId: task.id,
        branchName: task.branchName,
        previousStatus: task.status,
        status: 'running',
        settled: false,
        settledDurationMs,
        digest,
        sessionUrl,
        pendingApproval: null,
        thumbnailDataUrl,
        message: `页面已静默 ${Math.round(settledDurationMs / 1000)}s，等待达到 ${Math.round(settleMs / 1000)}s 稳态阈值。`,
      };
    }

    // Settled! Check remote branch for new commits if repoPath is available
    let newCommit: string | undefined;
    if (input.repoPath && !input.skipGitFetch) {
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
        const lastSettledCommit = lastSettledCommits.get(task.id);
        const isInitialTurn = (task.cloudBinding?.turnCount ?? 0) <= 1;
        const hasPresyncedAheadCommit =
          Boolean(remoteHead) &&
          Boolean(task.baseCommit) &&
          remoteHead !== task.baseCommit &&
          (task.gitState?.aheadOfParent ?? 0) > 0 &&
          (isInitialTurn || (Boolean(lastSettledCommit) && remoteHead !== lastSettledCommit));
        if (remoteHead && (remoteHead !== knownCommit || hasPresyncedAheadCommit)) {
          newCommit = remoteHead;
        }
      } catch {
        // Remote branch may not be pushed yet; handle below.
      }
    }

    if (newCommit) {
      trackers.delete(task.id);
      noCommitCounts.delete(task.id);
      lastSettledCommits.set(task.id, newCommit);
      return {
        taskId: task.id,
        branchName: task.branchName,
        previousStatus: task.status,
        status: 'ready_for_verify',
        settled: true,
        settledDurationMs,
        digest,
        sessionUrl,
        newCommit,
        pendingApproval: null,
        thumbnailDataUrl,
        message: `检测到远端新提交 ${newCommit.slice(0, 8)}，已就绪待单分支验收。`,
      };
    }

    const turnCount = task.cloudBinding?.turnCount ?? 0;
    const maxTurns = task.cloudBinding?.maxTurns ?? 3;
    const consecutiveNoCommit = (noCommitCounts.get(task.id) ?? 0) + 1;
    noCommitCounts.set(task.id, consecutiveNoCommit);
    const nextStatus: BranchTaskStatus =
      turnCount >= maxTurns || consecutiveNoCommit >= 2 ? 'needs_human_review' : 'ready_for_verify';
    trackers.delete(task.id);
    return {
      taskId: task.id,
      branchName: task.branchName,
      previousStatus: task.status,
      status: nextStatus,
      settled: true,
      settledDurationMs,
      digest,
      sessionUrl,
      pendingApproval: null,
      thumbnailDataUrl,
      message:
        nextStatus === 'needs_human_review'
          ? `会话已静默且未检测到远端新提交（轮次 ${turnCount}/${maxTurns}，连续静默 ${consecutiveNoCommit} 次），请人工复核。`
          : '会话已静默稳态（未检测到远端新提交），可追问或人工验收。',
    };
  }

  return {
    pollTask,
    clearTask,
  };
}

function delayWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason instanceof Error ? signal.reason : new Error('Aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason instanceof Error ? signal.reason : new Error('Aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function sendCloudFollowUpPrompt(options: {
  tabId: string;
  promptText: string;
  provider: CloudSessionProvider;
  driver: CloudSessionBrowserDriver;
  turnCount: number;
  maxTurns: number;
  postTypeDelayMs?: number;
  signal?: AbortSignal;
}): Promise<{ turnCount: number }> {
  if (options.turnCount >= options.maxTurns) {
    throw new AppError(
      'BRANCH_MAX_TURNS_REACHED',
      `已达到该分支任务的最大自动交互轮次上限（${options.turnCount}/${options.maxTurns}），请人工接管或调整上限。`,
      409,
    );
  }

  const trimmedPrompt = options.promptText.trim();
  if (!trimmedPrompt) {
    throw new AppError('BRANCH_EMPTY_PROMPT', '追问指令不能为空。', 400);
  }

  let inputRef: string | undefined;
  for (const find of options.provider.inputFindQueries) {
    const snap = await options.driver.invoke(
      { name: 'browser_snapshot', tabId: options.tabId, args: { find } },
      options.signal,
    );
    const snapText = snap.text ?? '';
    const currentUrl = parseSnapshotUrl(snapText);
    if (currentUrl && options.provider.isAuthWallUrl(currentUrl)) {
      throw new AppError(
        'CLOUD_AUTH_REQUIRED',
        '当前云端会话已跳转到登录/验证页，已阻止自动输入；请先单标签人工接管完成登录。',
        409,
      );
    }
    const ref = parseSnapshotFirstRef(snapText);
    if (ref) {
      inputRef = ref;
      break;
    }
  }
  if (!inputRef) {
    throw new AppError(
      'CLOUD_INPUT_NOT_FOUND',
      '未能定位云端会话输入框，请切到单标签人工接管发送。',
      409,
    );
  }

  const inspection = await inspectEditablePrompt(
    options.driver,
    options.tabId,
    inputRef,
    trimmedPrompt,
    options.signal,
  );
  if (inspection.state !== 'already_present') {
    const typeWithRef = (ref: string) =>
      options.driver.invoke(
        {
          name: 'browser_type',
          tabId: options.tabId,
          args: {
            ref,
            text: trimmedPrompt,
            clear: inspection.state === 'has_other_text',
            submit: false,
          },
        },
        options.signal,
      );
    const initialRef = inspection.refreshedRef ?? inputRef;
    try {
      await typeWithRef(initialRef);
    } catch (error) {
      if (!isStalePageRefError(error)) throw error;
      let relocatedRef: string | undefined;
      for (const query of options.provider.inputFindQueries) {
        const snap = await options.driver.invoke(
          {
            name: 'browser_snapshot',
            tabId: options.tabId,
            args: { find: query },
          },
          options.signal,
        );
        relocatedRef = parseSnapshotFirstRef(snap.text ?? '');
        if (relocatedRef) break;
      }
      if (!relocatedRef) throw error;
      await typeWithRef(relocatedRef);
    }
  }

  // Give SPA frameworks a short tick to enable the Send button after Input.insertText.
  await delayWithAbort(options.postTypeDelayMs ?? 250, options.signal);

  let sendRef: string | undefined;
  for (const find of options.provider.sendButtonFindQueries) {
    const snap = await options.driver.invoke(
      { name: 'browser_snapshot', tabId: options.tabId, args: { find } },
      options.signal,
    );
    const ref = parseSnapshotFirstRef(snap.text ?? '');
    if (ref) {
      sendRef = ref;
      break;
    }
  }

  if (sendRef) {
    await options.driver.invoke(
      {
        name: 'browser_click',
        tabId: options.tabId,
        args: { ref: sendRef },
      },
      options.signal,
    );
  } else if (options.provider.submitViaEnterFallback) {
    await options.driver.invoke(
      {
        name: 'browser_press_key',
        tabId: options.tabId,
        args: { key: 'Enter' },
      },
      options.signal,
    );
  } else {
    throw new AppError(
      'CLOUD_SEND_NOT_FOUND',
      '未能定位可用的发送按钮，已保留草稿，请切到单标签人工发送。',
      409,
    );
  }

  return { turnCount: options.turnCount + 1 };
}

export interface RemoteApproveLowRiskResult {
  readonly approvalId: string;
  readonly approvedRole: string;
  readonly approvedActionName: string;
}

export async function remoteApproveLowRiskCloudAction(options: {
  tabId: string;
  pendingApproval: CloudApprovalRequest;
  approvalId?: string;
  actionName?: string;
  provider: CloudSessionProvider;
  driver: CloudSessionBrowserDriver;
  signal?: AbortSignal;
}): Promise<RemoteApproveLowRiskResult> {
  const { pendingApproval } = options;
  if (pendingApproval.riskLevel !== 'low') {
    throw new AppError(
      'APPROVAL_RISK_TOO_HIGH',
      `该审批风险等级为 ${pendingApproval.riskLevel}，仅允许低风险（low）动作远程批准；请使用单标签人工接管确认。`,
      409,
    );
  }
  if (options.approvalId && options.approvalId !== pendingApproval.id) {
    throw new AppError(
      'APPROVAL_DRIFT_DETECTED',
      '审批记录已过期或与当前待审批指纹不一致，请刷新状态后确认。',
      409,
    );
  }

  const targetAction = options.actionName
    ? pendingApproval.actions.find(
        (a) => a.kind === 'approve' && a.name.trim() === options.actionName?.trim(),
      )
    : pendingApproval.actions.find((a) => a.kind === 'approve');
  if (!targetAction) {
    throw new AppError(
      'APPROVAL_ACTION_NOT_FOUND',
      '当前待审批上下文中未找到可执行的批准动作。',
      409,
    );
  }

  // Live re-verification before clicking: confirm no auth wall and exact semantic fingerprint match.
  const liveSnap = await options.driver.invoke(
    { name: 'browser_snapshot', tabId: options.tabId, args: { maxNodes: 250 } },
    options.signal,
  );
  const liveText = liveSnap.text ?? '';
  const liveUrl = parseSnapshotUrl(liveText);
  if (liveUrl && options.provider.isAuthWallUrl(liveUrl)) {
    throw new AppError(
      'CLOUD_AUTH_REQUIRED',
      '当前云端会话已跳转到登录/验证页，已阻止远程批准；请先单标签人工接管完成登录。',
      409,
    );
  }

  const liveApproval = extractApprovalRequestFromSnapshot(liveText, new Date().toISOString());
  if (!liveApproval || liveApproval.riskLevel !== 'low' || liveApproval.id !== pendingApproval.id) {
    throw new AppError(
      'APPROVAL_DRIFT_DETECTED',
      '二次核验发现页面审批内容已发生变化或风险升级，已安全中止远程批准，请单标签人工接管。',
      409,
    );
  }

  const findSnap = await options.driver.invoke(
    {
      name: 'browser_snapshot',
      tabId: options.tabId,
      args: { find: { role: targetAction.role, name: targetAction.name } },
    },
    options.signal,
  );
  const findText = findSnap.text ?? '';
  const findUrl = parseSnapshotUrl(findText);
  if (findUrl && options.provider.isAuthWallUrl(findUrl)) {
    throw new AppError(
      'CLOUD_AUTH_REQUIRED',
      '当前云端会话已跳转到登录/验证页，已阻止远程批准；请先单标签人工接管完成登录。',
      409,
    );
  }
  const enabledRefs = findText
    .split('\n')
    .filter((line) => !line.includes('[disabled]'))
    .map((line) => /\[ref=(r[1-9]\d*-[1-9]\d*)\]/.exec(line)?.[1])
    .filter((ref): ref is string => Boolean(ref));
  const freshRef = enabledRefs.length === 1 ? enabledRefs[0] : undefined;
  if (!freshRef) {
    throw new AppError(
      'APPROVAL_DRIFT_DETECTED',
      enabledRefs.length > 1
        ? `页面存在多个同名批准按钮「${targetAction.name}」，为防误点已中止，请单标签人工接管。`
        : `未能定位待批准按钮「${targetAction.name}」，请单标签人工接管。`,
      409,
    );
  }

  await options.driver.invoke(
    {
      name: 'browser_click',
      tabId: options.tabId,
      args: { ref: freshRef },
    },
    options.signal,
  );

  return {
    approvalId: pendingApproval.id,
    approvedRole: targetAction.role,
    approvedActionName: targetAction.name,
  };
}

export function buildVerificationFailureFeedbackPrompt(options: {
  branchName: string;
  exclusivePaths: string[];
  commandResults: VerificationCommandResult[];
  outOfScopeFiles: string[];
  extraNote?: string;
}): string {
  const sections: string[] = [
    `本地隔离验收未通过，请在分支 \`${options.branchName}\` 上修复以下问题后重新提交并推送：`,
  ];

  const failedCommands = options.commandResults.filter((r) => r.exitCode !== 0 || r.timedOut);
  if (failedCommands.length > 0) {
    sections.push('### 失败的验收命令');
    for (const item of failedCommands) {
      const tail = item.output.trim().slice(-1_500);
      const statusLabel = item.timedOut ? '超时' : `退出码 ${item.exitCode}`;
      sections.push(
        `- 命令：\`${item.command}\`（${statusLabel}）\n\`\`\`\n${tail || '(无输出)'}\n\`\`\``,
      );
    }
  }

  if (options.outOfScopeFiles.length > 0) {
    sections.push(
      `### 越界修改告警\n以下文件超出了约定路径边界，请还原或移回约定目录：\n${options.outOfScopeFiles
        .slice(0, 30)
        .map((f) => `- ${f}`)
        .join('\n')}`,
    );
  }

  if (options.exclusivePaths.length > 0) {
    sections.push(
      `### 路径约束\n请仅修改以下路径范围内的文件：${options.exclusivePaths.join(', ')}`,
    );
  }

  if (options.extraNote?.trim()) {
    sections.push(`### 补充说明\n${options.extraNote.trim()}`);
  }

  return sections.join('\n\n').slice(0, 12_000);
}
