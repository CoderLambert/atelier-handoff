/**
 * @file 提供运行模式的本地化标签格式化工具。
 * @implementation 供 chat 与 inspector 共享，避免 inspector 反向依赖 chat 内部模块。
 * @updated 2026-12-04T08:58:00Z
 */
import { getTranslator } from '@/i18n';
import type { Run } from '@shared/types';

export function runModeLabel(run: Run): string {
  const t = getTranslator('chat');
  if (run.executor === 'native-v1') return t('mode.native');
  if (run.approvalMode === 'auto_edits') return t('mode.autoEdits');
  if (run.approvalMode === 'automatic') return t('mode.automatic');
  return run.mode === 'edit' ? t('mode.controlledRun') : t('mode.readonly');
}
