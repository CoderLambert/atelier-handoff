/**
 * @file 提供云端会话追问回灌与低风险审批远程批准动作。
 * @implementation 执行登录墙拦截、输入框去重注入与陈旧引用自愈，以及二次实时快照指纹核验后的低风险远程点击批准。
 * @updated 2027-01-01T22:00:00+08:00
 */
import { AppError } from '#shared/errors.js';
import type { CloudApprovalRequest } from '#shared/branch-orchestration/index.js';
import {
  inspectEditablePrompt,
  isStalePageRefError,
  parseSnapshotFirstRef,
  parseSnapshotUrl,
  type CloudSessionBrowserDriver,
  type CloudSessionProvider,
} from '#server/modules/cloud-sessions/index.js';
import { extractApprovalRequestFromSnapshot } from './watcher-snapshot.js';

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

  if (!sendRef && !options.provider.submitViaEnterFallback) {
    throw new AppError(
      'CLOUD_SEND_NOT_FOUND',
      '未能定位可用的发送按钮，已保留草稿，请切到单标签人工发送。',
      409,
    );
  }
  try {
    await options.driver.invoke(
      sendRef
        ? { name: 'browser_click', tabId: options.tabId, args: { ref: sendRef } }
        : { name: 'browser_press_key', tabId: options.tabId, args: { key: 'Enter' } },
      options.signal,
    );
  } catch {
    throw new AppError(
      'CLOUD_SUBMISSION_UNCONFIRMED',
      '云端会话可能已收到消息，请先查看原标签。',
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
