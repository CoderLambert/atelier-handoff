/**
 * @file 云端会话快照归一化、审批指纹提取、停止按钮/可编辑输入框检测与轮询错误分类辅助模块。
 * @implementation 从 cloud-watcher.ts 拆出的纯函数集合，保持零状态、可独立单测，避免单文件超过架构行数基线。
 * @updated 2027-01-02T11:15:47+08:00
 */
import { createHash } from 'node:crypto';
import type {
  BranchTaskCard,
  CloudApprovalAction,
  CloudApprovalRequest,
  CloudTaskPollErrorKind,
} from '#shared/branch-orchestration/index.js';
import { LocalGit } from '#server/modules/git/index.js';
import type {
  CloudSessionBrowserDriver,
  CloudSessionProvider,
} from '#server/modules/cloud-sessions/index.js';
import { fetchRemoteBranch } from '../verification/isolated-exec.js';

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
  /^don['’]t allow$/i,
  /^decline$/i,
  /^cancel$/i,
  /^(?:拒绝|取消|驳回|不允许)$/,
];

const PR_MERGE_PATTERN = /\bgh\s+pr\s+merge\b/i;
const SENSITIVE_REVIEW_PATTERN =
  /请审核你认为可能敏感的操作和信息|review (?:any )?potentially sensitive (?:actions|operations)/i;

export function isTruncatedSnapshot(text: string): boolean {
  return /^\(truncated: showing \d+ of \d+ nodes\b/m.test(text);
}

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

function classifyApprovalRisk(
  context: string,
  incomplete: boolean,
): CloudApprovalRequest['riskLevel'] {
  if (HIGH_RISK_CONTEXT_PATTERN.test(context)) return 'high';
  if (incomplete) return 'unknown';
  if (LOW_RISK_CONTEXT_PATTERN.test(context)) return 'low';
  return 'unknown';
}

export function extractApprovalRequestFromSnapshot(
  snapshotText: string,
  detectedAt: string,
  controlsOnly = false,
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
  // 风险信号可能在六行摘要外，或位于无关的取消按钮之后。
  const context = (
    nearbyContext.length > 0 ? nearbyContext : contextEntries.slice(-4).map((e) => e.text)
  ).join(' | ');
  const labels = actions.map((a) => a.name).join(' / ');
  const incomplete = controlsOnly || isTruncatedSnapshot(snapshotText);
  const merge = contextEntries.some((entry) => PR_MERGE_PATTERN.test(entry.text));
  const allowPair =
    (actions.some((a) => a.name === '允许') && actions.some((a) => a.name === '不允许')) ||
    (actions.some((a) => /^allow$/i.test(a.name)) &&
      actions.some((a) => /^don['’]t allow$/i.test(a.name)));
  const sensitive =
    merge ||
    contextEntries.some((entry) => SENSITIVE_REVIEW_PATTERN.test(entry.text)) ||
    allowPair ||
    /- (?:text|status) "(?:正在等待你输入|waiting for your input)"/i.test(snapshotText);
  const riskLevel = sensitive ? 'high' : classifyApprovalRisk(context + ' ' + labels, incomplete);
  // 敏感卡片只展示操作和按钮名，避免脚本参数、路径进入通知。
  const summarySource = merge
    ? 'gh pr merge · ' + labels
    : sensitive || incomplete
      ? labels
      : (context || labels).slice(0, 500);
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        actions: actions.map((a) => ({ role: a.role, name: a.name, kind: a.kind })),
        context,
        riskLevel,
      }),
    )
    .digest('hex')
    .slice(0, 16);

  return {
    id: `apr-${fingerprint}`,
    detectedAt,
    summary: summarySource.slice(0, 2_000),
    riskLevel,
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

export function extractHost(rawUrl: string | undefined): string | undefined {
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

export function detectStopButtonInFullSnap(
  snapText: string,
  provider: CloudSessionProvider,
): boolean {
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

export function detectEditableInputInFullSnap(snapText: string): boolean {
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

export async function capturePngThumbnail(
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

export async function checkRemoteNewCommit(
  input: {
    readonly task: BranchTaskCard;
    readonly repoPath?: string;
    readonly remoteName?: string;
    readonly skipGitFetch?: boolean;
    readonly signal?: AbortSignal;
  },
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
