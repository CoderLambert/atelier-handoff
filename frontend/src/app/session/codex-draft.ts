/**
 * @file 为 Codex 提交固定本次草稿和原生权限。
 * @implementation 保留模式命令正文供历史展示，旧会话无显式授权时降为只读。原始草稿留给发送失败重试。
 * @updated 2027-01-01T20:10:22+08:00
 */
import type { Draft } from '@shared/types';
export function codexDraft(currentDraft: Draft, readonlyProfile: boolean): Draft {
  const prefix = /^\s*\/(plan|default)(?=\s|$)/u.exec(currentDraft.text)?.[1];
  const codexMode = prefix === 'plan' || prefix === 'default' ? prefix : currentDraft.codexMode;
  const codexAccess =
    readonlyProfile || currentDraft.mode !== 'edit'
      ? 'read-only'
      : (currentDraft.codexAccess ?? 'read-only');
  return {
    ...currentDraft,
    codexMode,
    codexAccess,
    mode: codexAccess === 'read-only' ? 'readonly' : 'edit',
    executionPreference: 'project-v1',
    approvalMode: undefined,
    effort: undefined,
  };
}
