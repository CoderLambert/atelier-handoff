/**
 * @file 定义聊天输入的运行模式与显示文案。
 * @implementation 根据已保存的执行器、模式和审批记录派生界面选项，并解析临时搜索额度。
 * @updated 2026-11-22T16:22:55+08:00
 */
import { getTranslator } from '@/i18n';
import type { SideChatMode } from '@shared/sessions/side-chat';
import type { Draft, Run } from '@shared/types';

export type ComposerMode = 'readonly' | 'edit' | 'auto_edits' | 'automatic' | 'native';
export function composerMode(
  draft: Draft,
  readonlyProfile = false,
  nativeExecution = false,
): ComposerMode {
  if (readonlyProfile) return 'readonly';
  if (draft.mode === 'edit' && draft.approvalMode === 'auto_edits') return 'auto_edits';
  if (draft.mode === 'edit' && draft.approvalMode === 'automatic') return 'automatic';
  if (draft.mode === 'edit' && draft.executionPreference === 'native-v1' && nativeExecution)
    return 'native';
  return draft.mode;
}
export function withComposerMode(draft: Draft, mode: ComposerMode): Draft {
  return {
    ...draft,
    mode: mode === 'readonly' ? 'readonly' : 'edit',
    approvalMode:
      mode === 'auto_edits' ? 'auto_edits' : mode === 'automatic' ? 'automatic' : undefined,
    executionPreference: mode === 'native' ? 'native-v1' : 'project-v1',
  };
}
export function parseSearchChargeLimit(value: string): number | undefined {
  const t = getTranslator('chat');
  if (!value.trim()) return undefined;
  if (!/^\d+$/.test(value)) throw new Error(t('mode.invalidSearchLimit'));
  const limit = Number(value);
  if (!Number.isSafeInteger(limit) || limit > 100000) throw new Error(t('mode.invalidSearchLimit'));
  return limit;
}

export function isLiveApprovalMode(
  mode: ComposerMode,
): mode is 'edit' | 'auto_edits' | 'automatic' {
  return mode === 'edit' || mode === 'auto_edits' || mode === 'automatic';
}

export function canLiveSwitchRunPermissionMode(
  run:
    | Pick<
        Run,
        | 'sessionId'
        | 'status'
        | 'executor'
        | 'mode'
        | 'retryOf'
        | 'purpose'
        | 'livePlan'
        | 'projectId'
      >
    | undefined,
  sessionId: string,
  sideChatMode?: SideChatMode,
): boolean {
  if (!run || sideChatMode) return false;
  if (run.sessionId !== sessionId) return false;
  if (run.status !== 'queued' && run.status !== 'running' && run.status !== 'awaiting_permission') {
    return false;
  }
  return (
    run.executor !== 'native-v1' &&
    run.mode === 'edit' &&
    !run.retryOf &&
    !run.purpose &&
    run.livePlan?.phase !== 'planning' &&
    run.projectId !== null
  );
}

export { runModeLabel } from '@/utils/run-mode';
